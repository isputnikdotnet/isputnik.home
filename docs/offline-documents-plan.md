# Documents on the phone, offline — plan

*2026-12-13. Status: O1 and O2 released in 4.111.0; O3 built (not released); the real-phone check left. Decisions below.*

## Decisions (owner, 2026-12-13)

| Question | Decision |
|---|---|
| A copy on the phone, a way round "home only"? | **Yes** ("Build them", taking the plan's answers): taken at home by someone who may download it, it expires, Activity records it. |
| On by default? | **On**, for Standard and encrypted libraries alike. |
| Encrypted libraries in the first release? | **Yes.** Travel papers may be in either kind of library, so O1 and O2 ship together: a copy from an encrypted library is kept only behind the phone PIN, from the first release. |

Travelling next week: the passport scan, the visa, the insurance policy, the
boarding passes and the hotel booking should be in the app on the phone, opening
with no signal, at a border desk or on a plane. Ebooks, audiobooks and films can
already be kept on a device; documents cannot.

It matters more for documents than for books, because a document library **only
answers on the home network** (`libraries.network_rule = 'home'`, documents plan
R2). Abroad, the app shows no documents at all. A copy kept on the phone while at
home is the only way to have them on the trip.

## What it is, and what it is not

- **A copy the person takes, on their own phone, while at home.** Saving needs the
  same access as opening the document, and it can only be done where the library
  answers: on the home network, with Documents unlocked.
- **It is the one deliberate way round the home-only rule.** A document library
  still never answers from outside; what is on the phone was taken at home by
  someone allowed to open it. This is the owner's call (question 1).
- **Read only.** The phone shows the copy and can hand it to another app (print,
  show in Files). Editing, tags, notes and the text reader stay at home.
- **Not a sync.** A copy is the document as it was when saved. If it changes at
  home, the Downloads page says *Changed since saved* with **Update** next time
  the phone is home.

## What is already there

- `apps/web/src/offline/downloads.ts`: one IndexedDB database per signed-in
  person (`isputnik-offline:<userId>`), with stores for audiobooks, ebooks and
  films. A shared family phone never shows one account's copies to another.
- The app opens signed in with no network, using the last known account
  (`cacheCurrentUser`).
- **Downloads** (`features/library/DownloadsPage.tsx`) lists what is kept, how much
  space it takes, and asks the browser to keep it (`navigator.storage.persist`).
- **Signing out does not remove kept copies.** They stay in that person's
  database for the next time they sign in. For books that is right; for a
  passport it is not (D3 below).
- Documents (`features/documents/DocumentView.tsx`): images are shown, PDFs open in
  a frame on a computer. On a phone the page shows the first page as a picture
  and hands the file to the phone ("Open PDF"), because phone browsers have no
  PDF viewer of their own.

## Phase O1 — Keep on this phone

**On a document.** **Keep on this phone** in the document's actions, with one
question: **until when?**
- *Until I remove it*, or
- *Until a date* (the default when the document has a *Valid until* date
  earlier than a year from now: that date; otherwise two weeks from today).

**On several at once.** The same action on a selection, and on a category or tag
("Travel"): it keeps what is in it now. It does not follow new documents (that
is O3).

**What is saved.**
- The file itself: the PDF or the picture, as it is opened at home. An encrypted
  library's file is decrypted by the server, as for opening it now.
- Each page as a picture, for showing on the phone. Home has no PDF renderer of
  its own: the first page's picture (the cover) comes from the text reader in
  isputnik.faces, which renders pages to read them. O1 asks it for every page's
  picture, up to a cap (say 30 pages), when the copy is made. Without the
  container, the copy keeps only the file, and the phone can only hand it to
  another app (**Open in…**).
- Title, category, *Valid until*, library name and the page count. Never the text
  read from it, tags, notes or history.

**Where it shows.**
- **Downloads** gains a *Documents* group: each document with its size, *Kept
  until …*, and **Remove**. **Remove all documents** at the top of the group.
- **Documents**, opened with no network or from outside, no longer says only "not
  available here". It lists *On this phone*, and opens them in a plain viewer:
  the pages as pictures, swipe or scroll, pinch to zoom, and **Open in…**.
  **Open in…** uses the Web Share API with the file, so the phone offers Files,
  Books, Print or Mail.
- A kept document's page at home says *Kept on this phone until …* with
  **Remove from this phone**.

**When copies go away.**
- On the *until* date, at the next app start or once a day while the app is open.
  The copy is deleted from IndexedDB, not hidden.
- On **Sign out**: all kept documents of that account are deleted from the phone
  (books and films stay as now). Sign-in screens also offer *Sign out and remove
  everything kept on this phone*.
- When the document is deleted, moved to a library the person can no longer open,
  or their access is removed: at the next contact with home, the phone asks
  which of its kept documents it may still keep (ids only) and drops the others.

**Admin.**
- A switch on Applications › Documents › Overview: **Let people keep documents on
  their phones** (question 2 is whether it starts on or off).
- Every save is an activity line (`library.document.kept_offline`, with the
  device), so Activity shows who took which document onto a phone. Removals on
  the phone cannot be reported reliably and are not.

**Sensitive notice.** Saving a document that looks sensitive says so in the
same question ("This looks like an identity document. The copy on the phone is
protected only by the phone's lock."), with **Keep on this phone** still there.
Warn only, as everywhere else.

Done when: a passport PDF and a boarding-pass picture saved at home open on an
iPhone in flight mode, from the home-screen app, a week later; and they are gone
the day after their *until* date.

## Built 2026-12-13 (not released)

O1 and O2 together, in home and isputnik.faces. Where it differs from the plan:

- Named **Keep offline** (in a document's ⋯ menu) and **On this device**
  (`/documents/on-this-device`), since a laptop keeps copies as well as a phone.
- One document at a time. Keeping a selection, or a category or tag (O3), is not
  built.
- No *Ask for my PIN for all kept documents* box: only an encrypted library's
  copies are sealed.
- Sign-out removes kept documents every time; there is no separate choice on the
  sign-in screen. Books and films still stay.
- The Activity line says who, home network or outside, and until when; not the
  device.
- Turning the feature off makes no new copies and asks for none back.
- Page pictures come from a new engine route, `POST /faces/api/document/pictures`
  (isputnik.faces, unreleased: it needs a release, 0.4.0, before pictures work in
  production). An older engine answers 404 and copies keep the file only.
- Code: `document/offline.ts` and `offline-setting.ts` (server);
  `offline/document-store.ts`, `document-pin.ts`, `documents.ts` and
  `features/documents/KeptDocuments.tsx`, `KeptDocumentsPage.tsx` (web, the page
  precached with the shell). PBKDF2-SHA-256 310 000 rounds, AES-GCM.
- **Not yet done:** the half-day check on real phones (below). Tested in Node and
  a desktop browser only.

## O3 built 2026-12-13 (not released)

- **Keep offline** in the Documents toolbar when the list is filtered to exactly
  one category or one tag; also in the selection bar, for the documents ticked
  (each kept on its own, no following).
- A kept category or tag is a row on the device (`documentFollows`, offline DB
  version 7) with its name readable, so the list shows it while sealed copies are
  locked. Its copies carry `follow`; a document already kept on its own is left
  alone, with its own date.
- Brought up to date when the app wakes at home (with the copies check, at most
  every 5 minutes, or when the network comes back) through
  `POST /api/library/documents/offline/group`: ids, dates and "encrypted" only,
  at most 100 (`more` then stops anything being let go). It answers 409 from
  outside, so a device away never mistakes "nothing here" for "nothing left".
  A category deleted at home (404) lets go of its copies.
- Documents from encrypted libraries wait for the PIN (counted on the row);
  **Unlock** on On this device saves them. In the background they are saved only
  while the PIN is remembered.
- Home's Documents card says *3 on this device, until 20 December*, and stays
  away from home, opening On this device.

## Phase O2 — copies from encrypted libraries, behind a PIN

In O1 the copy on the phone is a plain file in the browser's storage. It is
protected by the phone's own lock and nothing else: anyone holding the unlocked
phone, or a backup of the browser's data, can read it. For a Standard library
that is the same exposure as downloading the file, which is already possible.
For an **encrypted** library it would quietly undo the encryption on the one
device most likely to be lost.

O2:
- A copy from an encrypted library is encrypted on the phone with AES-GCM (Web
  Crypto), under a key made from a **phone PIN** (PBKDF2, a few hundred thousand
  rounds, salt per account). The key is never stored; the PIN is asked each time
  the app is opened, then kept in memory for 15 minutes.
- Five wrong PINs delete the encrypted copies.
- The PIN is the person's own, per phone, set the first time they keep such a
  document. Forgetting it means removing the copies and saving again at home.
- Copies from Standard libraries can use the same PIN if the person ticks
  *Ask for my PIN for all kept documents*.

O2 ships with O1 (owner, 2026-12-13): **Keep on this phone** is offered for an
encrypted library's documents from the start, and the first such save asks the
person to choose their PIN. A Standard library's document needs no PIN unless
they tick the box above.

## Phase O3 — a trip

A small convenience over O1, if O1 gets used:
- **Keep this category (or tag) on this phone until …** follows the category:
  documents added to it at home are saved the next time the phone is home, and
  removed ones go.
- Home's Documents card shows *3 kept on this phone, until 20 December*.

## First, a check on real phones (half a day)

Before O1, on an iPhone (home-screen app and Safari) and an Android phone:
1. A 3 MB PDF and ten page pictures stored in IndexedDB, read back in flight
   mode a day later.
2. **Open in…** with `navigator.share({ files })` for the PDF, from a blob, in
   the home-screen app.
3. How much the browser lets us keep, and whether `persist()` is granted.

Known in advance: on iPhone, Safari clears a site's storage after about seven
days without a visit, but a home-screen app is exempt. The Downloads page
should say to add the app to the home screen when it is opened in Safari on an
iPhone.

## What it touches

- Web: `offline/downloads.ts` (a `documentDownloads` and `documentPages` store,
  database version 6), a `useDocumentDownload` hook, `DownloadsPage.tsx`, a phone
  viewer for kept documents, `DocumentView.tsx` and `DocumentsPage.tsx` (the *On
  this phone* list when outside or offline), the Documents Overview switch,
  en/ru keys, `docs/users/documents.md`.
- Server: a route that returns a document's pages as pictures, asked of the
  faces container's reader (the file decrypted in memory for an encrypted
  library, never written out in the clear); the container may need a "pictures
  only, no text" mode, the kept-offline activity line, a route that answers *which of these
  ids may I still keep*, and the admin setting.
- Not touched: the home-only rule itself. From outside a document library still
  answers nothing.

## Questions for the owner

1. **Is a copy on the phone an allowed way round "home only"?** The plan says
   yes: the copy is taken at home by someone who may open the document, it expires,
   and Activity records it. The alternative is to let a library be opened from
   outside (the documents plan's R4, step-up access), which is a much bigger
   piece of work and exposes the server, not just one phone.
2. **On or off by default?** Proposed: **on** for Standard libraries, since
   downloading the file is already possible.
3. ~~Encrypted libraries before O2?~~ Decided: O1 and O2 ship together (above).
