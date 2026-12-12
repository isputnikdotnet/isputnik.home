# isputnik.home

Private self-hosted family media library. npm workspaces: `apps/server` (Fastify + SQLite)
and `apps/web` (React + Vite PWA).

- `npm run dev` — server on :4000 + Vite dev server
- `npm run typecheck` — both workspaces
- `npm run check:ui` — UI-convention checker (see below); also fails when a guide in
  `docs/users/` isn't listed on the in-app Help page, or vice versa
- `npm run docs:shots` — regenerate the screenshots in `docs/users/images` (needs
  `npm run dev` running and an admin account; pass name fragments to do a subset)
- `npm run test:webkit` — Safari smoke test (`scripts/webkit-smoke.mjs`): opens the
  main pages in Playwright's WebKit as an iPhone and an iPad and fails on an uncaught
  error, `console.error`, a 5xx or a blank page. Needs `npm run dev` running and an
  admin account, like `docs:shots`; pass path fragments to do a subset. First time on
  a machine: `npx playwright install webkit`. Not a real iPhone (no PWA mode, Safari
  HLS or touch) — it catches engine differences, a phone is still needed.
- **On-page console for phones**: open any page with `?debug` to load Eruda
  (`app/debugConsole.ts`; remembered per browser so the home-screen app keeps it,
  `?debug=0` turns it off). It is a lazy chunk outside the precache, so nobody
  downloads it otherwise. The CSP has no `unsafe-eval`: logs, network, elements and
  storage work, typing JavaScript into its console does not — don't loosen the CSP for it.
- `npm test` — both suites. `npm run test:server` (Vitest, in-memory SQLite; tests in
  `apps/server/test/`) and `npm run test:web` (Vitest + jsdom + Testing Library; tests
  in `apps/web/test/`, typechecked with the source). Never run `npx vitest` from the
  repo root — it misses `DB_PATH=:memory:` and the server suite will wipe the dev
  database; use the scripts, or `npx vitest --root apps/server`.
- A test that registers `backupsPlugin` runs `rescueStrandedBackups()`, which **moves**
  every backup out of `<process.cwd()>/data/backups` into the configured `BACKUP_PATH`
  — once that was the developer's own `data/backups`, and a test that cleaned up its
  temp dir afterwards deleted them for good. Since 4.0.x every server test file runs
  with `process.cwd()` and `BACKUP_PATH` pinned to a throwaway sandbox
  (`test/helpers/global-sandbox.ts` + `sandbox.ts`, wired in `apps/server/vitest.config.ts`)
  — keep that wiring. Boot plugins in tests with `test/helpers/boot.ts` (`bootApp()`).
- **Never render two images at once.** Two `sharp` pipelines over the same source
  that cannot be decoded race inside libvips and kill the PROCESS outright — exit
  0xC0000409, no exception, no stderr (it cost one vitest worker per ~15 full-suite
  runs until 3.69.3). Queue renders through `renderInTurn()` in
  `modules/library/shared/thumbnail.ts`; a `Promise.all` of two `.toFile()` calls is
  the shape to avoid. `CRASH_LOG=<file> npm test` arms the probe that finds this
  class of death (`test/helpers/crash-probe.ts`).
- **libvips holds what it reads.** On Windows a file sharp has opened BY PATH cannot
  then be overwritten or deleted (EBUSY) until its cache lets go — which turned a
  thumbnail regeneration into a silent no-op and left sweeps unable to delete.
  `shared/thumbnail.ts` calls `sharp.cache(false)` process-wide for this; keep it, and
  prefer handing sharp a Buffer for anything the app may rewrite.

## Repo-root files — do not delete

- `isputnik-home.xml` is the **Unraid Community Applications template** (the app's
  install manifest), not source. Keep it.
- `ca_profile.xml` is the template's **Community Applications repository profile**
  (required by the CA submission form). Keep it.
- The repo-root `Assets/` folder backs that template's `<Icon>` (a raw GitHub URL
  to `Assets/brand/` on `main`). Keep it even though the web app uses its own copy
  under `apps/web/public/Assets/`.

## Server architecture (core vs modules)

Background: `docs/architecture.md` (Backend structure). The rule:

- **`apps/server/src/core/` is platform infrastructure ONLY** — things every
  feature depends on with no product knowledge: auth/sessions, permissions,
  config, logging/status, db access, setup, shared request helpers. Never put
  audiobook-, ebook-, user-, or other feature-specific logic here.
- **`apps/server/src/modules/` holds product features** — `users`, `uploads`,
  `backups`, `collections`, and `library` (with media types nested under
  `library/audiobook`, `library/ebook`, … over a shared `library/shared` layer).
- **Media types nest under `library/`**, they are not top-level peers of it.
  A new media type goes in `modules/library/<type>/` and must join the
  cross-type systems (categories, tags, collections, bookmarks) by filtering on
  `libraries.type` and passing the correct `entityType`.
