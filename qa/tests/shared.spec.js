import { test, expect } from '@playwright/test';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const onAll = (pages, run) => Promise.all(pages.map(run));

async function profileWindow(context, profile) {
  const page = await context.newPage();
  page.on('pageerror', error => { throw error; });
  // The IndexedDB fixture is shared. Namespace just the two
  // profile preferences so different windows represent different devices.
  await page.addInitScript(id => {
    for (const method of ['getItem', 'setItem', 'removeItem']) {
      const original = Storage.prototype[method];
      Storage.prototype[method] = function (key, ...args) {
        const personal = key === 'poker-device-id' || key === 'poker-player-name';
        return original.call(this, personal ? id + ':' + key : key, ...args);
      };
    }
  }, profile);
  return page;
}

async function lobby(context, name, { width = 1280, query = '', profile = name } = {}) {
  const page = await profileWindow(context, profile);
  await page.setViewportSize({ width, height: 720 });
  await page.goto('./?app&shared' + query);
  await page.getByPlaceholder('Your name...').fill(name);
  await button(page, 'Enter').click();
  await expect(button(page, 'Create Room')).toBeVisible();
  return page;
}

async function create(page, role = 'Manager') {
  await button(page, 'Create Room').click();
  await page.getByRole('button', { name: new RegExp(role) }).click();
  await button(page, 'Skip').click();
  await expect(page.locator('[data-room-title]')).toBeVisible();
  return new URL(page.url()).searchParams.get('room');
}

async function join(page, code) {
  await page.getByPlaceholder('CODE').fill(code);
  await button(page, 'Join').click();
  await expect(page.locator('[data-card-picker], [data-split-picker]')).toBeVisible();
}

test('mobile lobby fits and both windows enter the same room', async ({ context }) => {
  const pages = await onAll(['Host', 'Alice'], name => lobby(context, name, { width: 320 }));
  await onAll(pages, async page => {
    await page.evaluate(() => document.fonts.ready);
    for (const name of ['Create Room', 'Join']) {
      await expect(button(page, name)).toBeInViewport({ ratio: 1 });
    }
  });
  const [host, alice] = pages;
  await join(alice, await create(host));
  await onAll(pages, page => expect(page.locator('[data-phase-label]')).toHaveText('Voting (0/1)'));
});

async function desktop(context, options) {
  const pages = await onAll(['Host', 'Alice', 'Bob'], name => lobby(context, name, options));
  const code = await create(pages[0]);
  await onAll(pages.slice(1), page => join(page, code));
  await onAll(pages, page => expect(page.locator('[data-phase-label]')).toHaveText('Voting (0/2)'));
  return pages;
}

test('takeover does not remeasure a stationary grid every animation frame', async ({ context }) => {
  const [host, alice, bob] = await desktop(context);
  await button(alice, '8').click();
  await expect(host.locator('[data-phase-label]')).toHaveText('Voting (1/2)');
  const next = await profileWindow(context, 'Alice');
  await next.goto(alice.url());
  const pages = [host, alice, bob, next];
  await onAll(pages, page => expect(page.locator('[data-session-eviction]')).toBeVisible());
  const samples = await onAll(pages, page => page.evaluate(async () => {
    const grid = document.querySelector('[data-player-grid]');
    let measures = 0;
    const query = grid.querySelectorAll.bind(grid);
    grid.querySelectorAll = selector => {
      if (selector === '[data-figure-placeholder]') measures++;
      return query(selector);
    };
    const positions = new Set();
    const start = performance.now();
    do {
      await new Promise(requestAnimationFrame);
      positions.add(document.querySelector('[data-character-id="pm"]').style.transform);
    } while (performance.now() - start < 1200);
    delete grid.querySelectorAll;
    return { measures, positions: positions.size };
  }));
  await test.info().attach('takeover-grid', { body: JSON.stringify(samples), contentType: 'application/json' });
  for (const sample of samples) {
    expect(sample.positions).toBeGreaterThan(2);
    expect(sample.measures, JSON.stringify(samples)).toBeLessThan(8);
  }
  await expect(alice.locator('[data-session-ended]')).toBeVisible();
  await expect(button(next, '8')).toHaveAttribute('aria-pressed', 'true');
  await onAll([host, bob, next], page => expect(page.locator('[data-phase-label]')).toHaveText('Voting (1/2)'));
});

test('refresh keeps one avatar per player without replaying a fresh entrance', async ({ context }) => {
  const pages = await desktop(context);
  const [host, alice] = pages;
  await button(alice, '13').click();
  await expect(host.locator('[data-phase-label]')).toHaveText('Voting (1/2)');
  await alice.reload();
  await expect(button(alice, '13')).toHaveAttribute('aria-pressed', 'true');
  await onAll(pages, async page => {
    await expect(page.locator('[data-phase-label]')).toHaveText('Voting (1/2)');
    await expect(page.locator('[data-character-sprite="player"]')).toHaveCount(2, { timeout: 1500 });
    await expect(page.locator('[data-session-eviction]')).toHaveCount(0);
  });
  const id = await alice.getByTestId('player-Alice').getAttribute('data-player-id');
  await expect(alice.locator(`[data-character-id="player-${id}"]`)).toHaveAttribute('data-motion', 'idle', { timeout: 1000 });
});

test('browser back leaves the room and forward restores the same vote', async ({ context }) => {
  const [host, alice, bob] = await desktop(context);
  await button(alice, '5').click();
  const peers = [host, bob];
  const count = text => onAll(peers, page => expect(page.locator('[data-phase-label]')).toHaveText(text, { timeout: 2500 }));
  await count('Voting (1/2)');
  await alice.goBack();
  await expect(button(alice, 'Create Room')).toBeVisible();
  await count('Voting (0/1)');
  await alice.goForward();
  await expect(button(alice, '5')).toHaveAttribute('aria-pressed', 'true');
  await count('Voting (1/2)');
  await onAll(peers, page => expect(page.locator('[data-character-sprite="player"]')).toHaveCount(2));
});

