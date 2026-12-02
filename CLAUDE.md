# Claude Code — Project Context

## Quick orientation

- **What this is:** A keyboard-driven terminal UI (Ink/React) for downloading and tagging music tracks from streaming platforms.
- **Current state:** Working pipeline (v0.2.4 released; the next changes are under "Unreleased" in [CHANGELOG.md](CHANGELOG.md)) — links, albums and playlists of Spotify, YouTube, SoundCloud, Deezer, Apple Music and Tidal → cross-platform discovery → yt-dlp / Soulseek download → tagged audio file (FLAC by default, other formats or none via Settings → Download). See [README.md](README.md) for what a user gets and [TODO.md](TODO.md) for what is left.
    - Run the local script [scripts/TREE.ps1](scripts/TREE.ps1) to get the full project tree
- **Target state:** [docs/designs/](docs/designs/) (screenshots contain the most detail) and the "Promised … but not built yet" list in [TODO.md](TODO.md).

## Key documents

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Short architecture map: layers, the task pipeline, provider registries, data on disk. Read this before exploring the codebase.
- [docs/RELEASING.md](docs/RELEASING.md) — How to release a version (changelog → bump → tag) and how the GitHub release page is built.
- [docs/audits/](docs/audits/) — Code audits, one per release (`AUDIT-v<version>.md`): findings with evidence, suggested fixes and what became of each. `TODO.md` refers to their IDs (`DL-01`, `YTDLP-01`…).
- [docs/projects/README.md](docs/projects/README.md) — High-level technical projects (roadmap and history). Older projects may describe code that has since been removed; they say so at the top.

## Provider extensibility

> **Philosophy**: We don't want to hardcode metadata/download providers! They must be interchangeable and extensible. The app should be able to support any number of metadata and download providers without requiring changes to the core pipeline logic or UI components.

Adding a new provider should require changes in only two places:

1. A new service class file (the implementation)
2. One `.register(MyService)` call in `initMusicApp()` (`src/flows/musicDownloadFlow/init.ts`)

Optional static capabilities a service class can declare (all read generically — never branch on a provider key):