- **Containers beside home** (games, video, faces) are reached only through the
  shared gateway in `modules/apps/` (`registry.ts`, `gateway.ts`); a container's own
  module registers it with its hooks (games: guests, its log lines). Never add a
  second proxy or a container-specific copy of the gateway — `docs/apps-platform-plan.md`.
  Faces (`docs/face-engine-plan.md`) is a stateless engine: home's scanner calls it
  directly (`gallery/faces/detector.ts`), browsers reach only its admin window
  (`browserPaths` in the registry), and backups never ask it for anything.
- Each module exposes a Fastify plugin from its `index.ts`; register it in
  `apps/server/src/index.ts` as a sibling of `corePlugin`. Auth decorators
  (`authenticate`/`requireAdmin`) are added on the root app, so they propagate
  to every plugin regardless of registration nesting.

## UI conventions (web app)

Full reference: `docs/UI-CONVENTIONS.md`. The short version:

- **Never hand-roll a modal.** Use `shared/Modal` (`card` for small dialogs/forms,
  `panel` for large surfaces with a header). Never write a `modal-backdrop` div,
  and never use `window.confirm` / `alert` — `npm run check:ui` fails on these.
- **Confirmations** go through `shared/ConfirmDialog`. Title is a question naming
  the object (`Delete "X"?`); body states the consequence and what is not affected;
  `danger` for destructive actions; confirm label is a verb ("Delete library"),
  never "OK"/"Yes" alone.
- **Buttons** render through `shared/Button` with an explicit variant:
  `primary` (Add/Save/Create), `secondary` (Cancel/Close), `danger` (Delete),
  `text`, `icon` (needs `aria-label`/`title`), plus `toolbar` (browse toolbar),
  `tab` (tab rows — `selected` sets role/aria-selected; put `role="tablist"` on the row),
  `tile`, `chip` and `bare` (custom chrome; your `className` carries the look). A raw
  `<button>` outside `shared/` fails `check:ui` (baseline in
  `scripts/raw-buttons-baseline.json`, now empty — keep it that way). In the control
  panel buttons come in **two sizes**: regular 40px for a page's own actions (its head,
  a toolbar), `compact` 32px for actions inside content (card footers, rows, a test in a
  card; a table cell's buttons are compact by themselves) — never a page's own size; one
  `primary` per place, the rest `secondary`; a `CommandRow`'s verb is a compact button on
  the right; a choice of a few options inline is `shared/SegmentedControl`
  (docs/UI-CONVENTIONS.md › Buttons in the control panel). Verbs: **Add** = attach existing,
  **Create** = make new, **Remove** = detach (no data loss), **Delete** = destroy
  (always confirmed).
- **Grouped lists** (`shared/GroupedList`, the iPhone-style rows): an `AddRow` is the
  FIRST row of its list, never the last (`check:ui` fails otherwise). A setting with
  several choices is ONE `CommandRow` saying its value, with **Change** opening a
  `Modal` of the choices — not the choices spread over the page.
- **Access** ("who may open/see/change this") is ONE window everywhere:
  `shared/AccessDialog` around `shared/AccessControl` — a public/private card, one "Add people
  or groups" field with the role and Add, then the table of those who have access, each with a
  tick box and a role menu (every role beside what it allows, then Remove access; ticked rows
  are changed together from the Access heading; on/off lists have Remove), and the roles
  spelled out under it; each place passes only its roles, people and requests.
  Never build another access list.
- **Messages**: inline errors/notices use `shared/MessageBox` with a tone
  (`info|warning|error|success`); no custom error divs. Error titles say what
  failed ("Unable to save").
- Busy states repeat the verb with an ellipsis ("Saving…"); pass `busy` to
  Modal/ConfirmDialog so dismissal is blocked while an action runs.
- **Browse pages** wear `shared/LibraryPageHeader` (title + search only) over
  `shared/LibraryPageToolbar` (slots: `scope` · `tools` · `selection` · `strip`),
  which owns every control including the page's primary action. Tools read
  Filter · Sort · View │ page actions · Select · primary; labels carry state
  (`Recently added`, a filter count) and drop to icons below 1100px. Choosing
  libraries is a filter facet everywhere, including Gallery (`BookFilters.libraries` /
  `GalleryFilters.libraries`), not a picker in `scope`. Selection
  replaces the tools inside that card — never add a second bar under it. The A–Z
  index goes in the toolbar's `alphabet` slot (a menu on desktop, the
  `shared/AlphabetBar` strip on phones or on request) over the server's `letters` facet; bucketing
  lives in `modules/library/shared/alphabet.ts` only.
- New UI pattern needed? Extend the shared component (prop/variant) in
  `apps/web/src/shared/` first — never inline a one-off.
- **UI language (i18n)**: user-facing strings go through react-i18next's `t()`
  (`useTranslation`). Keys live in `apps/web/src/locales/en/common.json` (source
  of truth) and are mirrored in `ru/` — `npm run check:ui` fails when the key
  sets drift. Keys are typed (a bad key fails typecheck). Counts must use
  `t(key, { count })`, never hand-built plurals (Russian has three forms). The
  sweep is complete (2026-08-27; the record is `docs/i18n-plan.md`), so every file
  counts as swept: new user-facing strings must be keys, not literals.
