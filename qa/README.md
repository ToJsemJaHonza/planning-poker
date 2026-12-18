# Browser animation QA

`npm run dev:qa` opens the **actual Room, components, hooks and CSS** with a
deterministic in-memory Firebase adapter. Open
http://127.0.0.1:5173/planning-poker/qa/ and expand **QA controls** to watch
train/pipe entrances, guest join/leave, connection loss, shame and leader
departure. Task editing, voting, split mode and result dialogs use the normal UI.

Useful query parameters:

- `?role=pm&count=8`: manager view, wrapped roster.
- `?viewer=1&role=pm&count=6`: ordinary player watching a manager leave.
- `?viewer=1&role=player&count=6`: ordinary player watching a crowned leader leave.
- `?motion=none&count=6`: CSS animation/transition disabled, JS motion retained.
- `?motion=reduced`: quiet visual effects. Automated tests also emulate the OS preference.
- `?app`: real name prompt/lobby, for startup and blocked-storage tests.
- `?app&gallery`: detailed character gallery with the unchanged PM as reference;
  compare idle, both walk frames, hands on hips, card holding, peeking and stress.

**Leader leaves** changes the database presence flag; the production election
hook waits its normal 10-second reconnect grace before starting the ceremony.
The default six-player ceremony then runs for 21.3 seconds. No skip or simulated
clock is used in the cross-browser succession tests.

## Automated checks

```sh
npm ci
npx playwright install chromium firefox webkit
npm run test:browser
npm test
npm run lint
npm run build
```

The browser suite runs in Chromium, Firefox and WebKit at desktop and mobile
sizes. It checks font loading, measured figure alignment after layout/scroll/
resize, floating task panel stability, modal controls, blocked storage, CSS-off
entrances, reduced motion, task particle/gauntlet cleanup, and both succession
paths. Succession samples PM position on each animation frame and verifies one
stage crown, no large short-frame jumps, and the successor's final head anchor.
The pixel-art pass additionally checks the special-round panel at 320px,
animal gait changes with CSS animations disabled, and the sheep caption staying
inside the viewport. These scenes have saved mobile screenshots too.
Tests retain failure traces/screenshots; selected visual checkpoints are saved
in `test-results/`. `npx playwright show-report` opens the HTML report.

During development, the new motion/roster/crown tests were also run against
the selected original implementations from `5690bad`: 11 regressions failed
there and all 30 tests in those files passed with the fixes restored.

## Room reliability checks

1. In Manager view, use **Everyone votes**, close QA controls, add two tasks and
   save. The new active task must start at zero votes. Vote again, edit the list
   and remove the active task: its replacement must also start at zero votes.
2. In Player view, choose a card, then use **Toggle connection** twice. The first
   click now executes the mock's one-shot disconnect handler as well as changing
   socket state. The reconnect banner clears on return, the avatar reappears and
   the chosen card remains. Repeat to check that disconnect was rearmed.
3. Opening a room by invitation in the full App fixture must show voting cards.
   The fixture uses a fresh in-memory database on reload, so Manager role
   restoration across reloads is covered by component/hook tests.

## Scope and limitations

### Opt-in live connection check

`node qa/live-connection-smoke.mjs` runs the actual `useRoom` hook against the
database configured by the `VITE_FIREBASE_*` environment variables. On Node 22+
you can also use `node --env-file=.env qa/live-connection-smoke.mjs`.
This is separate from CI and the local mock fixture: it makes real database writes.
It atomically claims two new rooms using the app's real code generator, verifies
that an unnamed disconnect payload is rejected by the production `name` rule,
then checks Manager and Player joins, a server-observed vote, and two real
disconnect/reconnect cycles. Cleanup is restricted to rooms with the original
diagnostic marker and only the expected diagnostic players.

The supplied production rules accept only `[A-HJ-NP-Z2-9]{6}` room codes. Do not
use random base-36 codes for access diagnostics: forbidden characters cause a
read denial unrelated to presence setup. No rules deployment is needed for the
connection-order fix.

### Local fixture limitations

The QA fixture uses local data. Production Firebase rules and network delivery
are outside this suite. Tabs are independent by default. Use `?app&shared`
for a shared local database across tabs in one browser context.
The existing hook integration suite tests database operations using the same
adapter. WebKit is an engine-level compatibility check, not a claim of testing
every Safari/iPhone version or GPU. Smoothness assertions catch discontinuities;
they do not promise a fixed frame rate on every device.