- `static consent: { title, message }` — the provider sends data to a third party or spends the user's quota, so it is **off until the user allows it, once** (a confirm dialog shown on first use; `utils/discoveryConsent.ts`). Its `enabled` default must be `false`. Used by Songlink and Claude.
- `static onRequest = true` (discovery services) — **not part of the discovery stage** unless the user turns on its `autoSearch` setting (a checkbox the service declares in its `defaultSettings`, default `false`; read generically): it runs when the user asks, with a button under the track's sources and its `sourceList.askLastResort` shortcut (which asks the first offer, or stops the one running), offered by `DownloadTask.getLastResortOffers()` while a platform is still missing; the call is `rediscoverPart(key)` → `startSingleProviderDiscovery`, and `stopLastResort()` stops it. Used by Songlink (its hourly quota is small).
- `static lastResort = true` (discovery services) — slow/costly; runs on request like `onRequest` (and, with `autoSearch`, after every other source and only for the platforms still missing), and its results must pass the platform's own metadata fetch + a confidence check. Used by Claude.
- `static searchable = false` (metadata services) — the service cannot search its catalogue (Tidal without a key): its tracks only come from a pasted link or from discovery. Phase A does not ask its `searchTrack`, and a track with no result for it is not a "missing platform" a last-resort service is started for.
- `static platformAliases = ["youtubeMusic"]` (metadata services) — other platform keys whose tracks the service handles; read through `platformRegistry.canonical()` (`src/base/platformRegistry.ts`). Never compare a platform to `"youtubeMusic"` in core code.
- `static upstreamCodec = "Opus"` (metadata services) — the lossy codec every stream of the platform is in, when it is always the same (what a yt-dlp FLAC was transcoded from); leave it out when the platform serves several. Read through `platformRegistry.upstreamCodec()`.
- `static resolveLink = (url) => Promise<string> | null` (metadata services) — for short links that only say whether they are a track, an album or a playlist once followed (`link.deezer.com/s/…`): the address the link leads to, or `null` at once (no network) for any other link. Registered into `urlParserRegistry`; the import dialog and the agent's `add_tasks` call `urlParserRegistry.resolve()` / `resolveAll()` (never throws, follows each link once) before they create tasks, so a short link to an album becomes a collection.
- `static trackUrl = (id) => url` (metadata services) — canonical URL of one of the service's tracks; read through `platformRegistry.trackUrl()`.
- `static openUri = (parsed) => uri | undefined` (metadata services) — the address that opens one of the service's links in its desktop app (`spotify:track:<id>`). A link a registered service reads takes its name, colors and app address from that service (`src/utils/appLinks.ts` asks `urlParserRegistry` first); the regex/site table there is only the fallback for sites no service reads.
- `static linkPlatforms = ["youtube", "soundcloud"]` or `"any"` (download services) — the platforms whose track links the service downloads, by their metadata registry key (`"any"`: it searches every track by name, like Soulseek). `DownloadService.canDownload` reads it, and so do Settings → Download ("Uses links from: …") and the first-run picker, which show the user which platforms feed which download provider. Never list platforms anywhere else.
- `static summary = "…"` (any service) — one sentence for the user, shown in the first-run provider picker (`providerOnboarding.ts`, one `dialogBridge.matrix` screen opened through `appReady` once the intro is over).
- `static columnActions = (task) => ContextualActions[]` (any service) — extra actions for the service's column in the task list (MusicBrainz: review a match, add a missing release); read by `contextualActions.ts` through the registry, shown before the generic copy/open actions. Never branch on a provider key.
- `static settingsRows = (stored, status) => ProviderSettingsRow[]` and `static settingsStatus = () => Promise<string | undefined>` (any service) — extra rows under the provider's settings (an "Import …" action, a dim note), for what a checkbox / text / select cannot do. `settingsRows` is called every time the settings are drawn, so it must be cheap and never touch the disk; whatever has to be read (a file's age) goes into `settingsStatus`, which the settings modal awaits in the background when it opens and after every dialog closes, and passes back as `status`. An action row runs at once (it is not part of the Save / Cancel draft) and asks through `dialogBridge`. Used by yt-dlp for its cookies (`ytdlp/cookiesSettings.ts`).
- `searchTracks?(query, limit)` (metadata services, instance method) — a free-text search of the service's catalogue, best matches first. `DownloadTask.searchCatalog` asks every enabled service that has it; the chat agent's `search_music` tool is built on that, so a new provider that can search is found by Claude with no other change.
- `getAlbumDetails?(album, { withIsrcs })` (metadata services, instance method) — the whole album the track belongs to (barcode, track list, artist pages). A track's own `album` is usually the "simplified" one; the MusicBrainz checks ask the service that owns the album's link (`DownloadTask.fetchAlbumDetails`).

### Stem separation providers (P33)

A fourth registry, `stemServiceRegistry`: a class extending `StemSeparationService` (`stems/stemService.ts`) and one `register()` in `initMusicApp()`. Besides `display`, `summary`, `defaultSettings` (with `enabled: false`), `settingsRows` and `settingsStatus`, it declares `static engine: StemEngine` (install / uninstall / list, download and remove models / separate; shared by every task) and `static defaultModel`. Everything else reads them through `stems/stemProviders.ts` (`activeStemProvider`, `getStemEngine`…), never by key. Separation is **never a pipeline stage**: only `DownloadTask.startStemSeparation()` starts one (the Stems tab, a stem column's action, the Actions menu, Claude's `separate_stems`), and it counts in `isBusy()` and stops with `abortRun()`. A stem's kind comes from the model, its label and colour from `stemKindRegistry` (`stems/stemKinds.ts`). `stemRuns`, `stemPick` and `savedStems` are user data like `savedFile`: no reset path touches them (`tests/unit/stems.test.ts`).

### Extensions (P34)

Folders of JavaScript in `<data folder>/extensions/` that the app loads at start-up (`loadExtensions()`, awaited by `start()` after `initMusicApp()`, before the first render): each gets one `goblin` object and adds to the **same registries** as the app (Actions items, the four provider registries, agent tools) plus events. The author's guide is [docs/extensions.md](docs/extensions.md); the code is `src/extensions/`.