test('leader departure starts a single election even while players vote', async ({ context }) => {
  const [host, alice, bob] = await desktop(context);
  const remaining = [alice, bob];
  // The departed producer may have missed cleanup. Even a train whose
  // natural animation would still be running must respect its shorter TTL.
  await scene(host, 'train', 2000, 'Alice', 1000);
  await host.goBack();
  await expect(button(host, 'Create Room')).toBeVisible();
  await onAll(remaining, page => expect(page.locator('[data-train-motion]')).toHaveCount(0));
  const started = Date.now();
  // Keep the roster busy through the original 10 s reconnect grace.
  for (const card of ['3', '5', '8', '13', '21']) {
    await alice.waitForTimeout(1700);
    await button(alice, card).click();
    await expect(button(alice, card)).toHaveAttribute('aria-pressed', 'true');
  }
  await onAll(remaining, page => expect(page.locator('[data-cm-stage]')).toBeVisible({ timeout: 5000 }));
  expect(Date.now() - started).toBeGreaterThan(9000);
  const winners = await onAll(remaining, page => page.locator('[data-cm-stage]').getAttribute('data-cm-winner'));
  expect(winners[0]).toBeTruthy();
  expect(winners[0]).toBe(winners[1]);
  await onAll(remaining, async page => {
    await expect(page.locator('[data-cm-stage]')).toHaveCount(0, { timeout: 26000 });
    await expect(page.locator('[data-cm-crown]')).toHaveCount(1);
    await expect(page.locator('[data-phase-label]')).toHaveText('Voting (1/2)');
  });
  const controls = await onAll(remaining, page => button(page, 'Reveal Cards').count());
  expect(controls.sort()).toEqual([0, 1]);
});

test('split splash follows quick mode changes in all windows and votes reset together', async ({ context }) => {
  const pages = await desktop(context);
  const [host, alice, bob] = pages;
  const splash = page => page.locator('[data-special-round]');
  await button(host, '✂ Split').click();
  await onAll(pages, page => expect(splash(page)).toBeVisible());
  await button(host, '✂ FE/BE').click();
  await onAll(pages, page => expect(splash(page)).toHaveCount(0, { timeout: 500 }));
  await button(host, '✂ Split').click();
  await onAll(pages, page => expect(splash(page)).toBeVisible());
  await onAll(pages, page => expect(splash(page)).toHaveCount(0));
  const splitVote = async (page, fe, be) => {
    const rows = page.locator('[data-split-row]');
    await button(rows.first(), fe).click();
    await button(rows.last(), be).click();
  };
  await Promise.all([splitVote(alice, '5', '13'), splitVote(bob, '8', '?')]);
  await onAll(pages, page => expect(page.locator('[data-phase-label]')).toHaveText('Voting (2/2) FE/BE'));
  await button(host, 'Reveal Cards').click();
  await onAll(pages, async page => {
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('strong')).toHaveText(['8', '13']);
    await expect(dialog).toContainText('? Bob');
  });
  await button(host.getByRole('dialog'), 'New Round').click();
  await onAll(pages, page => expect(page.locator('[data-phase-label]')).toHaveText('Voting (0/2)'));
});

test('reduced motion and Escape are local while the other window finishes the full election', async ({ context }) => {
  const [host, alice, bob] = await desktop(context);
  const cara = await lobby(context, 'Cara');
  await join(cara, new URL(host.url()).searchParams.get('room'));
  const viewers = [alice, bob, cara];
  await onAll(viewers, page => expect(page.locator('[data-phase-label]')).toHaveText('Voting (0/3)'));
  await alice.emulateMedia({ reducedMotion: 'reduce' });
  await host.goBack();
  const stage = page => page.locator('[data-cm-stage]');
  await onAll(viewers, page => expect(stage(page)).toBeVisible({ timeout: 13000 }));
  await expect(stage(alice)).toHaveCount(0, { timeout: 3500 });
  await expect(alice.locator('[data-cm-crown]')).toHaveCount(1);
  await expect(stage(bob)).toHaveAttribute('data-cm-phase', 'spinning', { timeout: 6200 });
  await cara.keyboard.press('Escape');
  await expect(stage(cara)).toHaveCount(0, { timeout: 1500 });
  await expect(cara.locator('[data-cm-crown]')).toHaveCount(1);
  await onAll(viewers, page => expect(button(page, 'Reveal Cards')).toHaveCount(0));
  await expect(stage(bob)).toBeVisible();
  await expect(stage(bob)).toHaveAttribute('data-cm-phase', 'crownDelivery', { timeout: 13500 });
  await expect(stage(bob)).toHaveCount(0);
  await onAll(viewers, page => expect(page.locator('[data-cm-crown]')).toHaveCount(1));
  expect((await onAll(viewers, page => button(page, 'Reveal Cards').count())).sort()).toEqual([0, 0, 1]);
});

test('leader switches tasks with Tab, Enter and Space for everyone', async ({ context }) => {
  const pages = await desktop(context);
  const [host, alice] = pages;
  await button(host, '+ Add tasks').click();
  await host.locator('[data-task-title-input]').fill('Alpha');
  await button(host, '+ Add row').click();
  await host.locator('[data-task-title-input]').last().fill('Beta');
  await button(host, 'Save').click();
  await onAll(pages, page => expect(page.locator('[data-task-chip]')).toHaveCount(2));
  for (const [name, key] of [['Beta', 'Enter'], ['Alpha', 'Space']]) {
    await button(alice, '8').click();
    await expect(host.locator('[data-phase-label]')).toHaveText('Voting (1/2)');
    await host.locator('[data-task-panel-toggle]').focus();
    await host.keyboard.press('Tab');
    await expect(button(host, 'Select ' + name)).toBeFocused({ timeout: 1500 });
    await host.keyboard.press(key);
    await expect(host.locator('[data-task-item-active="true"]')).toHaveCSS('border-top-color', 'rgb(212, 168, 83)');
    await expect(host.locator('[data-task-item-active="false"]')).toHaveCSS('border-top-color', 'rgb(208, 196, 174)', { timeout: 1200 });
    await onAll(pages, async page => {
      await expect(page.locator('[data-task-chip-active="true"]')).toContainText(name);
      await expect(page.locator('[data-phase-label]')).toHaveText('Voting (0/2)');
    });
  }
});

const pass = page => button(page, 'Pass the Crown');
const nominee = (page, name) => button(page, 'Crown ' + name);