QA files are excluded from the production Vite entry point and Vitest discovery.
GitHub CI runs all three browser engines and publishes the report artifacts.
Succession reports also attach the complete PM position samples and show both
sides of any detected jump. Set `QA_PORT` (for example `5174`) to run this suite
against an isolated worktree without reusing another branch's local server.

## Motion implementation notes

- PM is the visual reference: ink outlines, warm paper, gold and pointer blue;
  smooth travel with small stepped poses, pixel sparks and hard contact shadows.
  Animal gait and dust share their existing timeline; task effects use square
  grains and stepped portal corners. Text translates without stretching/spinning.
- Generated players retain the 12×14 grid and 60×70 layout footprint. Material
  highlights, collars, seams and shoes do not move their head/ground anchors.
  The name hash is deterministic; the zero-shift hair-color selection now uses
  the hash instead of cancelling it out. Other trait selections are preserved.
- Shared `MotionRuntime` remains the only animation-frame scheduler.
- Grid anchors are measured after layout/fonts/resize and compensated for scroll;
  decorative nod/tremble translations never become walking targets.
- Cinematic scenes derive their phase and primary transforms from one absolute
  event timestamp, including CSS-off and resumed/late-client behavior.
- Card flip deadlines are bounded, cancellable and robust to early timers.
- Fonts are bundled locally, including Latin Extended/Czech glyphs.
- Task editor changes are drafts until Save. Draft previews are local; successful
  saves atomically publish task changes plus a timestamped effect in `taskList`.
  Other clients render the same saved operation without a second network write.
  A maximum of three canvas bursts and 1200 grains per removed row bounds cost;
  reduced motion uses a 180ms fade. Expired events never replay on later joins.

## Multi-window regression checks

Run `npm run test:browser -- qa/tests/shared.spec.js`. For a quick check,
use `npx playwright test qa/tests/shared.spec.js --project chromium -g "crowded|late click|fast hover"`.
Each scenario runs
concurrent Playwright pages on one origin using `?app&shared`. IndexedDB
transactions serialize fixture writes across browser processes. BroadcastChannel
notifies peers after commit. Only the name and device preferences are
namespaced per profile. Reusing the profile exercises duplicate tabs. These
checks cover UI and shared state, without real network latency or automatic
server disconnects. The ordinary single-page fixture stays isolated.

Review each fix by reproducing the failure first, checking the same scenario
afterward and exercising the adjacent interaction. Keep the existing pixel art.

- **Lobby** — At 320 px the intrinsic code field clipped both action buttons.
  Both must fit fully after font load. Two windows can create and join one
  room. Passed Chromium, Firefox and WebKit.

- **Grid cost** — Four desktop windows (manager, observer, old and new Alice)
  measured the stationary roster 120 times each in 1.2 s during BONK in
  Chromium. Keep layout observers mounted through animation-only renders.
  All three engines passed the limit of fewer than 8 reads per window while
  the PM moved, the old window retired and the replacement kept its vote.

- **Reload** — A quick refresh showed three avatars to peers for two
  voters. The roster now derives the previous connection from the retired
  record, skips re-entry and removes its outgoing sprite, except when BONK
  owns it. Three windows verified one sprite per player, retained vote and
  no duplicate entrance. The four-window takeover still passed in all engines.

- **Back and Forward** — Browser Back leaves the socket open in the lobby.
  Mark only this connection offline on Room unmount, omitting it from peer
  counts. Forward restores the same seat and vote. Manager and other player
  both verified 1/2 → 0/1 → 1/2 in all three engines.

- **Election under load** — Five vote changes previously postponed
  succession past the reconnect grace. The earliest connected eligible
  player waits 10 seconds, rechecks presence, and defers until any blocking
  scene finishes. An expired train must stay hidden even when the previous
  leader failed to clear its record. In all three engines the two remaining windows saw the
  same winner, one crown each, one controller overall and the last vote.

- **Split voting** — Switching off immediately must cancel SPECIAL ROUND
  across all windows, without clearing another cinematic. Switching back
  on starts one fresh intro. All engines passed the three-window test
  including concurrent FE/BE votes, numeric medians, an abstention and reset.

- **Mixed motion preferences** — Reduced motion used to terminate the shared
  ceremony at 1.5 s. Only that viewer should settle early. Promotion and cleanup
  follow room timing. A second window must reach spinning and crownDelivery.
  Add a third viewer and press Escape during spinning. Only that viewer
  should skip to the crown. No early controls, one leader after delivery.
  All three viewers finished with one crown each in every browser engine.

