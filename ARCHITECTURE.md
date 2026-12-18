# Planning Poker — Architecture & Limitations

This document captures **how the app actually works**, **what broke and why**, and **the current limitations** so the next engineer (human or AI) can make good decisions fast.

---

## 1. Stack overview

| Layer             | Tech                                                    |
|-------------------|---------------------------------------------------------|
| UI framework      | React 19 (functional components only)                   |
| Build/dev server  | Vite 8 + @vitejs/plugin-react (Fast Refresh HMR)        |
| Styling           | Inline style objects + `src/index.css` for keyframes + `src/styles/*.css` |
| State (real-time) | Firebase Realtime Database (free tier, no Auth)         |
| Graphics          | Pure CSS `box-shadow` pixel sprites, 5 px per "pixel"   |
| Tests             | Vitest + jsdom + @testing-library/react                 |
| Deployment        | GitHub Pages via GitHub Actions                         |

No Redux, no query layer, no UI framework, no CSS preprocessor. The entire runtime is ~400 kB unminified JS — we want to keep it that way.

---

## 2. Event system (entrance animations)

Cinematic entrance animations (Richard's train, Tomáš's DBB pipeline, and anything else we add next) live in a dedicated **registry + engine** under `src/events/`.

```
src/events/
├── entranceEvents.js      ← registry: array of event configs
├── useEntranceEvents.js   ← engine hook: trigger detection, mutex, state derivation
└── EntranceStage.jsx      ← renderer: mounts whatever event is active
```

### Adding a new entrance (e.g. "Karel on a skateboard")

1. **Write the animation component** in `src/components/`. It receives the Firebase payload as props. It manages its own timers and doesn't need callbacks (`onDone`, `onPlayerExit` are no longer required — the engine derives everything from `syncedEvent`).

2. **Add a registry entry** to `entranceEvents.js`:
   ```js
   {
     type: 'skateboard',
     match: (name) => isKarelName(name),
     buildPayload: (name) => ({ type: 'skateboard', playerName: name, fromLeft: Math.random() > 0.5 }),
     duration: 8000,
     Component: Skateboard,
     getHiddenPlayer: (payload) => payload.playerName,
   }
   ```

3. **That's it.** No changes to `PlayerList`, `Room`, `useRoom`, or any test. The engine will:
   - Detect newly joined Karels on the leader's client
   - Roll `ENTRANCE_CHANCE`
   - Fire a Firebase `syncedEvent` (respecting the mutex — no stomping on an in-flight train)
   - Auto-hide Karel from the player grid while the skateboard is mid-animation
   - Mount `<Skateboard ...>` via `EntranceStage`

### Guarantees the engine enforces

- **Mutual exclusion**: if an important event is already in `syncedEvent`, the engine refuses to start another one. This is how we prevent Richard's train and Tomáš's DBB from colliding on the same screen.
- **Once per name**: each player is only rolled once per session. Strict-mode re-runs, Firebase echoes, and player-list re-renders don't cause re-rolls.
- **No local mirror state**: activeEntrance and hiddenPlayers are derived purely from `syncedEvent`. Strict Mode's simulated unmount/remount cannot desync the UI from the global truth.
- **Leader-only trigger**: non-leader clients just observe and render. Only the leader writes to Firebase.

### Events that are NOT in the registry (yet)

- PM wizard quotes, dev quotes, fuk-eyes, chicken, OKTA sheep, special round, Richard hunger -- these are still ad-hoc. Dev quotes, fuk eyes, Alan coffee, and Richard hunger are managed by `useAmbientEvents` (leader-only periodic event producers). Porting them to a parallel registry is future work.

## 2.5 File structure