test('crown selection shares requests and charge, and Escape cancels for everyone', async ({ context }) => {
  const pages = await desktop(context);
  const [host, alice, bob] = pages;
  await expect(pass(host)).toBeEnabled({ timeout: 1500 });
  await expect(pass(alice)).toHaveCount(0);
  await pass(host).click();
  await onAll(pages, page => expect(page.locator('[data-player-grid] [data-candidate]')).toHaveCount(2));
  await onAll(pages, page => expect(page.locator('[data-candidate]')).toHaveCount(2));
  await expect(nominee(bob, 'Alice')).toHaveCount(0);
  await nominee(host, 'Alice').hover();
  await onAll(pages, page => expect(page.locator('[data-charged]')).toHaveAttribute('data-candidate', 'Alice'));
  await onAll(pages, page => expect(page.locator('[data-character-id] .charging')).toHaveCount(1));
  await onAll(pages, page => expect(page.locator('[data-character-sprite="player"][data-motion="walking"]')).toHaveCount(0, { timeout: 1600 }));
  await host.screenshot({ path: test.info().outputPath('charging.png') });
  await host.mouse.move(10, 10);
  await onAll(pages, page => expect(page.locator('[data-charged]')).toHaveCount(0));
  await nominee(host, 'Bob').focus();
  await expect(alice.locator('[data-charged]')).toHaveAttribute('data-candidate', 'Bob');
  await host.keyboard.press('Escape');
  await onAll(pages, page => expect(page.locator('[data-candidate]')).toHaveCount(0));
  await expect(pass(host)).toBeEnabled();
});

test('charge builds over time, shakes only the chosen screen and clears on leave', async ({ context }) => {
  const pages = await desktop(context);
  const [host, alice, bob] = pages;
  await pass(host).click();
  await nominee(host, 'Alice').hover();
  await onAll(pages, page => expect(page.locator('[data-power-edges]')).toHaveCount(0));
  await expect(host.locator('[data-chosen]')).toHaveCount(0);
  await expect(bob.locator('[data-chosen]')).toHaveCount(0);
  await onAll(pages, page => expect(page.locator('[data-power-level]')).toHaveAttribute('data-power-level', '4'));
  await expect(alice.locator('[data-player-grid]')).toHaveCSS('animation-name', 'crown-shake');
  await alice.screenshot({ path: test.info().outputPath('max-charge.png') });
  await host.mouse.move(10, 10);
  await onAll(pages, page => expect(page.locator('[data-power-level], [data-chosen]')).toHaveCount(0));
  await bob.emulateMedia({ reducedMotion: 'reduce' });
  await nominee(host, 'Bob').hover();
  await expect(bob.locator('[data-power-level]')).toHaveAttribute('data-power-level', '1');
  await expect(bob.locator('[data-player-grid]')).toHaveCSS('animation-name', 'none');
  await button(host, 'Cancel').click();
  await onAll(pages, page => expect(page.locator('[data-chosen]')).toHaveCount(0));
});

test('short desktop rooms fill the right edge, tall rooms remain scrollable', async ({ context }) => {
  const pages = await desktop(context);
  const checkWidth = page => expect.poll(() => page.evaluate(() =>
    window.innerWidth - document.querySelector('[data-room-header]').getBoundingClientRect().right
  ), { timeout: 1200 }).toBe(0);
  await onAll(pages, checkWidth);
  await onAll(pages, async page => {
    await page.setViewportSize({ width: 1024, height: 310 });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
    await page.setViewportSize({ width: 1440, height: 900 });
    await checkWidth(page);
  });
});

async function transfer(pages, host, next, name) {
  await pass(host).click();
  await nominee(host, name).click();
  await onAll(pages, async page => {
    await expect(page.locator('[data-candidate]')).toHaveCount(0, { timeout: 2000 });
    await expect(page.locator('[data-cm-stage]')).toBeVisible();
    await expect(page.locator('[data-cm-stage]')).toHaveAttribute('data-cm-phase', 'crownDelivery');
  });
  const choice = next.getByRole('dialog', { name: 'You have the crown!' });
  await expect(choice).toBeVisible({ timeout: 8000 });
  for (const page of pages.filter(p => p !== next)) {
    await expect(page.getByRole('dialog', { name: 'You have the crown!' })).toHaveCount(0);
    await expect(button(page, 'Reveal Cards')).toHaveCount(0);
  }
  return choice;
}

test('direct transfer keeps the old PM observing, and a voting leader stays a player', async ({ context }) => {
  const pages = await desktop(context);
  const [host, alice, bob] = pages;
  await button(alice, '8').click();
  await button(bob, '5').click();
  const choice = await transfer(pages, host, alice, 'Alice');
  await button(choice, 'Player + PM').click();
  await expect(button(alice, '8')).toHaveAttribute('aria-pressed', 'true');
  await expect(host.locator('[data-card-picker]')).toHaveCount(0);
  await expect(button(alice, 'Reveal Cards')).toBeEnabled();
  const second = await transfer(pages, alice, bob, 'Bob');
  await button(second, 'PM only').click();
  await expect(button(bob, 'Reveal Cards')).toBeEnabled();
  await expect(bob.locator('[data-card-picker]')).toHaveCount(0);
  await expect(button(alice, '8')).toHaveAttribute('aria-pressed', 'true');
  await onAll(pages, page => expect(page.locator('[data-phase-label]')).toHaveText('Voting (1/1)'));
  await button(bob, 'Reveal Cards').click();
  await onAll(pages, page => expect(page.getByRole('dialog').locator('strong')).toHaveText(['8']));
});

