# Application setup and feature guidance proposal

Status: Draft for discussion · 2026-12-03 (revised the same day: no setup queue, no saved
drafts, the chooser is the welcome guide's first step, the assistant moved to
[local-assistant-wishlist.md](local-assistant-wishlist.md))

iSputnik should work as well for a household that only keeps Documents as for one that
uses every application. First use asks what the administrator wants to do and leads to a
useful result: a document opens, a photo appears, a book plays. Optional features offer
their own short guide when someone chooses them.

Nothing here adds a configuration system. It adds no new stored state either: every
answer is either an existing setting or something the app can already read off the
server. The five control-panel groups and the existing owners of storage, access,
services and settings stay as they are.

## Decisions

1. **Choosing applications switches sections.** The chooser is a friendlier face for the
   Sections switches (Settings › Appearance, `app/sections.ts`), not a separate list.
2. **Readiness is read, never recorded.** `applicationState()` in
   `features/control/applications.ts` already returns `ready`, `needsSetup` (with the gap:
   `connection` or `libraries`), `off` and `unavailable`. Setup screens extend that
   function rather than store progress.
3. **Resume by looking, not by saved drafts.** Every step that changes something takes
   effect at once. Coming back means reading what exists and opening the first step
   that is not done. No "Save and leave", no drafts in the browser or the database.
4. **The chooser is the welcome guide's first step.** WelcomePage stays the one
   first-run page. Its later steps follow from the choice.
5. **Existing installations are left alone.** No guide reruns because a version adds a
   feature. **Review setup** under Applications opens it on request.

## Choose applications

![Application chooser with Documents selected and an Explore first option](mockups/application-setup/index.png)

The first step of the welcome guide asks **What would you like to use?** with Documents,
Gallery, Ebooks, Audiobooks, Videos, Stories, Family Tree and Games, several allowed, and
an equally visible **Explore first**.

- **Continue** turns on the chosen sections and turns off the rest. On a fresh install no
  member's menu changes, because there are no other members yet.
- **Explore first** leaves every section on, as today.
- Opened again later (Review setup), the chooser starts from the current sections, and
  an application that already has libraries or a connection cannot be switched off from
  here. Turning a used section off stays on the Sections card, where it already explains
  itself.
- Choosing an application installs no container, grants no access, starts no scan and
  turns on no costly feature. It only decides what is shown and what the guide asks next.

Ordinary members never see this. They see what access already allows them, plus their
own guides (linking their own phone, for example). Where something they need is missing,
the page says an administrator can set it up, without showing admin settings.

## The welcome guide after the choice