- **Keyboard task selection** — Tab reaches pending task titles only.
  Enter and Space use the same action as mouse selection. Links stay
  independent. All three windows saw both switches and cleared votes in
  each browser engine.

- **Pass the Crown, selection** — Only the leader sees the action when
  eligible voters are present. All windows see the same candidates and
  highlighted player. Hover or keyboard focus charges a candidate, leaving
  clears the effect. Escape or Cancel dismisses it. Verified the screenshot
  and tested three windows across all engines.

- **Selection stays on the board** — Keep the real stage sprites, name
  tags and grid. The vote space shows pitches and Tasks yields the floor
  temporarily. No candidate dialog. The shared target and chargeAt timestamp
  drive four levels spaced 1.1 s apart. Only the target gets a screen
  shake. Reduced motion keeps static cues. Tested all engines with three
  windows, including immediate exit, focus and cancellation.

- **Visual decision** — Keep the edges of the screen empty. Charging belongs
  on the sprite. Do not bring back side flames or full-screen overlays.

- **Right edge** — Reserve scrollbar space only when scrolling is needed.
  Keep header edges stationary during charging. Each window filled the
  desktop viewport, scrolled at 310 px height and returned to full width
  on resize in Chromium, Firefox and WebKit.

- **Direct transfer** — Click the candidate or use Tab and Enter. A manager
  starts crown delivery immediately (5 s). For a voting leader, removal
  comes first (10 s total). No lottery. The finishing transaction checks the
  same ceremony and a connected recipient. Leaving before completion keeps
  the original leader in charge. The old role stays unchanged, so previous
  managers observe and previous voting leaders keep voting. Only the new
  leader chooses Player + PM (Escape defaults to this) or PM only. The latter
  clears normal and split votes during voting. After reveal, existing cards
  count through scoring and the next round starts without the new PM.
  Three-engine checks covered chained transfers, a departing recipient,
  refresh, result persistence and scoring.

- **Late joins** — Firebase events use startedAt. Both renderer registries
  now use that timestamp, with timestamp as a legacy fallback. A third
  window joining during Honza’s OKTA sheep used to lag by 691 px. All
  engines passed the 125 px tolerance across three windows.

- **Train and pipe handoff** — Joining after the door beat used to leave
  the passenger hidden. The stage must already own the sprite at the first
  timeline tick. Continue the remaining easing curve from elapsed time.
  Both late-entry scenes passed in three windows in all three engines.

- **Animal gait** — Sample the next foot pose on animation frames.
  A polling interval that spans both poses can miss a whole stride.
  Both sprites must step and travel with CSS animations disabled.

- **Reload during delivery** — A replacement connection keeps the same
  ceremony ID. The live target can change. In each of three windows the
  crown must reach the replacement avatar before delivery finishes, with
  one role prompt and one crown afterward. Verified in all three engines.

- **Expired ceremony** — If every viewer left before cleanup, the next
  Pass the Crown action clears the expired record atomically. Live
  ceremonies still block selection. Verified with three windows per engine.

- **Simultaneous joins** — Two WebKit checks on Linux lost a player at
  setup when sharing a localStorage snapshot. Keep the joins concurrent.
  Read and write each fixture snapshot in one IndexedDB transaction,
  then notify peers. Recheck refresh, split votes and mixed motion together.

- **Opening crown** — Resize the creator's desktop from 1280 to 1660 px
  and join from a second window during the PM walk. The destination used
  to miss by 136 px. At casting time the PM must line up with the current
  seat within 1 px in both windows. The first completed tick clears only
  the matching ceremony. Passed in Chromium, Firefox and WebKit.

- **Idle poses** — On a 24-seat board, narrow the desktop to 920 px.
  After changing rows, the player should resume their own idle pose.
  The previous renderer froze on the last walking frame. Compared the
  actual pixel shadows in three windows per browser engine.

- **Stationary figures** — The stage models mutate in place, so memoize
  primitive visual props. In a one-second Chromium development sample with
  three windows and 24 players, a temporary counter at PlayerFigure entry
  for 22 stationary guests measured 2,376 calls per window before, 0 after.
  This counts React calls, not GPU paints. Confirm that the last row still
  charges on hover, neighbors retain their pose and moving to the footer
  restores the idle sprite. All three engines passed.