test('PM only preserves revealed results through refresh until next round', async ({ context }) => {
  const pages = await desktop(context);
  const [host, alice, bob] = pages;
  await button(host, '+ Add tasks').click();
  await host.locator('[data-task-title-input]').fill('Shared score');
  await button(host, 'Save').click();
  await onAll(pages, page => expect(page.locator('[data-task-chip]')).toHaveCount(1));
  await Promise.all([button(alice, '5').click(), button(bob, '8').click()]);
  await expect(host.locator('[data-phase-label]')).toHaveText('Voting (2/2)');
  await button(host, 'Reveal Cards').click();
  await onAll(pages, page => expect(page.getByRole('dialog').locator('strong')).toHaveText(['8']));
  await button(host, 'Close').click();
  await expect(host.locator('[data-pixel-runner]')).toHaveCount(0);
  const choice = await transfer(pages, host, bob, 'Bob');
  await button(choice, 'PM only').click();
  await expect(choice).toHaveCount(0);
  await bob.reload();
  await expect(bob.getByRole('dialog').locator('strong')).toHaveText(['8']);
  await button(bob.getByRole('dialog'), 'New Round').click();
  await onAll(pages, async page => {
    await expect(page.locator('[data-task-chip-score]')).toHaveText('8');
    await expect(page.locator('[data-phase-label]')).toHaveText('Voting (0/1)');
  });
  await expect(bob.locator('[data-card-picker]')).toHaveCount(0);
});

test('transfer aborts when the selected player leaves before delivery', async ({ context }) => {
  const [host, alice, bob] = await desktop(context);
  await pass(host).click();
  await nominee(host, 'Alice').click();
  await expect(bob.locator('[data-cm-stage]')).toBeVisible();
  await alice.goBack();
  await expect(host.locator('[data-cm-stage]')).toHaveCount(0);
  await expect(pass(host)).toBeEnabled();
  await expect(pass(bob)).toHaveCount(0);
  await expect(host.locator('[data-phase-label]')).toHaveText('Voting (0/1)');
});

test('late windows catch up with the live sheep instead of restarting it', async ({ context }) => {
  const [host, honza, late] = await onAll(['Host', 'Honza', 'Alice'], name => lobby(context, name));
  const code = await create(host);
  await join(honza, code);
  for (const key of 'okta') await honza.keyboard.down(key);
  for (const key of 'okta') await honza.keyboard.up(key);
  const x = page => page.locator('[data-pixel-runner]').evaluate(el => el.getBoundingClientRect().x);
  await expect.poll(() => x(host)).toBeGreaterThan(300);
  await join(late, code);
  await expect(late.locator('[data-sheep-scene]')).toBeVisible();
  const positions = await onAll([host, honza, late], x);
  expect(Math.max(...positions) - Math.min(...positions)).toBeLessThan(125);
  await onAll([host, honza, late], page => expect(page.locator('[data-sheep-scene]')).toHaveCount(0));
});

// Start at a known cinematic beat through the local QA adapter, without
// changing the browser clock, so the real join path runs after the exit.
async function scene(host, type, age, name, ttl = 14000) {
  const playerId = await host.getByTestId('player-' + name).getAttribute('data-player-id');
  await host.evaluate(async ({ type, age, ttl, name, playerId }) => {
    const { db, ref, set } = await import('./session-firebase.js');
    const code = new URL(location.href).searchParams.get('room');
    const startedAt = Date.now() - age;
    await set(ref(db, 'rooms/' + code + '/meta/syncedEvent'), {
      type, playerId, playerName: name, startedAt, expiresAt: startedAt + ttl, fromSide: 'top',
    });
  }, { type, age, ttl, name, playerId });
  return playerId;
}

for (const [type, age] of [['train', 8100], ['dbbPipeline', 6400]]) {
  test('late ' + type + ' viewers see one moving passenger after the door opens', async ({ context }) => {
    const [host, alice, late] = await onAll(['Host', 'Alice', 'Bob'], name => lobby(context, name));
    const code = await create(host);
    await join(alice, code);
    const id = await scene(host, type, age, 'Alice');
    await join(late, code);
    await onAll([host, alice, late], async page => {
      const sprite = page.locator(`[data-character-id="player-${id}"]`);
      await expect(sprite).toBeVisible({ timeout: 1800 });
      await expect(sprite).toHaveAttribute('data-motion', 'walking');
      await expect(page.getByTestId('player-Alice')).toBeVisible({ timeout: 10500 });
      await expect(sprite).toHaveCount(1);
    });
  });
}

test('refresh during crown delivery keeps the crown on the live successor in every window', async ({ context }) => {
  const pages = await desktop(context);
  const [host, alice] = pages;
  const oldId = await host.getByTestId('player-Alice').getAttribute('data-player-id');
  await pass(host).click();
  await nominee(host, 'Alice').click();
  await onAll(pages, page => expect(page.locator('[data-cm-stage]')).toHaveAttribute('data-cm-winner', oldId));
  await alice.reload();
  await onAll(pages, page => page.waitForFunction(previous => {
    const winner = document.querySelector('[data-cm-stage]')?.dataset.cmWinner;
    if (!winner || winner === previous) return false;
    const player = document.querySelector('[data-character-id="player-' + winner + '"]')?.getBoundingClientRect();
    const crown = document.querySelector('[data-cm-crown]')?.getBoundingClientRect();
    return player && crown && Math.abs(crown.x - player.x - 17) < 1 && Math.abs(crown.y - player.y + 22) < 1;
  }, oldId, { timeout: 5500 }));
  await expect(alice.getByRole('dialog', { name: 'You have the crown!' })).toBeVisible();
  await alice.keyboard.press('Escape');
  await expect(button(alice, 'Reveal Cards')).toBeVisible();
  await onAll(pages, page => expect(page.locator('[data-cm-crown]')).toHaveCount(1));
});

test('an expired ceremony left in storage cannot block a new crown selection', async ({ context }) => {
  const pages = await desktop(context);
  const [host] = pages;
  // Simulate everyone leaving during an older handover, before cleanup.
  await host.evaluate(async () => {
    const { db, ref, set } = await import('./session-firebase.js');
    const code = new URL(location.href).searchParams.get('room');
    const old = Date.now() - 120000;
    await set(ref(db, 'rooms/' + code + '/meta/pmRoulette'), {
      schemaVersion: 4, ceremonyId: 'old', manual: true, wasCompressed: true,
      candidateIds: ['former'], winnerId: 'former', outgoingLeaderHadCrown: false,
      outgoingLeaderIndex: 0, winnerIndex: 0, startedAt: old, expiresAt: old + 30000,
    });
  });
  await pass(host).click();
  await onAll(pages, page => expect(page.locator('[data-candidate]')).toHaveCount(2, { timeout: 1800 }));
  await host.keyboard.press('Escape');
  await onAll(pages, page => expect(page.locator('[data-candidate]')).toHaveCount(0));
});