The guide's steps today are Storage, Recycle Bin, App storage, Backup, Maps, Email,
Alerts and Theme. Storage stays required. A step that only serves applications that were
not chosen stays reachable but says so ("Not needed for Documents. You can set it up
later") instead of asking. Today that is Maps (Gallery, Stories, Family Tree). Check each
step's dependants when this is built instead of guessing now.

The guide ends on the first chosen application's setup, not on the Dashboard. When
several were chosen, the end page lists each one with its status from
`applicationState()` and a Set up or Open button. That list is the "what is left",
recomputed every time it is drawn.

## First use for every application

| Application | Before it is useful | Done when | Offered later |
| --- | --- | --- | --- |
| Documents | Encrypted library or an existing ordinary folder; storage and access; encryption if chosen | One document added and opened | Text recognition (OCR) |
| Gallery | An existing photo folder, or an upload destination | A photo shows | Phone backup, faces, scene search, maps, duplicate cleanup |
| Ebooks | A folder and access; the existing layout choice with its default | A book opens | Metadata, categories, reader linking |
| Audiobooks | A folder and access; the existing layout choice | A book plays | Metadata, device sync |
| Videos | The video service connected; a library; access | A video plays | Keep ready, offline downloads, graphics hardware, movie information |
| Stories | Application access | A story can be created | Recording and upload storage, maps |
| Family Tree | Create a tree or import GEDCOM | The first person opens | Media, sharing |
| Games | The games service connected; access | A game opens | Guest links |

Libraries are created through `LibraryWizard`, opened from the setup page and returning
to it. Folder libraries and app-managed uploads need different storage, so there is no
single storage wizard. A setting that already works shows its value with **Change**.

## Documents (the pilot)

![Documents setup showing an encrypted library folder and a short conditional checklist](mockups/application-setup/documents.png)

Documents is unreleased (on `:preview`, waiting on outside review and an Unraid test).
The pilot is built on that branch and released with it, or after it.

It starts with two choices: **Keep new papers encrypted**, or **Use an existing folder
as it is**. Ordinary files stay readable on disk. An encrypted library is filled through
the app and needs an empty folder. The experimental-encryption notice and the recovery
key stay as they are.

The encrypted path, where each step is read back from the server on return:

1. **Folder.** Storage checked; the administrator may approve a library location. The
   path shown is the server's; a broad disk root is never approved silently. *Done when*
   a document library exists.
2. **Encryption.** Set up if absent, unlock if locked. Explain that the Documents lock
   covers every document library. *Done when* keys exist and are unlocked.
3. **Access.** `AccessDialog`, showing a private library for the current administrator.
4. **First paper.** Upload, open, then offer **Make documents searchable**. *Done when*
   the library holds a document.

OCR setup checks the engine connection and says what is sent to it. HTTPS verification
and the exact-address HTTP trust stay as they are. An OCR failure never stops a stored
document from opening. The end state names what is and is not set up: **Documents
ready · text recognition not set up**.

Until Documents has a recycle bin, setup and the delete confirmation say deletion is
permanent. The global Recycle Bin does not cover it. Backup wording names what the
chosen backups actually hold: the documents database, the keys, the files.

## Stories

![Stories overview with Create your first story and optional recording setup](mockups/application-setup/stories.png)

When writing is possible, the Overview shows **Create your first story** straight away.
Storage is asked for only when someone picks something that needs it, such as recording
audio or attaching files. Storage that is already set up is reused, and the page shows
where files will go.

Turning Stories on, showing it in the menu, letting a member use it and sharing one
story stay four separate things. Choosing Stories in the guide widens none of them. The
Overview keeps its shape. Optional features get Set up or Change on their row, and no
Settings tab is added for this.

## Videos

![Video preparation review showing one sample, unchanged originals and a storage check](mockups/application-setup/videos.png)

Video already has what playback preparation needs: **Keep ready** (titles converted
ahead of time and never evicted), quality rungs, offline downloads with their rules, the
shared cache and GPU conversion. The guide explains these and does not add a new
"optimize" action.

- **Make playback smoother** leads to Keep ready for chosen titles, with the cache size
  and what Keep ready does to it.
- **Prepare downloads** leads to the existing download rules.
- **Try one title first**, then show its real size and whether it played before offering
  more.

Originals are never touched, and the review page says so. Space is checked just before
starting. Sizes are shown when measured and called unknown when not. Anything the
engine cannot do yet (an estimate, cancelling a batch) is an engine change first and is
not promised by the guide. The codec and file name in the mockup are illustrative.

## Connections: Set up, Test, Save

Some settings need an outside account, key, address or download. They get one shared
component in `apps/web/src/shared/` with the steps **what it is for → what you need →
enter it → test → save**. Steps that don't apply are skipped. It is a component, not a
journey engine. It is built for TMDB first, and the shared part is taken out when the
second connection (email) uses it.

Rules for every connection:

- **Test before Save, through the service that will make the call.** The browser never
  calls TMDB, SMTP or an OCR engine itself. Where the service only validates while
  saving, a non-mutating test endpoint is an engine/server change first. A test never
  overwrites a working value.
- Editing the value clears an earlier test result, and Save validates again.
- Saved secrets are masked and replaced, never sent back to the browser. They stay out
  of logs and error text.
- Cancel keeps the working configuration.
- The result says which test ran: "TMDB accepted this credential", "The server accepted
  the message for x@y" (not "delivered"), not a generic "Ready".
- A shared setting has one owner page. Opened from an application it carries
  `?from=<app>` and returns there.

| Connection | Starts with | Test |
| --- | --- | --- |
| Movie information | Add movie posters and descriptions (The Movie Database) | Video service calls TMDB with the draft key |
| Email | Which address sends account recovery and alerts? | Send to a named recipient |
| Text recognition | Search inside scanned papers? | Read one chosen sample |
| Maps | What should maps do? | Per feature, below |
| Road routes | Should story routes follow roads? | One sample route |
| Graphics hardware | Use the server's graphics card for video? | Engine detects and converts a sample |

Settings search (`search-index.ts`) gets the phrases people use: "movie posters",
"IMDb key", "maps without internet", "password reset email", "search scanned papers".
The aliases find the real integration. They don't rename TMDB to IMDb.

### Movie information

![TMDB setup with credential instructions, a masked field, a successful test and Save connection](mockups/application-setup/movie-information.png)

Link to [TMDB API settings](https://www.themoviedb.org/settings/api) and the
[getting-started guide](https://developer.themoviedb.org/docs/getting-started). The user
gets an API key or read access token from their own TMDB account
([authentication](https://developer.themoviedb.org/docs/authentication-application)),
never their TMDB password. Local artwork and .nfo data keep working without it.

| Result | Message | Next |
| --- | --- | --- |
| Rejected | TMDB did not accept this credential. | Check it was copied whole; link to its source |
| Unreachable | The video service could not reach TMDB. | Check the service's connection; the saved key is kept |
| Limited | TMDB is limiting requests for now. | Show the retry time if given |
| No video service | Connect the video service first. | Its Pairing page, then back here |
| Accepted | TMDB accepted this credential. It is not saved yet. | Save |

Saving the key does not refresh libraries. That stays a separate, explained action.

### Maps

![Map setup organised around places, cached maps, road routes and sign-in locations](mockups/application-setup/maps.png)

The Maps page already groups its four features (place names, cached maps, road routes,
sign-in locations) and explains their downloads. The guide opens the relevant row
instead of copying it. Basic online maps need none of the optional setup.

Before a download or storage change, show what it is, its size if known, where it goes
and how it updates. Cached maps keep viewed areas and do not promise full offline
coverage. Road routes name the provider, whether a key is needed and which coordinates
leave the server. Sign-in locations are approximate. Turning a feature off says whether
its data is kept. Turning off and deleting stay separate.

## Building it

- **State:** extend `applicationState()` with per-application "done when" checks (a
  document exists, keys unlocked, a story can be created). Nothing new is stored.
- **Layout:** the setup pages use the welcome guide's rail (`welcome-rail`). Two step
  rails already exist (that one and `LibraryWizard`'s `wizard-steps`). Don't add a third.
  If the setup pages need a shared one, merge those two into it.
- **Components:** `LibraryWizard`, the folder picker, `AccessDialog`, `Modal`,
  `ConfirmDialog`, `GroupedList`, `MessageBox`, the button variants. Each setting keeps one
  API and one validation.
- **Navigation:** the setup page of an application is a page under its Overview (`pages`
  in `nav.ts`) with the one-line back bar. Its address is in `CONTROL_PATHS`.
- **i18n and access:** English and Russian keys, keyboard operation, focus restored,
  status never shown by colour alone, the reason a step is locked always shown (as the
  welcome guide's locked steps do now).
- **Backups** stay with their server or container. An Overview may say what is covered
  and link there.

## Order

1. **Chooser and the guide's conditional steps.** Sections switched, guide steps marked
   "not needed", the end page listing chosen applications with their status. Existing
   installs untouched.
2. **Documents pilot.** Both paths, resume by reading state, OCR offered at the end.
   Verify that a Documents-only install never asks about maps, video or phones.
3. **Library applications and Stories.** Skip what is ready, open `LibraryWizard` and
   come back. Test on a fresh install and on one with storage already set up.
4. **Connections.** TMDB with a test endpoint in the engine, then email, then OCR, then
   the rest.
5. **Feature guides.** Phone backup and Keep ready, each with a real sample (one upload,
   one title).

## Checking it works

Watch a few people who don't know the app set up Documents alone, start a story, stop
halfway and come back, and prepare one video. Note where they stop, look for help or
misread the result. Fewer screens is not the measure.

It is done when people can finish their chosen task without unrelated setup, see why a
step is blocked, come back without duplicate libraries, and say who can open their
content and what happens to the originals. Tests cover permissions, conditional steps,
resuming from each state, connection failures (rejected vs unreachable), a test result
going stale after an edit, secrets never sent back, cancelled replacements and existing
installs.

## Mockups and code

[The mockup index](mockups/application-setup/index.html) and the six PNGs above are
static concept screens with an Orbit-like palette. The real pages use theme tokens and
shared components. [render.mjs](mockups/application-setup/render.mjs) renders them with a
local Chrome or Edge.

Code: [WelcomePage](../apps/web/src/pages/WelcomePage.tsx),
[sections](../apps/web/src/app/sections.ts),
[application state](../apps/web/src/features/control/applications.ts),
[navigation](../apps/web/src/features/control/nav.ts),
[Overviews](../apps/web/src/features/control/sections/AppOverviews.tsx),
[library wizard](../apps/web/src/features/control/libraries/LibraryWizard.tsx),
[UI conventions](UI-CONVENTIONS.md).
