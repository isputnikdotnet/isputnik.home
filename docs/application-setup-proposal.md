# First-run setup proposal

Status: Agreed 2026-12-04 · rewritten 2026-12-04 (owner: "many users try to set this
up as fast as possible"). Replaces the 2026-12-03 draft, which walked every application
and feature through a guided setup. The local assistant is a separate wishlist:
[local-assistant-wishlist.md](local-assistant-wishlist.md).

People install iSputnik to use it. The first run asks only what cannot be defaulted —
which applications, where their files are, and whether to back up — and then gets out
of the way. Everything else is asked when it starts to matter, by the page that needs it.

## Where we are

After the install page (the first administrator) the guide has ten steps: Applications,
Storage, Recycle Bin, App storage, Backups, Maps, Email, Security alerts, Appearance and
Where to start. Phase 1 of the earlier draft added the first and last of those
(`pages/WelcomePage.tsx`, `pages/WelcomeApplications.tsx`, on `preview/scene-search`).
It is a tour of the control panel, not a first run.

## How others do it

| Product | First run after the admin account | The rest |
| --- | --- | --- |
| [Jellyfin](https://jellyfin.org/docs/general/post-install/setup-wizard) | Language, libraries (type, name, folder — skippable), metadata language, remote access | Dashboard |
| [Audiobookshelf](https://audiobookshelf.org/guides/library_creation) | An empty screen saying "Add your first library": name, type, folder with Browse | Settings |
| [Immich](https://docs.immich.app/install/post-install) | A short onboarding: theme, language, privacy, storage layout, backups | Administration |
| [Home Assistant](https://www.home-assistant.io/getting-started/onboarding/) | Location (one-click detect sets time zone, units, currency), opt-in analytics | Settings, discovered devices |

What they share: three to five screens; a library is one small form with a folder
browser, and can be skipped; detect rather than ask; everything else waits in settings
and is offered when it is needed.

## Decisions

1. **Three screens after the admin account**: what you use and where its files are;
   backups; done. Nothing else is asked on the way in.
2. **Detect, then confirm.** The folder rows offer the folders the container can see;
   storage containers and system data are worked out, never asked.
3. **Asked when it matters.** Each setting the guide used to ask is offered by the page
   that needs it, at the moment it is needed (the table below).
4. **One "Finish setting up" card**, read from real settings, never from stored progress.
5. **Nothing new is stored.** Applications chosen are the Sections switches; what is set
   up is read off the server, as `applicationState()` already does.
6. **Existing installs are left alone.** The guide never reruns. Settings › About keeps
   its link back to it.

Confirmed by the owner (2026-12-04):

- **Applications and folders on one screen** — it is the screen that matters.
- **Backups on by default**, nightly, keeping the last 7.
- **Documents encryption is not part of the first run.** The first run sets up a Documents
  folder; the first time Documents opens it asks "Keep new papers encrypted?" and sets
  encryption up there (passphrase, recovery key, an empty folder for the encrypted
  library). Encryption stays a core part of Documents; it is just not the first thing a
  new install asks.

## The first run

### 1. What do you use, and where are its files?

![Application chooser, the starting point for screen 1](mockups/application-setup/index.png)

The application cards as now (Documents, Gallery, Ebooks, Audiobooks, Videos, Stories,
Family Tree, Games), several allowed, nothing ticked, and **Explore first** beside
**Continue**. Ticking an application that keeps files opens one folder row under it:

- **Suggested folders first.** The server already lists the folders mounted into the
  container (`modules/library/server-folders.ts` reads `/proc/mounts`), and the Unraid
  template maps `/media` by default. The row offers the likely ones as one-click choices —
  a mounted folder, or a subfolder of `/media` whose name fits ("Photos" for Gallery,
  "Books" for Ebooks) — with **Browse** for anything else and **Add later**.
- **The rest happens behind the scenes.** Continue approves the folder's storage
  container if none covers it, creates the library with that application's defaults and
  its name ("Photos", "Books"), and starts its first scan. Layout, access and scan
  options keep their defaults and stay on the library's Manage page.
- **Videos and Games** need their container. A ticked Videos or Games with no connection
  says so in one line, with a link to its Pairing page, and does not block Continue.
- **Stories and Family Tree** keep no folder: ticking is enough.
- Leaving an application out turns its section off; one already in use stays on (as built).

A folder that cannot be read says so on its row — the server's reason, and what to check
(the path mapped in the container, permissions) — without stopping the other rows.

### 2. Backups

One switch, **on**: every night, keeping the last 7, written to a place it names, with
**Change**. When that place is on the same disk as the database it says so, as the
Storage page does now. Turning it off is one click and says what that means.

### 3. Done

What is happening (libraries scanning, with their names), the **Finish setting up** list
(below), and one button to the first application chosen — its own page once a library
exists, else its Overview.

## Asked when it matters

| Was a guide step | Offered when |
| --- | --- |
| Email, Security alerts | Inviting the first member, or turning on password reset or two-factor: "Email isn't set up — members can't reset a password" with Set up |
| Recycle Bin | The first delete, and the library Overviews |
| App storage | The first story recording or photo upload |
| Maps | The first map or places view, and Gallery's Overview |
| Text recognition, Documents encryption | Documents, the first time it opens, and its Overview |
| Appearance | Not asked: Orbit is the default; Profile has the picker |
| Storage containers, System data | Not asked: worked out from the folders picked and the database's location |
| Remote access, TMDB, graphics hardware, phone backup | Their own pages, as Set up buttons where they are unset |

Each prompt is a single line with one action, shown where the setting is needed, and
gone once the setting is made or the prompt is dismissed. None of them blocks what the
person was doing.

## Finish setting up

One card on the Dashboard — not a page, not a wizard:

- **At most five items**, chosen from what is actually unset and useful for the
  applications in use: an application chosen but not set up (no library, or its
  container not connected), backups off, email not set up (once there is more than one
  member), Documents not encrypted. After Explore first no application is listed —
  every one would be. Maps are not an item: they work with nothing kept.
- Each item is one line and one button to the page that sets it.
- Each can be **dismissed**; a dismissal is the one thing remembered (a set of item keys
  in app settings), because it is the admin's answer, not progress.
- The card disappears when nothing is left. An item that is done is simply not
  listed; it returns only if its setting is undone (backups turned off later), and a
  dismissal silences it for good.

Application Overviews keep showing "Needs setup" with a link to the fix, as now.

## Changes to what is built

- **Keep** the chooser and the rule that Documents counts as a section; add the folder
  rows to it.
- **Remove** the Storage, Recycle Bin, App storage, Maps, Email, Security alerts and
  Appearance steps from the guide. Each one's controls already live on a control-panel
  page; the guide was only a second door to them.
- **Where to start** becomes the Done screen.
- The earlier draft's per-application wizards, connection walkthroughs (TMDB, email,
  maps) and video preparation guide are dropped. What survives of them is a **Set up**
  button where a setting is unset, opening the page that already exists.

## Order

1. **The short guide**: chooser with folder rows, Backups, Done; the seven steps removed.
   Built 2026-12-04 (`GET /api/storage/suggested-folders` offers the folders).
2. **Finish setting up** on the Dashboard. Built 2026-12-04
   (`features/control/sections/dashboard/FinishSetup.tsx`; dismissals at
   `/api/setup/reminders`).
3. **Prompts where they matter**, starting with email on invite and Documents encryption
   on first open. Built 2026-12-04: `shared/SetupPrompt` (one line, the setting's page,
   Not now — kept with the card's dismissals under the same key), on Members and
   Invite links for email and on the Documents page for encryption.

Each is released on its own. Tests cover a fresh install with no mounts, one with
`/media` mapped, a folder that cannot be read, an install where everything is already
set up (the guide changes nothing), and each Finish setting up item appearing and
disappearing with the setting.

## How we will know

Time a fresh install on Unraid from the install page to a photo on screen. The target is
under two minutes with one mapped folder. Watch two or three people who have not seen
the app do it, and note every place they stop to think.

## Mockups and code

Only the chooser ([index.png](mockups/application-setup/index.png)) still matches this
plan. The other mockups in [mockups/application-setup](mockups/application-setup/)
(Documents, Stories, Videos, Maps, Movie information) belong to the earlier draft and
are kept for reference only.

Code: [WelcomePage](../apps/web/src/pages/WelcomePage.tsx),
[WelcomeApplications](../apps/web/src/pages/WelcomeApplications.tsx),
[sections](../apps/web/src/app/sections.ts),
[application state](../apps/web/src/features/control/applications.ts),
[server folders](../apps/server/src/modules/library/server-folders.ts),
[library wizard](../apps/web/src/features/control/libraries/LibraryWizard.tsx),
[UI conventions](UI-CONVENTIONS.md).