test('opening ceremony targets the current seat after a join and desktop resize', async ({ context }) => {
  const [host, alice] = await onAll(['Host', 'Alice'], name => lobby(context, name));
  await host.emulateMedia({ reducedMotion: 'reduce' });
  const code = await create(host, 'Player');
  const id = await host.getByTestId('player-Host').getAttribute('data-player-id');
  // Wait for the opening walk to start, then change both the roster and
  // the viewport while the PM still approaches the first player.
  await host.waitForFunction(() => document.querySelector('[data-character-id="pm"]')?.style.zIndex === '55');
  await Promise.all([host.setViewportSize({ width: 1660, height: 900 }), join(alice, code)]);
  await onAll([host, alice], async page => {
    await expect(page.locator('[data-cm-crown]')).toBeVisible();
    await expect.poll(() => page.evaluate(id => {
      const pm = document.querySelector('[data-character-id="pm"]').getBoundingClientRect();
      const seat = document.querySelector('[data-figure-placeholder="' + id + '"]').getBoundingClientRect();
      return Math.hypot(pm.x - seat.x, pm.y - seat.y - 15);
    }, id), { timeout: 950 }).toBeLessThan(1);
  });
  await expect(pass(host)).toBeEnabled();
  await onAll([host, alice], page => expect(page.locator('[data-cm-crown]')).toHaveCount(1));
});

async function crowdedDesktop(context) {
  const pages = await desktop(context);
  await pages[0].evaluate(async () => {
    const { db, ref, update } = await import('./session-firebase.js');
    const code = new URL(location.href).searchParams.get('room');
    const now = Date.now() - 60000;
    await update(ref(db, 'rooms/' + code + '/players'), Object.fromEntries(
      Array.from({ length: 22 }, (_, i) => ['seat' + i, {
        name: 'Guest' + i, joinedAt: now + i, role: 'player', isLeader: false, disconnected: false,
      }])
    ));
  });
  await onAll(pages, page => expect(page.locator('[data-player-id]')).toHaveCount(24));
  return pages;
}

test('a crowded board restores the idle pose after players change rows', async ({ context }) => {
  const pages = await crowdedDesktop(context);
  await onAll(pages, async page => {
    const sprite = page.locator('[data-character-id="player-seat9"]');
    await page.setViewportSize({ width: 920, height: 800 });
    await expect(sprite).toHaveAttribute('data-motion', 'walking');
    await expect(sprite).toHaveAttribute('data-motion', 'idle');
    const idle = await sprite.evaluate(async node => {
      const { computePlayerShadow } = await import('../src/components/PlayerFigure.jsx');
      const reference = document.createElement('div');
      reference.style.boxShadow = computePlayerShadow('Guest9');
      const pixels = node.querySelector('[data-pixel-gait] > div > div');
      return !!reference.style.boxShadow && pixels.style.boxShadow === reference.style.boxShadow;
    });
    expect(idle, 'A stopped player should have both feet at rest').toBe(true);
  });
});

test('crowded rooms keep the last row selectable and update only the charged pose', async ({ context }) => {
  const pages = await crowdedDesktop(context);
  const [host] = pages;
  await pass(host).click();
  const pick = nominee(host, 'Guest21');
  await onAll(pages, page => expect(page.locator('[data-candidate]')).toHaveCount(24));
  await onAll(pages, page => page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)));
  await onAll(pages, page => expect(page.locator('[data-character-sprite="player"][data-motion="idle"]')).toHaveCount(24));
  await onAll(pages, page => expect.poll(() => page.evaluate(() => {
    const bottom = Math.max(...Array.from(document.querySelectorAll('[data-player-tag]'),
      tag => tag.getBoundingClientRect().bottom));
    return document.querySelector('[data-character-id="pm"]').getBoundingClientRect().top - bottom;
  }), { timeout: 1500 }).toBeGreaterThanOrEqual(8));
  const pixels = (page, id) => page.locator('[data-character-id="player-seat' + id + '"] [data-pixel-gait] > div > div')
    .evaluate(node => node.style.boxShadow);
  const idle = await pixels(host, 21);
  const neighbor = await pixels(host, 20);
  await pick.hover();
  await onAll(pages, async page => {
    await expect(page.locator('[data-character-id="player-seat21"] .charging')).toHaveCount(1);
    expect(await pixels(page, 21) === idle).toBe(false);
    expect(await pixels(page, 20) === neighbor).toBe(true);
  });
  // The first player can occupy the upper-left corner after scrolling.
  await host.locator('[data-status-bar]').hover();
  await onAll(pages, async page => {
    await expect(page.locator('.charging')).toHaveCount(0);
    expect(await pixels(page, 21) === idle).toBe(true);
  });
});

// Simulate the short window in which a peer still sees a card picker
// after another client has already committed a phase or task change.
// Only the incoming QA notification is delayed. Writes still use IDB.
async function delayPeerUpdates(context) {
  await context.addInitScript(() => {
    window.BroadcastChannel = class extends BroadcastChannel {
      set onmessage(listener) {
        super.onmessage = event => {
          if (window.holdRoomUpdates) window.resumeRoomUpdates = () => {
            window.holdRoomUpdates = false;
            listener(event);
          };
          else listener(event);
        };
      }
    };
  });
}

test('a late click cannot change a result already revealed by the leader', async ({ context }) => {
  await delayPeerUpdates(context);
  const pages = await desktop(context);
  const [host, alice, bob] = pages;
  await button(alice, '3').click();
  await button(bob, '3').click();
  await onAll(pages, page => expect(page.locator('[data-phase-label]')).toHaveText('Voting (2/2)'));
  await alice.evaluate(() => { window.holdRoomUpdates = true; });
  await button(host, 'Reveal Cards').click();
  const result = page => page.getByRole('dialog').locator('strong');
  await expect(result(bob)).toHaveText('3');
  await button(alice, '21').click();
  await alice.evaluate(() => window.resumeRoomUpdates());
  await expect(result(alice)).toHaveText('3', { timeout: 3500 });
  await onAll(pages, page => expect(result(page)).toHaveText('3'));
});