```
src/
  engine/                   Pure utilities (zero React imports)
    sprite.js               Box-shadow sprite rendering (shared by all components)
    animation.js            Easing curves, timing constants, lerp helpers
    gridPosition.js         Math-based grid position (no DOM queries)
    shallowEqual.js         60fps-optimized equality check for phase state
    useAnimationLoop.js     Shared rAF loop hook
  events/                   Entrance event system
    entranceEvents.js       Registry of cinematic entrances (Train, DBB)
    useEntranceEvents.js    Engine: trigger detection, mutex, state derivation
    EntranceStage.jsx       Renderer: mounts whatever event is active
    slotMachine.js          Crowning Machine pure helpers (payload, phase tables, RNG)
    ceremonyPhases.js       Phase state computation (crown removal, delivery, reels)
    useCinematicHandoff.js  Walk-from-cinematic-to-grid-slot transition
  hooks/
    useRoom.js              Room subscriptions, presence, voting, leader election
    useCrownPass.js         Shared candidate selection and new leader role
    useSlotMachine.js       Phase machine for the PM Crowning Machine ceremony
    useCrownOwnership.js    Single source of truth for crown location
    useRoomStartCrowning.js Mini-ceremony for first player's crown delivery
    useWizardPosition.js    JS-driven wizard walk (replaces CSS keyframes)
    useAmbientEvents.js     Leader-only periodic events (dev quotes, fuk eyes, etc.)
  components/
    Room.jsx                Main orchestrator (header, task, players, picker, modals)
    PlayerList.jsx           Player grid with join/leave animations
    PlayerFigure.jsx        Deterministic pixel-art figure from name hash
    Wizard.jsx              PM sprite (idle walk + ceremony pose)
    Crown.jsx               Crown sprite with anchor modes
    SlotMachineStage.jsx    Ceremony overlay (3-act: crown removal, cabinet, delivery)
    SlotMachine.jsx         Slot cabinet visual
    SlotReel.jsx            Single reel with ribbon scroll
    SlotFiller.jsx          Filler sprites (crown, trophy, coffee, etc.)
    Train.jsx               Richard's Shinkansen entrance
    DbbPipeline.jsx         Tomas's DBB pipe entrance
    CardPicker.jsx          Voting card picker (normal + split FE/BE)
    ResultModal.jsx         Vote results with histogram
    RevealBackground.jsx    Floating numbers on reveal
    Chicken.jsx / Sheep.jsx Easter egg animations
    Landing.jsx             Room creation / join screen
    NamePrompt.jsx          Player name entry
    ErrorBoundary.jsx       Crash recovery UI
    room/                   Room sub-components (header, task bar, phase bar, etc.)
    player/                 Player sub-components (card, walking figure, voting cards)
  styles/                   CSS files for keyframe animations
    base.css                Core keyframes (walk-in, walk-out, reveal, float)
    walk.css                Walking animation classes
    events.css              Entrance event animations (train, DBB, chicken, sheep)
    ceremony.css            Crowning Machine animations (cabinet, crown, spotlight)
    wizard.css              Wizard positioning
    responsive.css          Mobile breakpoints
```

Shared constants:
- `src/components/room/styles.js` exports `pixel` (the Press Start 2P font family)
- `src/engine/sprite.js` exports `PX`, `spriteToBoxShadow`, `SPRITE_PIXEL_STYLE`
- `src/engine/animation.js` exports timing constants and easing utilities

## 3. Data flow

```
┌─────────────────────────────┐
│        Firebase RTDB        │   /rooms/{code}/
│                             │       meta/  (phase, task, splitMode,
│                             │               specialRound, syncedEvent, pmQuote, leaderChangedAt)
│                             │       players/{connectionId}/  (name, vote, voteFe, voteBe, isLeader, role, joinedAt)
└─────────┬─────────┬─────────┘
          │         │
          ▼         ▼
   onValue subs   set/update/remove
          │         │
┌─────────┴─────────┴─────────┐
│       src/hooks/useRoom.js  │   Main room subscription and actions.
│                             │   Exposes: players, phase, task, splitMode,
│                             │            specialRound, pmQuote, oktaEvent,
│                             │            syncedEvent, fireSyncedEvent,
│                             │            isLeader, connected, leaderChangedAt,
│                             │            castVote, castVoteFe, castVoteBe,
│                             │            toggleSplit, revealCards, newRound,
│                             │            updateTask, triggerOkta
└────────────────┬────────────┘
                 ▼
       ┌─────────────────────────────┐
       │    src/components/Room.jsx  │  Orchestrates: header, task bar,
       │                             │   PlayerList, CardPicker, PM bar,
       │                             │   ResultModal, Wizard, leader banner,
       │                             │   ErrorBoundary wraps the whole thing
       └─────────────────────────────┘
```

### 3.1 Leader election

- `claimSession` assigns leadership to the first seat in a room transaction. A manager can also claim a leaderless room. A replacement connection inherits the previous seat.
- After a disconnect, the earliest connected candidate waits ten seconds for the leader to return. Votes and quotes must leave that deadline alone. The candidate rechecks the roster, waits out blocking scenes and writes an automatic election to `meta/pmRoulette`. During crown delivery, `resolvePmRoulettePromotion` updates the leader flags together.
- Reduced motion and Escape shorten local visuals only. Escape is available after two seconds of an automatic election. Shared promotion and cleanup follow the room clock even if every viewer skips.