- **The API is handed in, never imported**: `src/extensions/api/types.ts` is the public contract (published as `goblin-malin/extension-api`, type-only), `api/createApi.ts` builds the object. A change to `types.ts` fails `tests/unit/extensionApiSnapshot.test.ts` until `yarn run extension-api --write`; bump `EXTENSION_API_VERSION` (`#constants`) when it breaks extensions.
- **Same rules as built-in code**: an extension changes a track only through `goblin.tasks.edit()` (named `DownloadTask` methods behind `extensionWrite()`, which refuses a busy task; `assertWritable` refuses one Claude holds), its chat tools write through `agentWrite()`, programs go through `goblin.spawn` (no secrets, `killProcessTree` on close), `goblin.fetch` has a timeout. Everything it registers is prefixed with its name (`<name>.<id>`, provider `<name>.<key>`, tool `<name>__<tool>`).
- **Events** (`musicEvents`, `flows/musicDownloadFlow/appEvents.ts`, on the generic `AppEventBus` in `base/appEvents.ts`) are emitted after the fact (`emitTrackSaved` where `savedFile` is written, `emitTrackFailed` in `start()`'s error path, `emitStemsSaved`, `emitTasksAdded` in `importTasks`; `collection.done` is derived through `Task.subscribeToAny`). Payloads are frozen views from `publicViews.ts`, built only when someone listens; a handler never blocks or throws into the pipeline. A new event goes into `ExtensionEvents` (types.ts) and gets an `emit…` function there.
- **Trust**: an extension loads only when the user said yes and its files still hash the same (`extensions.json`, `trust.ts`); otherwise it is asked after the first render (`askPendingTrust`). `--extension <folder>` / `GOBLIN_EXTENSION` loads without asking (authors); `--no-extensions` / `GOBLIN_NO_EXTENSIONS=1` starts without any. A broken extension is marked failed (`extensionStore`), never stops the app.
- **Survival**: removing or switching off an extension never loses data. Its settings stay under `extensions.<name>` in `settings.json` (never diffed away), and a provider key whose extension is not loaded is shown through `providerDisplayRegistry.setFallback` ("… is not loaded"). Code that reads a provider by a key from saved data must handle `getConstructor(key) === undefined`.

### The toolbar's Actions menu

Things to do to the whole list (not to one task) go in the **Actions** drop-down under the toolbar (`src/components/ActionsMenu/`), through `actionsMenuRegistry.register({ id, label, description, unavailableReason?, run })` (`src/base/actionsMenu.ts`); the music flow registers its items in `registerActionsMenuItems()`, called by `initMusicApp()`. `unavailableReason` is asked each time the menu opens: an item that cannot be used yet stays listed, greyed, with the reason. `run` goes after the menu has closed, so one that opens a dialog opens it from the toolbar; anything irreversible asks through `dialogBridge.confirm` first, like everywhere else. The menu hangs under the button that opened it (`toolbarAnchor`, set by `ToolbarButtonInvoker`) and is the `actionsMenu` window, with its own rebindable shortcuts (`actionsMenu.up/down/confirm/cancel`).

### Agent tools (the chat with Claude)

The chat agent ([P32](docs/projects/p32/tasks.md)) calls **tools**, each declared once with `defineAgentTool` (`src/flows/musicDownloadFlow/agent/tools/`) and registered by `registerAgentTools()` (called from `initMusicApp()`). Nothing lists tools anywhere else: the MCP server, the CLI's `--allowedTools`, `yarn run agent:tools` and [docs/agent-tools.md](docs/agent-tools.md) all read the registry.

- **After adding or changing a tool, run `yarn run agent:tools --write`**: a unit test fails when the committed `docs/agent-tools.md` is out of date. A tool needs a `summary`, an input schema, a `kind` (`read` / `write` / `confirm`), what it `locks` and an `example`, or it does not register.
- **A tool changes a track only through a named `DownloadTask` method** (`setMetadataOverride`, `selectDownloadSourceById`…), never `updateAttributes`, and goes through `agentWrite()` (`agent/taskAccess.ts`): it refuses a running task and a stale revision, spends the turn's budget and records the undo. The panels call the **same** methods (wrapped in `runUserEdit`, which turns a "Claude holds this task" refusal into a log line). A new field the user can edit gets a method that validates it and checks `assertWritable`, and goes into `computeTaskRevision` if a stale read of it matters.
- The exceptions are tools that start or stop work instead of changing a value (`separate_stems`, `stop_stems`): a running task is exactly what they act on, and there is nothing to undo. They still go through the task's own method (which checks the lock) and check and spend the turn's budget (`ctx.turn.checkBudget` / `count`).
- Anything irreversible or public is a `confirm` tool: it asks through `ctx.confirm` (safe button first, "not done" when nobody answers).
- The agent session has **no built-in tool and no web**; web research stays in the sandboxed `ClaudeClient`. Text from tasks, titles and logs is untrusted data: views return it inside fields, never inside sentences a tool writes.
- Text streaming into the chat is gathered by `ChatStore` and shown every 300 ms. Do not add a spinner or a faster timer to the chat: every React commit repaints the whole screen.

### User data is never rebuilt away

Whatever the user typed or pasted by hand must live **outside** anything the pipeline rebuilds. `metadataGroups`, `downloadSources` and the discovery results are rebuilt by restart, re-discovery and "stopped → start" — so a link the user added is stored in `TrackDownloadTask.userSources` (written _before_ anything is fetched, never cleared by any pipeline step; only the user's own **Delete** on the row, `DownloadTask.removeUserSource()`, removes an entry — **Reject** keeps it; the one exception: an extension may remove a link it added itself, marked `addedBy`, until the user adds it too) and `DownloadTask.applyUserSources()` puts each entry back among the sources every time the groups are rebuilt. A link that cannot be read right now (network, a platform switched off) stays as a row to retry, never dropped. `metadataOverride` (what the user typed over the sources' values) is the same kind of data: no reset path (`start()` from "stopped", `restart()`, `runSelected()`) may empty it (`tests/unit/userSources.test.ts`). A reset that does throw work away (restarting a finished track, or an album's tracks) asks first through `utils/confirmReset.ts`. If you add a new kind of hand-entered data, give it the same treatment and a test that restarts the task (`tests/unit/userSources.test.ts`).

Groups (`Ctrl+G`) follow the same rule: a group's tracks are tagged with its id (`parentTaskId`, which is what the list shows) and `reconcileGroups()` keeps the group's member list and count true to them; `collectionKind: "group"` never fetches, and its `restart()` never tears the tracks down. Group and ungroup only through the functions in `utils/groupTasks.ts` (they keep both sides, the track's `parentTaskId` and the group's list, in step).

### Busy and runnable tasks

Never read `task.running` or a `state` string to know whether work is going on, or what a run may start: `running` and `finishedAt` are not saved with a session, and a track run by hand (`R`, a re-fetch, a download part) never sets `running`. Ask the task: `task.isBusy()` (the pump, a part run, or the state `running`) before archiving, deleting or swapping the list (Delete, `SessionManager`, the agent's write guard all use it), and `task.isRunnable()` for what "Run all" takes (a pending or stopped track). A task loaded from a session whose saved state is `running` was cut off: `reviveTaskDates` turns it into `stopped`, so it is never busy for ever. A new kind of task overrides the two methods instead of teaching the orchestrator about its states (`tests/unit/runCandidates.test.ts`).

Every run a task makes on its own (`start()` called by hand, a part run through `trackPartRun`) has its own stop: `task.abortRun()`, which `TaskOrchestrator.stopProcessing()` and `removeTasks()` call. A stage that waits for a provider takes the run's signal and waits with `untilAborted(promise, signal)` (`tests/unit/stopRuns.test.ts`). A download row is found again by its `rowKey`, never by its position: work that outlives a change of the list (a transfer to cancel, a retry that writes its answer back) keeps the key, not the index (`tests/unit/downloadRowKeys.test.ts`). A call to the outside world has a limit: `fetchWithTimeout` / `withTimeouts` / `withTimeout` in `src/utils/timeout.ts`.

### Credentials and child processes

A provider's credentials (the fields of its `static setupWizard`) are read and written through `appSecrets` (`src/base/appSecrets.ts`), never `process.env`: `initMusicApp()` moves the declared keys out of the environment, so no program the app starts (yt-dlp, ffmpeg, mpv, the package manager, the Claude CLI) inherits them. A new provider that declares a `setupWizard` needs nothing else. A program the app starts is registered with `registerAgentCleanup(() => killProcessTree(child))` (`src/base/agent/cleanup.ts`, `src/utils/killProcessTree.ts`) so closing the app or a crash ends it; a download run ends through its task's own stop (`task.abortRun()`).

### Selecting text on the screen

The mouse is reported to the app (clicks, wheel), so the terminal's own selection is off: **the app selects and copies itself** (`src/base/selection/`). A left drag highlights the cells under it, releasing copies them (OSC 52 + the system clipboard tool, `clipboardWrite.ts`), `Alt`+drag is a rectangle. Every read or write of the system clipboard goes through `#base/systemClipboard` (never `clipboardy` directly): the test harness swaps it for a file there. Nothing in a component knows about it, and **new UI gets it for free** — do not add a "copy" button for plain text, and do not read the mouse for a drag of your own without checking the selection's rules:

- The text comes from what Ink painted, not from the React tree: the **patched Ink output stage** keeps the cells of the last frame and paints the highlight (`patches/ink/output.js` change [5], shared with the app through `globalThis` — `screenTap.ts`). `<SelectionLayer />` (in `AppInner`) only gives a change of the selection a React commit to repaint in. Stock Ink has no tap: after an Ink upgrade redo [5] (`patches/ink/README.md`) or nothing can be selected (`tests/unit/inkOutputPatch.test.ts` checks it).
- A selection is limited to the **pane** the press was in: the columns between the vertical box-drawing lines on each side of the press cell (`paneBounds`). So draw a panel with a border (`│`) and a drag in it never takes the neighbour's text. A press **on** a `│` never starts a selection: that is how a drag handle (the chat's left edge) keeps its drag. `Ctrl` / `Shift` + press is the task list's multi-select and is left alone.
- A click clears the selection (the press) and a drag only starts one once the pointer leaves the cell it went down on, so existing click handlers are unaffected. A key (`index.tsx` clears it for any non-mouse input) and the wheel clear it too, because the content moves under the highlight.
- Settings → General → "Copy text selected with the mouse" (`general.copyOnSelect`) turns it off; `Shift`+drag in the terminal itself still works either way.

### Pasted text

Most terminals catch `Ctrl+V` and type the clipboard into the app as plain input, so a "Ctrl+V" shortcut alone never fires for a paste: `ShortcutDispatcher` sees a chunk of text with links in it and opens the import dialog. A part of the screen with its own use for a pasted link (e.g. "add it to this track") registers a handler with `pasteRouter.register()` (`src/base/pasteRouter.ts`) while it is focused and returns true to claim the text; the import dialog only opens when nobody does. Keep the `Ctrl+V` shortcut as well, for terminals that deliver the key.

### Asking the user from plain TypeScript

`dialogBridge.confirm({ title, message, choices })`, `dialogBridge.choose({ title, items, noneLabel })` `dialogBridge.input({ title, message, initialValue })` (a one-line text field: the text, or `null`) and `dialogBridge.matrix({ columns, rows, cells })` (two sets of checkboxes on one screen with a grid of how they depend on each other, e.g. the first-run provider picker: every value, or `null`) (`src/base/bridges/dialogBridge.ts`) let a flow ask and `await` the answer; all resolve `null` when dismissed **or when no UI is mounted**, so "nobody answered" is never read as consent. When a list needs a lookup first (a network request), pass `body: Promise<{ items, intro?, noneLabel? } | null>` to `choose`: the dialog opens **at once** with a loader and shows the body when it arrives (`null` or a failure closes it, answered `null`) — never make the user wait on a blank screen before it opens. `confirm` also takes `{ signal }`: when it aborts (the chat turn that asked was stopped) the dialog leaves the screen, or the line if it was not shown yet, and the answer is `null` — an opener returns a "withdraw" function for that, and returns nothing else. Dialogs are shown one at a time, in the order asked. Anything that ends in a public or irreversible action (e.g. adding a release to MusicBrainz) goes through it, with the safe button first.

- `defaultSettings` entries can be `kind: "checkbox" | "textInput" | "select"`.
- A discovery anchor can set `openLabel` to name the app its `openUri` opens (e.g. "MusicBrainz Picard"); when `url` differs from `openUri`, the web page gets its own "Open in …" action. Both are generic — no provider branching in `contextualActions.ts`.

Display metadata (label, color, acronym, color variants) must **not** be hardcoded in components. Each service class declares `static readonly display: ProviderDisplay`. `ServiceRegistry.register()` reads it automatically and calls `providerDisplayRegistry.register()`. Components call `providerDisplayRegistry.get(key)` for display info.

Unregistered API platforms (youtubeMusic, deezer, appleMusic, etc.) that appear in `TrackMetadata.apiProvider` from external APIs have built-in defaults pre-loaded in `src/base/providerDisplay.ts`.

## Shortcuts & hints

> **Philosophy**: Every keyboard shortcut is user-rebindable, and every on-screen hint must reflect the _live_ binding (default + user override). Never hardcode a key label that maps to a registered shortcut — if a user remaps it in Settings, the hint must update too.

How it fits together:

- Register shortcuts with `useShortcuts({ id, shortcuts: [{ id, defaultShortcut, label, handler }], ... })`. The `id` (e.g. `sessionsModal.delete`) is the stable key the override is stored against. Dispatch already applies overrides — never call `useInput` directly (the only one lives in `ShortcutDispatcher`).
    - The one exception is a **text field** that reads the keyboard itself: `ink-text-input` (see `#components/TextInput`) and the chat's `ChatInput`, which replaces it for multi-row text. It calls `useInput` only while it has focus, announces itself with `textInputFocus`, and leaves every key that is a shortcut (Ctrl chords, Esc, Tab, ↑ ↓ PgUp PgDn) to the registry. Its own editing keys (←/→, Home/End, Ctrl+A/E/U, Backspace) are text editing, not app shortcuts, and are not rebindable. Do not add another `useInput` for anything else.
- **Hints must reference the shortcut `id`, not a literal.** Use the shared `Hint` component:
    - `<Hint label="Delete" shortcutId="sessionsModal.delete" />`
    - `<Hint label="Navigate" shortcutIds={["settingsModal.up", "settingsModal.down"]} />` (resolved literals joined with `/`)
    - The legacy `shortcut="Esc"` string prop is **only** for keys not backed by the registry (e.g. keys owned by third-party ink inputs like `ink-text-input`/`ink-select-input`, or the rebind-capture cancel). Add a comment when you use it.
- There are two hint surfaces, both already config-aware — reuse them, don't reinvent:
    - **Modals** render their own footer hints with `Hint` (resolves via the `useShortcutLiteral` hook).
    - **Panels** publish `hintLines` through `useShortcuts`; `DynamicHintBar` renders them from the registry.
- Key-label formatting (`Enter`, `Esc`, `Del`, `↑`, `↓`, …) lives in **one** place: `getShortcutLiteral()` in `src/types/actions.ts`. Add new key labels to its `KEY_LABELS` map, not in components.
- Flow contextual actions (the `ActionBar`) derive their registry ids from `getContextualShortcutIds(action)` — the single source of truth for the `taskList.contextual.*` id scheme, shared by registration (`useKeyHandlers`) and display (`ActionBar`).

## Active vs. disabled code

Registered metadata services: `spotify`, `youtube`, `soundcloud`, `deezer`, `appleMusic` (alias `itunes`), `tidal`. Discovery services: `songlink` (opt-in, on request), `musicBrainz`, `claude` (opt-in, last resort, on request — see [docs/projects/p29/tasks.md](docs/projects/p29/tasks.md)). Download services: `ytdlp`, `soulseek`. Stem separation services: `audioSeparator` (off by default, on request only — see [docs/projects/p33/tasks.md](docs/projects/p33/tasks.md)).

## Dev commands

`yarn run dev --extension <folder>` loads an extension from a folder without the trust question (`examples/extensions/` has two). `yarn run extension-api --write` refreshes the committed shape of the extension API.


```bash
yarn run dev  # start the TUI (use this)
yarn run type-check  # Check typescript errors (src/, tests/ and the TUI harness)
yarn run lint  # Check eslint errors (src/, tests/, scripts/)
yarn run format:check  # Check prettier (yarn run format to fix)
yarn test  # Vitest unit + e2e tests (yarn run test:coverage for unit coverage)
```

## TUI test harness

`scripts/tui-test/` is a headless scenario runner for validating user flows and visual appearance. See [scripts/tui-test/README.md](scripts/tui-test/README.md) for full documentation.

```bash
yarn tsx scripts/tui-test/cli.ts <scenario.json>           # JSON output
yarn tsx scripts/tui-test/cli.ts <scenario.json> --pretty  # human-readable
yarn tsx scripts/tui-test/cli.ts <scenario.json> --profile # + per-component render profiling
yarn tsx scripts/tui-test/cli.ts --all                     # every scenario of examples/, pass/fail per line
yarn tsx scripts/tui-test/sessionCli.ts start             # one app kept running: key / click / find / screen / stop
```

**To look at the real UI while changing it, use an interactive session** (`sessionCli.ts`: press a key, read the screen with row numbers, `find` a text to get its cell, `click` it) instead of writing a scenario blind. A scenario can check text (`contains` / `matches`, `assertNot`, `waitForGone`), styles (`assertStyle`), golden snapshots (`assertSnapshot`, `--update-golden`), the mouse (`click`, `drag`, `wheel`), the saved state (`assertJson`, `assertFile`), the log, the clipboard (`setClipboard` / `assertClipboard`: a file stands in for it, the real one is never touched), and run with a **fake network** (`"network"`: canned answers, nothing leaves the machine; `assertRequest`). Steps are checked before the app starts, so a typo fails at once. A failing step prints the screen, the last inputs and the log tail.

### Render profiling

`--profile` (or `"profile": { "enabled": true }` in a scenario) boots the app through `src/profiling/profiledEntry.tsx`, which installs a React devtools hook and reads per-component render timing/counts/reasons on every commit, attributed to each keystroke. The harness reports a per-component table, a per-interaction breakdown, axis-E Ink output cost, and **anomalies** (component-agnostic thresholds, so new components are covered automatically). See [scripts/tui-test/README.md](scripts/tui-test/README.md#render-profiling) and [docs/projects/p18/tasks.md](docs/projects/p18/tasks.md). The `render profile` vitest test fails CI on `error`-severity anomalies (render cascades); ms budgets are advisory `warn`s.

## Performance rules

A frame is the budget: Ink repaints the whole screen for every React commit, whatever changed. Measure with the suite in [scripts/tui-test/README.md](scripts/tui-test/README.md#performance-suite) (`perfSuite.ts` + `perfCompare.ts`) before and after a change that touches a hot path, and keep these rules:

- **Never subscribe to every task.** `tasks.map((t) => t.subscribe(...))` in an effect is O(N²): it is re-created when the task list changes and every subscription replays its callback at once. To react to "something changed", use `Task.subscribeToAny(cb)` (once per frame, however many tasks changed); to know who waits for the user, use `pendingPrompts` (`src/base/task/pending-prompts.ts`, fed by `TaskPrompt`). If a per-task subscription is really needed, pass `{ immediate: false }` when you already read the state. Pass `persistCurrent` a function, not a snapshot array, so the snapshots are built when the save happens.
- **A component that follows the session store must not re-render for a save that changes nothing it shows.** Use `useSyncExternalStore` with `subscribeToSessions` and a snapshot that is a primitive or a stable reference (`useArchivedCount`, `useCurrentSessionName`). Modals are always mounted: gate their data hooks on `isVisible` (`useSessions(query, enabled)`, `useArchive(query, enabled)`) so a closed modal costs nothing.
- **Snapshots are immutable once handed out.** `src/sessions/serialize.ts` remembers the JSON text of each task snapshot and session by object identity; changing one in place, without `notify`, would save stale text. Build a new object (`Task.get()` already does after every notification).
- **Measure the shipped build, not only the dev profile.** In `dist` React is 2–5 % of a keystroke and Ink's output stage 75–83 %; the dev profiler ranks the wrong things first. `scripts/tui-test/bench/latency.ts` (also run by `perfSuite.ts`) times first byte, settle time and bytes per key on `dist/cli.js`; `profile.build: "production"` gives frame/layout/write numbers from the profiled entry.
- **Ink is patched** (`patches/ink/`, bundled into `dist`, applied to `node_modules` by `scripts/apply-ink-patch.mjs` on `yarn install`): it caches tokenised lines, clipped slices, rows and text widths across frames. Never import from `ink`'s internals, and anything else that imports `ink` must be bundled too (`noExternal` in `tsup.config.ts`), or it would load a second, stock Ink. After an Ink upgrade follow `patches/ink/README.md`.
- **One isolated key = one frame.** A trailing-only debounce on something that paints a big panel costs a second full frame (`useDebouncedValue(..., { leading: true })` avoids it); `tests/e2e/perf.test.ts` checks the bytes of an isolated `↓`.
- **No synchronous file-system calls in render or in the download path.** Use `useFileExists` in components and `fs.promises` (see `utils/tempFile.ts`) in the pipeline.
- **Animations go through `useGlobalTicker` / `AnimatedIcon`**, never a library spinner with its own timer (it ignores Settings → Animations).
- **The footer follows the log level setting** and only re-renders when its text changes.
- **Sounds ship as Ogg Vorbis, never as WAV/MP3** (the npm package was 131 MB, 125 of them sounds). Keep a sample's base name, drop the original in a folder and run `node scripts/encode-sounds.mjs <src> <dest>`: it keeps each file's sample rate (the cue sheet's `pitched(96000, …)` and `loopSamples` count in source samples; Opus would force 48 kHz) and a unit test enforces a size budget. The drone is cut to `DRONE_SECONDS`. Check a re-encode without listening: `scripts/render-intro-mix.ts` + `scripts/compare-audio.mjs`.

## Tips for common mistakes

Prefer use of import aliases from `package.json`

```ts
import { APP_VERSION } from "../../constants"; // before
import { APP_VERSION } from "#constants"; // after
```

### Box shrinking

By default, `Box` from `ink` are shrinking with if there is no enough space **by default**.
Often it's better to specify explictly `flexShrink={0}`.

```
import { Box, Text } from "ink";
<Box flexDirection="row" flexShrink={0}>
```

### Multiple Box with `overflow="hidden"`

When multiple boxes have overflow, it make the child text overflow, even above parents.

```
<Box overflow="hidden">
  <Box overflow="hidden">
    <Text>Content</Text>
  </Box>
</Box>
```

### Don't indent with space characters

Building indentation/spacing by prepending literal spaces to a string (e.g. `"  ↳ " + name`) breaks once the
column narrows below the string's own width — the leading spaces don't participate in `wrap="truncate-end"`
or flex-shrink the way layout properties do, so text clips or overlaps unpredictably on small screens.

Use `marginLeft`/`paddingLeft` (or a fixed-`width` `Box` spacer) instead — **and give every fixed/decorative
element its own `flexShrink={0}`**, not just the outer row. A bare `<Text>` sibling in a row defaults to
`flexShrink={1}`, so once the row is too narrow for it + its sibling, Yoga shrinks it to **zero width and it
vanishes silently** — the row's `marginLeft`/`gap` still reserve their spacing, so you get blank space where
the glyph should be, easy to mistake for a rendering/font issue instead of a missing `flexShrink={0}`:

```
// before — the "↳" can vanish on a narrow column, leaving blank space in its place
<Box flexDirection="row" gap={1} marginLeft={1}>
  <Text>↳</Text>
  <Text wrap="truncate-end">{name}</Text>
</Box>

// after — wrap every fixed element in its own flexShrink={0} Box; only the
// text that should actually truncate (wrap="truncate-end") is left shrinkable
<Box flexDirection="row" gap={1} marginLeft={1}>
  <Box flexShrink={0}>
    <Text>↳</Text>
  </Box>
  <Text wrap="truncate-end">{name}</Text>
</Box>
```