test('a late click for the previous task cannot vote on the next one', async ({ context }) => {
  await delayPeerUpdates(context);
  const pages = await desktop(context);
  const [host, alice, bob] = pages;
  await button(host, '+ Add tasks').click();
  await host.locator('[data-task-title-input]').fill('Alpha');
  await button(host, '+ Add row').click();
  await host.locator('[data-task-title-input]').last().fill('Beta');
  await button(host, 'Save').click();
  const active = page => page.locator('[data-task-chip-active="true"]');
  await onAll(pages, page => expect(active(page)).toContainText('Alpha'));
  await alice.evaluate(() => { window.holdRoomUpdates = true; });
  await host.locator('[data-task-panel-toggle]').focus();
  await host.keyboard.press('Tab');
  await expect(button(host, 'Select Beta')).toBeFocused();
  await host.keyboard.press('Enter');
  await expect(active(bob)).toContainText('Beta');
  await expect(active(alice)).toContainText('Alpha');
  await button(alice, '13').click();
  await alice.evaluate(() => window.resumeRoomUpdates());
  await expect(active(alice)).toContainText('Beta');
  await button(bob, '5').click();
  await expect(button(bob, '5')).toHaveAttribute('aria-pressed', 'true');
  await onAll(pages, page => expect(page.locator('[data-phase-label]')).toHaveText('Voting (1/2)', { timeout: 2000 }));
  await expect(button(alice, '13')).toHaveAttribute('aria-pressed', 'false');
});

test('fast hover switches and a returning candidate never restore an old charge', async ({ context }) => {
  const pages = await desktop(context);
  const [host, alice, bob] = pages;
  await pass(host).click();
  await onAll(pages, page => expect(page.locator('[data-candidate]')).toHaveCount(2));
  for (const name of ['Alice', 'Bob', 'Alice', 'Bob']) await nominee(host, name).hover();
  await onAll(pages, page => expect(page.locator('[data-charged]')).toHaveAttribute('data-candidate', 'Bob'));
  await expect(bob.locator('[data-power-level]')).toHaveAttribute('data-power-level', '2');
  await bob.goBack();
  await onAll([host, alice], page => expect(page.locator('[data-candidate]')).toHaveCount(1));
  await host.mouse.move(10, 10);
  await bob.goForward();
  await onAll(pages, async page => {
    await expect(page.locator('[data-candidate]')).toHaveCount(2);
    await expect(page.locator('[data-charged], .charging, [data-chosen]')).toHaveCount(0, { timeout: 1700 });
  });
  await nominee(host, 'Alice').hover();
  await expect(alice.locator('[data-chosen]')).toBeVisible();
  await host.keyboard.press('Escape');
  await onAll(pages, page => expect(page.locator('[data-chosen], .charging')).toHaveCount(0));
});

test('continuous desktop resizing keeps players moving toward their seats', async ({ context }) => {
  const pages = await desktop(context);
  const [host] = pages;
  // Finish fresh entrances together before moving the window edge.
  await pass(host).click();
  await onAll(pages, page => expect(page.locator('[data-candidate]')).toHaveCount(2));
  await button(host, 'Cancel').click();
  await onAll(pages, async page => {
    await expect(page.locator('[data-candidate]')).toHaveCount(0);
    const id = await page.getByTestId('player-Alice').getAttribute('data-player-id');
    const sprite = page.locator('[data-character-id="player-' + id + '"]');
    const slot = page.locator('[data-figure-placeholder="' + id + '"]');
    const x = async locator => (await locator.boundingBox()).x;
    await expect.poll(async () => Math.abs(await x(sprite) - await x(slot))).toBeLessThan(1);
    const start = await x(sprite);
    for (let step = 1; step <= 12; step++) {
      await page.setViewportSize({ width: 1280 + step * 24, height: 720 });
      await page.waitForTimeout(65);
    }
    const distance = await x(sprite) - start;
    expect(distance, 'during a 144px shift the avatar must move before resizing stops').toBeGreaterThan(45);
    await expect.poll(async () => Math.abs(await x(sprite) - await x(slot))).toBeLessThan(1);
  });
});

test('the reopen button never flashes over a card flip or a new round', async ({ context }) => {
  const pages = await desktop(context);
  const [host, alice, bob] = pages;
  await Promise.all([button(alice, '5').click(), button(bob, '8').click()]);
  await onAll(pages, async page => {
    await expect(page.locator('[data-phase-label]')).toHaveText('Voting (2/2)');
    await page.evaluate(() => {
      window.reopenFlashes = 0;
      const observer = new MutationObserver(records => {
        for (const record of records) for (const el of record.addedNodes) {
          if (el.matches?.('.results-open')) window.reopenFlashes++;
        }
      });
      observer.observe(document.querySelector('[data-room]'), { childList: true, subtree: true });
    });
  });
  await button(host, 'Reveal Cards').click();
  await onAll(pages, async page => {
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(await page.evaluate(() => window.reopenFlashes)).toBe(0);
    await button(page, 'Close').click();
    await button(page, 'Show results').click();
    await expect(page.getByRole('dialog').locator('strong')).toHaveText('8');
  });
  await button(host.getByRole('dialog'), 'New Round').click();
  await onAll(pages, async page => {
    await expect(page.locator('[data-phase-label]')).toHaveText('Voting (0/2)');
    expect(await page.evaluate(() => window.reopenFlashes)).toBe(1);
  });
});

test('restoring motion cannot turn a revealed card face down', async ({ context }) => {
  const pages = await desktop(context);
  const [host, alice, bob] = pages;
  await alice.emulateMedia({ reducedMotion: 'reduce' });
  await Promise.all([button(alice, '5').click(), button(bob, '8').click()]);
  await expect(host.locator('[data-phase-label]')).toHaveText('Voting (2/2)');
  await button(host, 'Reveal Cards').click();
  await onAll(pages, async page => {
    await button(page, 'Close').click();
    const card = page.getByTestId('player-Bob').locator('.card-flip-container > div');
    await expect(card).toHaveText('8');
    await card.evaluate(node => {
      window.cardFrames = [];
      new MutationObserver(() => window.cardFrames.push(node.textContent))
        .observe(node, { childList: true, subtree: true, attributes: true, characterData: true });
    });
  });
  await alice.emulateMedia({ reducedMotion: 'no-preference' });
  await alice.waitForTimeout(900);
  await onAll(pages, async page => {
    expect(await page.evaluate(() => window.cardFrames)).not.toContain('?');
    await expect(page.getByTestId('player-Bob').locator('.card-flip-container > div')).toHaveText('8');
  });
});