#### Pass the Crown

1. The leader starts a 60-second `meta/syncedEvent` of type `crownPick`. Keep candidates on the board. Only connected players other than the leader qualify. Escape and Cancel end selection. Hover or focus sets `target` and `chargeAt` once. Each window derives four levels at 1.1-second intervals. Only the target feels screen shake. Keep the edges clear and respect reduced motion.
2. Selecting a player rechecks the owner, event and candidate in a room transaction. It swaps selection for `meta/pmRoulette` with `manual: true` and the selected winner. A voting leader gives up their crown first. A manager goes straight to delivery.
3. `clearPmRoulette` checks the ceremony ID and commits the transfer once at completion. If the recipient left, the current leader keeps control. The previous leader keeps their role and votes. A former manager observes.
4. Only the successor sees the role dialog (`choosing`). Player + PM and Escape retain voting. PM only clears all three vote fields in an open round. After reveal, `pmNext` preserves the cards through scoring and becomes `pm` when votes reset.

These are application checks in an account-free room. See [multi-window QA](qa/README.md) for the behavior expected across clients.

#### Reveal and attendance

The leader closes voting in a room transaction that clears the three vote fields
on offline, replaced and PM-only seats. This freezes the eligible cards using
the existing player records. Before reveal, counts follow live presence.
After reveal, `revealedBallots` deliberately ignores subsequent disconnects.
The dialog, animated numbers and backlog scoring all use that same set.
Keep disconnected seats until reset and count replacement chains only once.
The next round or an active task change clears all three fields for every seat.

### 2.2 Synced events

`fireSyncedEvent({ type, ... }, durationMs)` is the single channel for visual events that must be seen by **every** client:

- Caller writes to `meta/syncedEvent` in Firebase
- Every client's `onValue` listener sees the update and renders
- After `durationMs`, the caller clears `meta/syncedEvent` — but *only if* the same event is still active (we re-read before clearing)
- Important events (`train`, `chicken`) can't be overwritten by minor events (`devQuote`)

If the producer disconnects before cleanup, an expired event can remain in storage. The room subscription filters expired events and elections ignore them. Late viewers use `startedAt` to catch up with live scenes.

### 2.3 Per-player presence

Each document owns a separate connection ID. `onDisconnect(playerRef).update({ disconnected: true })`
preserves its votes, role, leadership and join order. On every `.info/connected = true`,
setup first creates a complete player record with `disconnected: true` if needed,
then arms the one-shot disconnect handler, then publishes `disconnected: false`.
This order matters: Firebase validates the queued disconnect write at registration
time, and the production player rule requires `name`. Registering the partial
disconnect update before a new player's record exists fails with `PERMISSION_DENIED`.
Existing player records are preserved. `connected` becomes true
only after setup succeeds; failed setup exposes a retry action. Stale asynchronous
setup is ignored after unmount or another connection generation. A reconnect does
not recreate a room whose metadata was deleted after it had loaded.

Invitations join as players regardless of the role used in another room. Reloads
restore the role from the preceding connection's roster entry, including the Manager UI.
Presence follows the Firebase connection timeout; there is no additional heartbeat.

### 2.4 Task voting context

Changing the active task clears all three vote fields, the shame timer and the
revealed phase in the same update as the task change. This also applies when the
backlog editor deletes the active task or first adds tasks to a free voting round.
Edits that keep the active task preserve votes. Finalizing a new score clears the
previous scoring mode's fields so the task strip and text export use the latest result.

### 2.5 Duplicate-session takeover

Each document uses a unique `players/{connectionId}` slot. `onDisconnect`
marks that slot disconnected; reconnect rearms the handler and restores presence
only if the connection still owns its slot. Votes survive network interruptions.

`sessionIdentity.js` stores a browser-profile ID in localStorage and remembers
the preceding connection in sessionStorage for reloads. `claimSession` atomically
transfers all three vote fields, role, leadership and join order in a room
transaction. The former slot becomes a disconnected `replacedBy` tombstone,
excluded from the public roster. Late disconnects and vote writes cannot affect
the new connection. Reloading an evicted tab does not reclaim the room.

Additional-tab takeovers enqueue timestamped `meta/sessionEvictions` entries.
The queue waits for existing cinematics and blocks new synced events. The shared
character stage drives the PM, hammer and old avatar; reduced motion omits the
flight, and JS still animates when CSS animations are disabled. The former tab
unsubscribes when its event expires. Reloads transfer state without this scene.
Expired event payloads are discarded on the next takeover; tombstones remain
until room deletion to keep retired clients fenced out.

