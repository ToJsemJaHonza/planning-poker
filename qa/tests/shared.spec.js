import { test, expect } from '@playwright/test';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const onAll = (pages, run) => Promise.all(pages.map(run));

async function lobby(context, name, { width = 1280, query = '', profile = name } = {}) {
  const page = await context.newPage();
  page.on('pageerror', error => { throw error; });
  await page.setViewportSize({ width, height: 720 });
  // Web Locks and the fixture database are shared. Namespace just the two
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