test('same-name voters keep independent cards while a manager only observes ballots', async ({ context }) => {
  const [host, first, second] = await Promise.all([
    lobby(context, 'Host'), lobby(context, 'Honza', { profile: 'first' }), lobby(context, 'Honza', { profile: 'second' }),
  ]);
  const code = await create(host);
  await onAll([first, second], page => join(page, code));
  await expect(host.locator('[data-card-picker]')).toHaveCount(0);
  await Promise.all([button(first, '5').click(), button(second, '13').click()]);
  await expect(host.locator('[data-phase-label]')).toHaveText('Voting (2/2)');
  await button(host, 'Reveal Cards').click();
  await onAll([host, first, second], async page => {
    await expect(page.getByRole('dialog')).toBeVisible();
    const cards = page.getByTestId('player-Honza').locator('.card-flip-container > div');
    await expect(cards).toHaveCount(2);
    expect((await cards.allTextContents()).sort()).toEqual(['13', '5']);
  });
});

test('the reveal locks attendance through reconnect, reload and task scoring', async ({ context }) => {
  const pages = await desktop(context);
  const [host, alice, bob] = pages;
  await button(host, '+ Add tasks').click();
  await host.locator('[data-task-title-input]').fill('Fixed result');
  await button(host, 'Save').click();
  await onAll(pages, page => expect(page.locator('[data-task-chip]')).toHaveCount(1));
  await Promise.all([button(alice, '3').click(), button(bob, '21').click()]);
  await expect(host.locator('[data-phase-label]')).toHaveText('Voting (2/2)');
  await button(host, 'Reveal Cards').click();
  const result = page => page.getByRole('dialog').locator('strong');
  await onAll(pages, page => expect(result(page)).toHaveText('13'));
  await bob.goBack();
  await onAll([host, alice], async page => {
    await expect(page.getByTestId('player-Bob')).toHaveCount(0);
    await expect(result(page)).toHaveText('13', { timeout: 1500 });
    await expect(page.locator('[data-result-bar]')).toHaveCount(2);
    await expect(page.locator('.reveal-number').first()).toHaveText('13');
  });
  await alice.reload();
  await expect(result(alice)).toHaveText('13');
  await button(host.getByRole('dialog'), 'New Round').click();
  await onAll([host, alice], page => expect(page.locator('[data-task-chip-score]')).toHaveText('13'));
  await bob.goForward();
  await onAll(pages, page => expect(page.locator('[data-phase-label]')).toHaveText('Voting (0/2)'));
});

test('split reveal omits absent voters and keeps both columns when a voter leaves later', async ({ context }) => {
  const pages = await desktop(context);
  const [host, alice, bob] = pages;
  await button(host, '✂ Split').click();
  await onAll([alice, bob], page => expect(page.locator('[data-split-picker]')).toBeVisible());
  const vote = async (page, fe, be) => {
    const rows = page.locator('[data-split-row]');
    await button(rows.first(), fe).click();
    await button(rows.last(), be).click();
  };
  await Promise.all([vote(alice, '3', '13'), vote(bob, '21', '?')]);
  await expect(host.locator('[data-phase-label]')).toHaveText('Voting (2/2) FE/BE');
  await bob.goBack();
  await expect(host.locator('[data-phase-label]')).toHaveText('Voting (1/1) FE/BE');
  await button(host, 'Reveal Cards').click();
  const results = page => page.getByRole('dialog').locator('strong');
  await expect(results(host)).toHaveText(['3', '13']);
  await bob.goForward();
  await onAll(pages, async page => {
    await expect(page.getByTestId('player-Bob')).toBeVisible();
    await expect(results(page)).toHaveText(['3', '13'], { timeout: 3200 });
    await expect(page.getByRole('dialog')).not.toContainText('? Bob');
  });
  await alice.goBack();
  await onAll([host, bob], async page => {
    await expect(page.getByTestId('player-Alice')).toHaveCount(0);
    await expect(results(page)).toHaveText(['3', '13']);
  });
});

test('the leader announcement shares one lifetime and leaves the controls usable', async ({ context }) => {
  const pages = await desktop(context);
  const [host, alice, bob] = pages;
  await button(bob, '8').click();
  const choice = await transfer(pages, host, alice, 'Alice');
  await button(choice, 'Player + PM').click();
  const banner = page => page.getByTestId('leader-banner');
  await onAll(pages, page => expect(banner(page)).toBeVisible());
  const accessible = await button(alice, 'Reveal Cards').evaluate(button => {
    const rect = button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
  });
  expect(accessible, 'the banner must let the new leader use Reveal Cards immediately').toBe(true);
  await onAll(pages, async page => {
    const notice = await banner(page).boundingBox();
    const controls = await page.locator('[data-phase-bar]').boundingBox();
    expect(notice.y + notice.height).toBeLessThan(controls.y);
  });
  await onAll(pages, page => expect(banner(page)).toHaveCount(0, { timeout: 5700 }));
  await bob.reload();
  await expect(button(bob, '8')).toHaveAttribute('aria-pressed', 'true');
  await expect(banner(bob)).toHaveCount(0, { timeout: 800 });
});

test('a former PM-only leader keeps the revealed score but cannot be nominated again', async ({ context }) => {
  const pages = await desktop(context);
  const [host, alice, bob] = pages;
  const cara = await lobby(context, 'Cara');
  await join(cara, new URL(host.url()).searchParams.get('room'));
  pages.push(cara);
  await Promise.all([button(alice, '3').click(), button(bob, '21').click()]);
  await expect(host.locator('[data-phase-label]')).toHaveText('Voting (2/3)');
  await button(host, 'Reveal Cards').click();
  await onAll(pages, page => button(page, 'Close').click());
  await expect(host.locator('[data-pixel-runner]')).toHaveCount(0);
  const first = await transfer(pages, host, alice, 'Alice');
  await button(first, 'PM only').click();
  const second = await transfer(pages, alice, bob, 'Bob');
  await button(second, 'Player + PM').click();
  await pass(bob).click();
  await onAll(pages, async page => {
    await expect(page.locator('[data-candidate="Cara"]')).toHaveCount(1);
    await expect(page.locator('[data-candidate]')).toHaveCount(1, { timeout: 1200 });
  });
  await expect(nominee(bob, 'Alice')).toHaveCount(0);
  await bob.keyboard.press('Escape');
  await onAll(pages, async page => {
    await button(page, 'Show results').click();
    await expect(page.getByRole('dialog').locator('strong')).toHaveText('13');
  });
  await button(bob.getByRole('dialog'), 'New Round').click();
  await onAll(pages, page => expect(page.locator('[data-phase-label]')).toHaveText('Voting (0/2)'));
  await expect(alice.locator('[data-card-picker]')).toHaveCount(0);
});