The identity is scoped to an origin and browser profile, not physical hardware.
Different browsers, private sessions and storage-disabled clients cannot be
reliably identified as one computer without an account or a pairing mechanism.
Same-name users in different profiles remain independent. See
[the local QA fixture](qa/SESSION_EVICTION.md) for reproducible cross-tab checks.

---

## 3. Animations — how they really work

### 3.0 Unified character stage (the single source of figure motion)

Every animated character in the app — PM, grid players, entering cinematic
figures (Richard's train, Tomáš's pipe), the outgoing leader during crown
ceremonies — lives on ONE `CharacterStage` and is driven by the same
`Character` model. The stage is created once in `Room.jsx`
(`useCharacterStage`) and mounted as a single `<CharacterStage stage={stage} />`
overlay.

**Why:** Before this refactor each figure had its own mount site with its
own coordinate convention and its own snapshot logic. Whenever control
handed off between subsystems (idle PM → slot-machine PM, train figure →
grid player, leader → outgoing-leader walk-off) the two sides disagreed
about the starting pixel and the user saw a teleport. The unified stage
kills the handoff as a concept: the same character instance persists
across every mode, so the next action always starts from
`char.position` — whatever pixel it actually is right now.

**Files:**
- `src/engine/character.js` — `createCharacter`, `tickCharacter`,
  imperative actions (`walkTo`, `wait`, `setPose`, `setBubble`,
  `giveCrown`, `arcCrownTo`, `teleport`, `interrupt`, `sequence`).
- `src/engine/characterActions.js` — action dispatcher (one `advanceAction`
  per type).
- `src/engine/characterLayout.js` — shared coordinate convention. CENTER
  coords everywhere; `getGroundY()` is the ground-row y for every ground
  walker.
- `src/hooks/useCharacterStage.js` — stage runtime, subscribes to the
  shared `MotionRuntime` for per-frame `tickAll(characters, now)`.
- `src/components/CharacterStage.jsx`, `CharacterSprite.jsx` — rendering.
- Directors that write to the stage:
  - `usePmDirector` — PM idle ping-pong + ceremony mirror (Act 1 / Act 3
    position, pose, facing, bubble, crown).
  - `usePlayerDirector` — grid players (join, leave, reshuffle) + outgoing
    leader walk-off at crown ceremony `leaderWalkOff`.
  - `useEntranceDirector` — cinematic entrances (train, DBB pipe) exposing
    `walkFromDoor({ playerId, door })`; `Train.jsx` / `DbbPipeline.jsx`
    render scenery only and call this at their "exit" beat.

**The one invariant (src/engine/character.js `startAction`):**
```js
char.action = { ...action, from: { ...char.position }, startedAt: now };
```
Breaking this line — e.g. caching `from` at mount, or snapshotting via
`useEffect` — reintroduces the original PM teleport. `character.test.js`
and `usePmDirector.test.js` contain regression tests that fail under
that sabotage.

Every moving non-character thing (train, pipe, chicken, sheep, reveal
background) uses one of these supporting techniques:

### 3.1 Sliding CSS `@keyframes` (train, chicken, sheep, SPECIAL ROUND overlay)

Pure CSS animation on a positioned element. No React re-renders involved.
Fast and cheap. Character motion *used* to live here too (player walk-in /
walk-out, PM idle walk); those are all gone now — `src/styles/walk.css`
was deleted with this refactor.

### 3.3 Firebase-synced timed sequences (Richard's train)

The train is a fully-synced visual event:

1. Leader detects Richard joining → `fireSyncedEvent({ type: 'train', ... }, 9500)`
2. Every client sees the event and mounts `<Train>`
3. Train's own `useEffect` runs a cascading `setTimeout` schedule from
   `rails → arrive → stopped → bubble → exit → depart → fadeRails → done`
4. On `exit` it asks the entrance director to teleport Richard's
   persistent character to the train door and walk it to his grid slot.
   On arrival the director calls `markArrived` so PlayerList's placeholder
   flips to a visible card — the character is already sitting on it, so
   there's no DOM swap.
5. On `done` it calls `onDone` (the parent unmounts Train)