- **Top layout**: above the phone breakpoint the app wears a top bar (Home · Media ·
  Family · Stories · Tags) over a row of section tabs (`app/OrbitTopBar.tsx`, `styles/orbit.css`,
  `docs/top-layout-plan.md`); the sections' `sideNav` components are flattened into those
  tabs, so a new section nav needs no layout code. The digital libraries live behind
  Media (`app/OrbitLibraries.tsx`); don't add them back to the bar. The control panel and
  story editor (`keepSidebar`) stay on the sidebar, phones on their four-tab bar. It
  wears every theme, so colours come from tokens. Classic is a temporary per-browser
  choice on Profile (`app/layoutChoice.ts`).
- **Control panel** (v2, `docs/control-panel-v2-plan.md`): its whole shape is declared in
  `features/control/nav.ts` — the Dashboard (its own nav entry, in no group) and FIVE
  groups: Infrastructure (Services, Tasks, Scheduled jobs, Logs,
  Diagnostics, Activity) · Libraries & Scanning · Applications · Security & Members · System Settings.
  Five is the budget. The Dashboard draws a row of its own tabs — Dashboard · Sign-ins ·
  Sign-in locations (`DASHBOARD_AREA`). Security & Members opens on a directory of two
  SECTIONS (`SECURITY_AREAS`): User Management (Users, Groups, Invite links, App access)
  and Security Policies (Overview, Policies, Trusted networks, Blocked IPs); the sidebar
  lists the two sections and each draws one row of its four tabs, as a workspace does.
  Applications is a directory of WORKSPACES (`APPLICATIONS`): Gallery,
  Videos, Ebooks, Audiobooks, Stories, Family Tree, Games, with Shared tools below the directory. Each workspace has
  only the tabs it needs from Overview · Device Sync · Settings, opening on Overview
  (Videos has Video Streaming and Video Downloads in place of one Settings: owner, 2026-11-22)
  (internal setup keys and /setup URLs stay stable). No Organize tab (owner, 2026-11-19):
  every Overview has one shape — cards across the top (`OverviewLayout`,
  `sections/AppOverviews.tsx`; Gallery's in `GalleryOverview.tsx`), Visibility & access,
  Features with on/off, Organize/Tools — and its organize pages hang under it as `pages`.
  Backups belong to servers and containers (Infrastructure › Services), never applications.
  System-wide pages go in a group; an application's own controls go in its workspace,
  which SHOWS and LINKS to what it uses (libraries, connection, access, storage —
  `features/control/applications.ts`) but owns none of it; Infrastructure's Tasks, Logs
  and Activity take `?application=<app>` (the server sees generic filters only). A new
  media type or container adds an `APPLICATIONS` entry, never a group. Canonical URLs
  in `CONTROL_PATHS` (`router.ts`), linked via `controlHref()`. Every tab is a real
  route — no `useState` tab rows — and pages open with `ControlSectionHead`, which takes
  the title from `nav.ts`. **The way back is one line, first on every page** but the
  Dashboard — `← Back │ Group › Workspace › Tab` (`ControlBackBar`), drawn at the very
  top of the work area, above a workspace's tab row, from the icon's left edge; never a
  page's own back link (`check:ui` fails on `PageBack` in a control page). **A group's pages are listed under it in the sidebar**
  while you are in it; only an application's workspace draws a row across the page, ONE
  short row — never a row of applications over a row of their tabs, no group of one page,
  no second row of views inside a page (a page of one thing may have its own one row:
  a member's page, Diagnostics › Video). Infrastructure opens on Services (a card per
  service); a container's Pairing (`appsSetup`, ?app=) is a page under it.
  Two kinds of sub-page are allowed: a tab's **pages** (`pages` on its `nav.ts` entry —
  Gallery › Overview's Duplicate cleanup, Missing photos and Video streaming) keep their own address and
  search entry, keep the tab selected, and open with a back link; a **page of one thing**
  (a member, a group, a library's Manage page at `libraryManageHref()`) has its own route
  outside the table and drops the tab row. A **shared page** (Book categories, Tags) has
  ONE address (Categories is two lists, books and documents, each at its own address,
  switched by `CategoryKindSwitch`); opened from a workspace it carries `?from=<app>` (`controlHrefFrom`,
  `placeOf`), never a second copy. The v1 six groups (4.15–4.86) and every older address
  stay in `CONTROL_ALIASES` (and the Dashboard's `?view=` in `LEGACY_DASHBOARD_VIEWS`);
  `ControlPanelPage` rewrites them to the canonical path.
  New settings get search terms in `features/control/search-index.ts`; a setting on a
  page of several cards gets an `anchor` (the card's `id`) so search scrolls to it.
  Links between control pages go through `features/control/links.ts` and carry their
  filters in the query; the target page seeds its state from it (`initialParam`).
  Anything that is the signed-in person's own (reader tokens, devices, theme) goes in
  Profile, not the admin-only panel; Profile's tabs follow the same rule
  (`PROFILE_PATHS` / `profileHref()`).

After UI changes run `npm run typecheck` and `npm run check:ui`.