- **Last row clearance** — A manager's status bar previously left the
  PM walking over the bottom row of names. Include the bar in the bottom
  reserve for managers with controls. Scroll to the bottom during selection
  and check at least 8 px between tags and PM in all three windows. Verified
  with 24 seats in Chromium, Firefox and WebKit.

- **Delayed votes** — Hold only Alice's incoming QA notifications while
  the leader reveals or switches tasks. Her old picker can still receive a
  click. Revalidate phase, active task, split mode and seat in the same room
  transaction as the vote. An old 21 used to turn an already revealed 3
  into 13. All three windows must retain 3. After a switch, only a new
  vote for the current task counts. Passed in all three engines.

- **Repeated task switches** — When switching with Enter then Space,
  inactive rows took on the text color as a border. Keep the existing
  three-pixel gold and neutral borders on every transition. Checked both
  computed colors and all three windows' active tasks in each engine.

- **Interrupted charge** — Hover rapidly between two candidates, leave
  from the charged seat, move the pointer away and return with Forward.
  Removing the hovered button can skip pointerleave. Clear the stored
  target when it disconnects and bind release events to that candidate.
  Three-window tests verified a clean return, fresh hover and cancellation.

- **Continuous resize** — A 144 px shift used to move the avatar by just
  1.7 px before the resize stopped. Redirect an ongoing walk from the last
  rendered position without restarting the gait. Drive twelve desktop size
  changes in three windows, check progress during the drag and alignment
  afterward. Passed in all engines.

- **Result timing** — Only display Show results after an explicit close.
  Observe DOM insertions from reveal through reopening and New Round.
  Each of three viewers should see exactly one insertion, with none during
  the flip or reset. Keep the dialog until reset completes and ignore
  overlapping round starts. Passed in all engines including split scoring.

- **Motion change after reveal** — Switching reduced motion off after
  reveal used to paint a question mark in place of a visible 8. Keep
  a flip settled through preference changes until voting starts again.
  Watched the card in all three windows and verified all engines.

- **Identical display names** — Two Honza windows have distinct device
  profiles. They vote 5 and 13 concurrently, both cards remain distinct
  on reveal and the observing manager has no picker. The companion hook
  check rejects stale card actions from a PM-only seat. All engines passed.

- **Lock attendance at reveal** — With votes 3 and 21, the rounded median
  must stay 13 if the second voter leaves after reveal. Check the histogram,
  animated numbers, a reload and the recorded score. In split mode, a voter
  who left before reveal cannot add 21 or ? by returning. The remaining 3/13
  stays locked when its owner leaves later. Verified in all three engines.

- **Leadership announcement** — The 4.5 second fade starts at the shared
  leaderChangedAt timestamp. A reload must not replay it. Check the center
  hit target of Reveal Cards immediately after choosing a role, plus the
  banner position above the controls on all desktops. Passed in all engines.

- **Repeated transfers after reveal** — With four windows, give Alice the
  crown, choose PM only, then hand it to Bob as a voting leader. Only Cara
  can volunteer. Alice's revealed 3 must still count in the median of 13.
  Her seat becomes an observer on reset. Automatic elections also skip this
  pending observer role. The grid and animated sprites share one index of
  candidates, avoiding a roster scan per sprite per frame.

- **Crown lighting** — Sample both overlays on animation frames during a
  direct transfer. The browser's computed opacity must stay within 0.005 of
  the ceremony clock, including the final fade. A second CSS transition used
  to trail the clock by 0.076 in Chromium. Passed in all three engines.
  Keep each viewer's own scroll position even when the recipient stands
  below the fold. The ceremony must never pan or zoom another window.

- **Interrupted selection** — Navigate Back while the leader points at a
  player. The first remaining candidate releases the abandoned pick after
  checking its owner, timestamp and presence. Forward must preserve votes
  and leadership, with no pending charge. A quick reconnect also clears
  the owner's stale pick. Already confirmed deliveries continue normally.

- **Bystander refresh** — Keep keyboard focus on Alice, refresh Bob's window
  at charge level two and check the same target reaches level four in every
  window. Only Alice feels the shake. A refreshed target loses its old charge.
  A takeover by another tab still supersedes selection with its own scene.

- **Simultaneous joins** — Set identical joinedAt values for two players,
  hover Alice and refresh Bob. Seat order, charged sprite and local shake
  must stay consistent in all three windows. Use the stable device ID as a
  tie-breaker in the grid, election and animation position calculations.
  The pointer and keyboard reload cases passed twice in each browser.