**The bug we fixed:** the effect used to depend on `[onPlayerExit]`. Every
parent re-render passed a new callback reference, which made React re-run
the effect — clearing the old timers via the cleanup and starting a
brand-new set. Result: non-owners saw the train arrive twice. Fix:
callbacks and the director are stashed in refs, the effect has `[]` deps,
and we have a regression test that re-renders the parent with fresh
callbacks every 1 s and asserts `onPlayerExit` fires exactly once.

---

## 4. Known technical limits & gotchas

1. **React Strict Mode double-invokes effects.** Any effect that mutates a ref based on external state must be idempotent. `PlayerList`'s "new player detection" effect is idempotent because `knownRef.current` is a `Set`.
2. **`vi.mock` path resolution.** Tests mock `src/firebase.js` via a Vitest setup file alias; see `src/test/setup.js` and `src/test/firebase-mock.js`. If you add a new module that imports Firebase, make sure tests don't accidentally hit the real thing.
3. **Race on room creation.** See 2.1. Not defended against yet.
4. **Background tab throttling.** `setInterval` in a background tab is heavily throttled. Walking animations that continue in background tabs may look janky. We don't currently pause them.
5. ~~**No reconnect UI.** `useRoom` tracks a `connected` boolean from initial setup, but it never flips back to `false` if Firebase drops. Adding reconnection awareness via Firebase's `.info/connected` reference is future work.~~ **Resolved.** `useRoom` now subscribes to `.info/connected` so `connected` tracks the live socket. `Room.jsx` keeps the room rendered after a mid-session drop and overlays a "Reconnecting…" banner (sticky `wasEverConnectedRef`).
6. **Inline styles everywhere.** This is a deliberate choice for this app size, but if the repo grows, extracting a shared style object or moving to CSS modules is the natural next step.
7. **Fast Refresh demands single-component exports.** `PlayerList.jsx`, `ResultModal.jsx` etc. export *only* their default component. Pure helper functions live in `<name>.utils.js` siblings. This keeps HMR surgical — editing `PlayerList.jsx` won't trigger a full-page reload.
8. **No auth.** Connection IDs and browser-profile IDs prevent accidental session collisions, but are not authentication or an authorization boundary. Names are display labels, not identity.
9. ~~**CSS animations throttle under `prefers-reduced-motion`**. We don't currently respect this media query. A11y improvement opportunity.~~ **Resolved.** `src/styles/responsive.css` carries an extensive `@media (prefers-reduced-motion: reduce)` block that disables idle/walk/celebrate/shame animations, and additionally collapses entrance-event keyframes (chicken, sheep, train) and class-based DBB pipeline animations to no-op final frames. Guarded by `src/styles/reducedMotion.test.js`.

---

## 5. Test architecture

```
src/
  test/
    setup.js             ← vitest setup (testing-library, localStorage cleanup, matchMedia polyfill)
    firebase-mock.js     ← in-memory Firebase Realtime Database clone
    utils.test.js        ← pure helpers: generateRoomCode, isRichardName, hashDir, computeStats, name sanitization
  hooks/
    useRoom.test.js      ← integration tests for the Firebase-backed hook
  components/
    Train.test.jsx           ← regression: onPlayerExit fires exactly once under re-renders
    PlayerList.test.jsx      ← walk-in / walk-out / PM filtering / split mode / hidden votes
    NamePrompt.test.jsx      ← name sanitization + maxLength
    ErrorBoundary.test.jsx   ← catches render errors and shows recovery UI
```

Every bug we fix is accompanied by a regression test that we explicitly verify **would have failed** before the fix.

### Running
- `npm test` → single pass of every test file
- `npm run test:watch` → dev loop

---

## 6. What's intentionally simple

- No routing library — just `?room=CODE` in the URL parsed at startup
- No global state — `Room` reads everything via `useRoom`
- No UI library — pixel-art visuals + Press Start 2P font
- No translation — Czech-English mix in UI strings; we haven't had a reason to split them out

These are deliberate, not oversights. Only add abstraction when it would genuinely reduce friction, not to match what "real" React apps look like.

---

## 7. When you're about to break this

Before touching:

- **`useRoom.js`** — understand the leader promotion loop; read tests first.
- **`Train.jsx`** — effect deps are `[]` by design, callbacks in refs. Don't regress.
- **`PlayerList.jsx`** — `WalkingFigure` lives at module scope for a reason. Don't inline it.
- **`index.css` keyframes** — walkInFromLeft/Right only translates X. Vertical bob is per-figure.
- **`firebase-mock.js`** — if you change it, re-run the useRoom integration tests.

When in doubt: write the regression test first, watch it fail without your change, watch it pass with your change, and only then commit.