test('crown lighting follows the shared fade on each rendered frame', async ({ context }) => {
  const pages = await desktop(context);
  const [host, alice] = pages;
  await onAll(pages, page => page.evaluate(() => {
    const sample = window.crownLighting = { maxLag: 0, fadeFrames: 0 };
    let lit = false;
    function frame() {
      const stage = document.querySelector('[data-cm-stage]');
      if (stage?.dataset.cmPhase === 'crownDelivery') {
        const backdrop = stage.querySelector('[data-cm-backdrop]');
        const tint = stage.querySelector('[data-cm-tint]');
        const level = Number(backdrop.style.opacity);
        if (level >= 0.251) lit = true;
        if (lit && level > 0.001 && level < 0.251) sample.fadeFrames++;
        for (const layer of [backdrop, tint]) {
          const lag = Math.abs(Number(getComputedStyle(layer).opacity) - Number(layer.style.opacity));
          sample.maxLag = Math.max(sample.maxLag, lag);
        }
      }
      if (!stage && lit) return;
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }));
  const choice = await transfer(pages, host, alice, 'Alice');
  await button(choice, 'Player + PM').click();
  await onAll(pages, async page => {
    await expect(page.locator('[data-cm-stage]')).toHaveCount(0);
    const sample = await page.evaluate(() => window.crownLighting);
    expect(sample.fadeFrames).toBeGreaterThan(1);
    expect(sample.maxLag).toBeLessThan(0.005);
  });
});

test('leaving during crown selection releases the target even when the leader returns', async ({ context }) => {
  const pages = await desktop(context);
  const [host, alice, bob] = pages;
  await button(bob, '8').click();
  await pass(host).click();
  await nominee(host, 'Alice').hover();
  await expect(alice.locator('[data-chosen]')).toBeVisible();
  await host.goBack();
  await expect(button(host, 'Create Room')).toBeVisible();
  await onAll([alice, bob], page => expect(page.locator('[data-candidate], [data-chosen]')).toHaveCount(0));
  await expect.poll(() => alice.evaluate(async () => {
    const { db, ref, get } = await import('./session-firebase.js');
    const code = new URL(location.href).searchParams.get('room');
    return (await get(ref(db, 'rooms/' + code + '/meta/syncedEvent'))).val()?.type;
  })).not.toBe('crownPick');
  await host.mouse.move(10, 10);
  await host.goForward();
  await expect(host.locator('[data-room-title]')).toBeVisible();
  await expect(pass(host)).toBeEnabled({ timeout: 2500 });
  await onAll(pages, async page => {
    await expect(page.locator('[data-candidate], [data-chosen], .charging')).toHaveCount(0);
    await expect(page.locator('[data-phase-label]')).toHaveText('Voting (1/2)');
  });
  await pass(host).click();
  await onAll(pages, page => expect(page.locator('[data-candidate]')).toHaveCount(2));
  await expect(alice.locator('[data-chosen]')).toHaveCount(0);
});

test('refreshing a bystander keeps the live crown selection and charge', async ({ context }) => {
  const pages = await desktop(context);
  const [host, alice, bob] = pages;
  await pass(host).click();
  await nominee(host, 'Alice').focus();
  await expect(alice.locator('[data-power-level]')).toHaveAttribute('data-power-level', '2');
  await bob.reload();
  await expect(bob.locator('[data-room-title]')).toBeVisible();
  await onAll(pages, async page => {
    await expect(page.locator('[data-candidate]')).toHaveCount(2, { timeout: 2400 });
    await expect(page.locator('[data-charged]')).toHaveAttribute('data-candidate', 'Alice');
    await expect(page.locator('[data-power-level]')).toHaveAttribute('data-power-level', '4');
  });
  await expect(alice.locator('[data-chosen]')).toBeVisible();
  await expect(bob.locator('[data-chosen]')).toHaveCount(0);
  await host.keyboard.press('Escape');
  await onAll(pages, page => expect(page.locator('[data-charged], [data-chosen]')).toHaveCount(0));
});

test('simultaneous arrivals keep their seats under a stationary pointer on reload', async ({ context }) => {
  const pages = await onAll(['Host', 'Alice', 'Bob'], name => lobby(context, name));
  const [host, alice, bob] = pages;
  const code = await create(host);
  await join(bob, code);
  await join(alice, code);
  await host.evaluate(async code => {
    const { db, ref, get, update } = await import('./session-firebase.js');
    const seats = ref(db, 'rooms/' + code + '/players');
    const players = (await get(seats)).val();
    const now = Date.now();
    await update(seats, Object.fromEntries(Object.entries(players)
      .map(([id, p]) => [id, { ...p, joinedAt: now }])));
  }, code);
  await pass(host).click();
  const order = page => page.locator('[data-candidate]').evaluateAll(nodes => nodes.map(n => n.dataset.candidate));
  await onAll(pages, page => expect(page.locator('[data-candidate]')).toHaveCount(2));
  const initial = await order(host);
  await nominee(host, 'Alice').hover();
  await expect(alice.locator('[data-chosen]')).toBeVisible();
  await bob.reload();
  await expect(bob.locator('[data-candidate]')).toHaveCount(2);
  await onAll(pages, async page => {
    expect(await order(page)).toEqual(initial);
    await expect(page.locator('[data-charged]')).toHaveAttribute('data-candidate', 'Alice');
  });
  await expect(alice.locator('[data-chosen]')).toBeVisible();
});
