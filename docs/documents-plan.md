# Documents library and OCR — plan

Status, 2026-11-30: D0–D3 and categories and tags are built and on the preview
branch. Encryption (section 2.3) is planned: its trials (E0), its keys and lock (E1), the encrypted library (E2), the encrypted database (E3) and recovery (E4) are built. The format has not been reviewed by anyone outside the project, and
Documents is not released until it has been.

2026-12-02: the details panel (correspondent, note, history, read again) is built;
a lifecycle plan (expiry, archive, recycle bin, retention: L1–L3) is written at the
end of this file; L1, L2 and L3 are built (2026-12-02/03).

A Paperless-like library for the family's papers: passports, tax returns, contracts,
receipts, letters. Files are PDFs and scanned images; the app reads the text out of
them (OCR) so a paper can be found by what it says.

These are the most sensitive files the app will ever hold, so this plan is written
security-first: the rules in section 2 are decided before any feature, and every phase
is checked against them.

## 1. Decisions taken (owner, 2026-11-28)

| Question | Decision |
| --- | --- |
| Where it lives | A media type inside home, `modules/library/document/`. Not a container (a container behind home's gateway does not keep anything off the internet). |
| OCR | A second model in the existing faces engine, next to scene search. English and Russian from the first version. |
| Outside the home network | A document library answers **only on the home network by default**. An admin can open one library to the outside; it then always needs a second factor. |
| Ownership | Both kinds, per library: a personal library (one member, admins locked out, as Gallery personal libraries work today) or a shared one with grants. |
| Intake | Folder scan, upload in the app, and a scanner drop folder. Email intake was planned and then dropped (2026-11-28: "don't need it"). |
| Backups | The extracted text of **personal** libraries is left out of backups; it is rebuilt by re-reading the files after a restore. Shared libraries' text is backed up. |
| Outside switch | A property of the library only. Who may open it stays with the library's grants. |
| Drop folder | One for the household, feeding a "To file" tray; whoever files the paper picks the library. |
| OCR models | Start with the small models (30–60 MB); go larger only if the benchmark shows misreads. Models hosted on GitHub releases, the scene model moved there too. |
| Encryption (2026-11-30) | A core requirement, not an extra. Three kinds of library: Standard (a folder scanned in place), Encrypted (app-managed, the default for a new library), Vault (future). Section 2.3. |
| Unlocking (2026-11-30) | The admin chooses in the app: a passphrase after each restart (default), or remembered on this server. No container setting. |
| Release (2026-11-30) | Documents is not released before phases E1–E4. |
| Order | D0 now, on `preview/scene-search`. Outside access is built **last**, after everything works on the home network; VPN is the way in until then. |

## 2. Security rules

### 2.1 What we are defending against

1. Someone on the internet with no account (scanners, guessed links).
2. A stolen session: a lost phone, a browser left signed in, a TV in the living room.
3. A member who can see more than was meant, through a cross-type feature (tags,
   search, shares) rather than through the library itself.
4. A hostile file: a crafted PDF or image that attacks whatever parses it.
5. Leaks through copies: thumbnails, extracted text, backups, logs, diagnostics.
6. A misconfigured reverse proxy that makes outside requests look local.
7. A copy of the data in the wrong hands: a drive taken from the server, a copied
   appdata or library folder, a stolen backup. Encrypted libraries answer this
   (section 2.3); for a Standard library the answer is disk encryption on the server.

Not defended by the app: someone with a shell on the server while documents are
unlocked. A running, unlocked server is trusted, and so is whoever administers the
host.

### 2.2 The rules

**R1. Closed by default, by type.** Every path that is not an ordinary signed-in web
session works from an allowlist of library types, and `document` is on none of them:
share links, drop links, OPDS, send-to-ereader, reader and sync tokens, `/dav`, the TV
app and device sessions, people-sharing, the home feed, collections. Two things in
today's code break this rule and are fixed first (phase D0):

- `mediaKind()` (`shared/library-types.ts`) turns any unknown type into "audiobook",
  so a share link on a document library would be created as an audiobook share. It
  must refuse unknown types.
- `streamDocumentFile` (`shared/document-stream.ts`) has no library-type filter; an
  OPDS token can fetch any file row its user can access. It gets a type filter.

Documents also keep their files in their own tables (`document_items`,
`document_pages`), never in the existing `document_files` table (that one belongs to
ebooks and audiobooks, despite the name), so those routes cannot reach them even by
mistake.

**R2. A network rule on the library, enforced in one place.** New column
`libraries.network_rule` (`home` | `anywhere`; migration). Document libraries are
created `home`; other types stay `anywhere` and can opt in to `home` later.
The rule is enforced inside the access resolver (`resolveObjectRole` /
`accessibleLibraryIds`), not route by route: a request from outside simply has no role
on a `home` library, so it is absent from lists, search, tags, bookmarks, quotes and
covers, and its ids answer 404. The request's network class reaches the resolver
through a per-request context; background jobs have no request and are unaffected.
The classification reuses what the apps gateway already has (`networkClass` in
`modules/apps/access.ts`, moved to core).

**R3. Fails closed.** A request that carries a forwarded header while no trusted proxy
is configured is treated as outside — the behaviour `isTrustedRequest` already has.
A document library never widens on doubt.

**R4. Outside access is step-up access.** When a library is opened to the outside:

- the session must have passed a second factor itself (new `sessions.mfa_at`); the
  trusted-network MFA skip does not count;
- opening a document outside needs that factor to be recent (15 minutes, then the
  code is asked again) — the app has no recent-auth window today, this adds one;
- device sessions (TV) never see documents, inside or outside;
- downloading outside is a separate switch, off by default: view only.

**R5. Hostile files are parsed away from the data.** Home never parses a PDF. Page
rendering, text-layer extraction and OCR all happen in the engine container, which has
no library mount, no database, no outbound network and keeps nothing. Home sends bytes
and gets text and page images back. Uploads to a document library are checked by
content (magic bytes), not just extension, against a short list: PDF, JPEG, PNG, TIFF,
HEIC. No office formats in version one.

**R6. Copies are as protected as the original.**

- Page thumbnails live in the thumbnail store and are served only through the
  per-library check (covered by R2).
- Extracted text lives in the database. It is therefore in backups. Backups are
  admin-only downloads today; D0 adds "backup download from the home network only".
  For an Encrypted library the text, the index and the thumbnails are encrypted
  like the original, and a backup holds ciphertext only (section 2.3).
- File names, titles and text of documents never go to the log, the diagnostics
  report (even with "include names" on), security alerts or the engine's admin log.
- Document responses are sent `no-store`, `nosniff`, with a sandboxing CSP, so nothing
  lingers in a browser cache and a PDF's script cannot touch the app.

**R7. Every open is recorded.** Today only downloads are logged. For documents every
view and download writes an activity entry (who, which document, when, from inside or
outside). A personal library's owner sees their own log; admins see shared libraries'.

**R8. A test owns the rule.** One server test builds a document library and walks the
whole matrix — every token route, share route, OPDS, `/dav`, device session, outside
request, proxy-blind request — asserting 404. A new non-session route that forgets
documents fails this test.

### 2.3 Encryption

Rewritten 2026-11-30 from the owner's security proposal. Encryption is a core
requirement of Documents, not an extra: Documents is not released until phases
E1–E4 below are built.

#### What it protects against, and what it does not

- **Protects:** a drive taken out of the server, a copied appdata or library folder,
  a leaked or stolen backup. Each shows ciphertext only.
- **Does not protect:** a running, unlocked server. Whoever has a shell on the host
  while documents are unlocked can read them; the host administrator is trusted.
  The app says this where the library is created, in the same words.
- **Still visible in ciphertext:** how many documents there are, roughly how large
  each is, and when each was written. Not their names: files on disk are named by
  opaque id.

#### Three kinds of library

| Kind | What protects it | What works | For |
| --- | --- | --- | --- |
| **Standard** | Rules R1–R8. The files stay where they are, readable over the share. Disk encryption on the server is recommended. | Everything. | A folder scanned in place: an existing Paperless folder, a scanner archive. |
| **Encrypted** | R1–R8, and every file and everything derived from it is encrypted by the app. | Everything, while documents are unlocked. Nothing while locked. | The default for a new library. The app stores the files itself. |
| **Vault** (future) | Encrypted in the browser with a key the server never has. | No server OCR, no server search, previews made on the device. | A personal library that even the host must not read. Not planned for the first release; see the end of this section. |

The kind is chosen when the library is made and is shown on its card and its Manage
page. A Standard library becomes Encrypted by moving its documents into a new
Encrypted library (copied, verified, then the originals are left for the owner to
delete); it is never converted in place.

#### Keys

Envelope encryption, three levels, all from Node's own `crypto` (no cryptography of
our own beyond putting the pieces together):

1. **The documents key**: 256 random bits, made once. It is never stored as it is.
   It is stored wrapped, once per way of unlocking:
   - by a **passphrase** an administrator chooses (Argon2id, from Node's own
     `crypto`; E0 confirmed it);
   - by a **recovery key**: random, shown once when encryption is set up, to be
     printed and kept away from the server and from its backups;
   - optionally by a **key kept on this server** (see Unlocking).
2. **A library key** per encrypted library, wrapped by the documents key.
3. **A file key** per file, random, wrapped by its library key and kept in the
   file's own header.

Changing the passphrase rewraps one key. Rotating a library key rewraps file
headers; no document is encrypted again. A copy of the wrapped keys is written
into each encrypted library's folder, so the folder and the passphrase (or the
recovery key) are enough to recover it without the database.

In the first release one documents key unlocks every encrypted library. The
hierarchy is kept so that a library can later be unlocked on its own (a member's
personal papers without everyone else's): that only means wrapping that library's
key a second way, by something its owner holds. Nothing in E1–E4 may assume that
all libraries are unlocked together; code asks "is this library unlocked".

#### Files

AES-256-GCM in 64 KiB chunks, following the published STREAM construction (the one
age and Tink use) rather than one of our own. The rules, each with a test:

- **A new key for every write.** A file key encrypts one file once. Replacing a
  document, or writing it again for any reason, makes a new random key; a key and
  a chunk number are never used together twice.
- **The header is authenticated.** Format version, chunk size and the file's id are
  bound into every chunk, so a header cannot be swapped or altered.
- **A chunk is bound to its place.** The nonce is the chunk's number and a
  last-chunk flag: chunks cannot be reordered, dropped, repeated or moved between
  files, and a file cut short fails instead of opening as a shorter document.
- **Each file describes itself.** The header also carries a small encrypted block:
  the original file name, the title, the date on the paper and the format. That is
  what lets the recovery tool give documents back under their own names from the
  folder alone, without the database.
- **Review.** The format is written down with test vectors before E2 builds on it,
  and is to be read by someone outside the project before Documents is released.
  The pack for that reader is [documents-encryption-review.md](documents-encryption-review.md)
  (2026-12-02): scope, claims and their tests, open questions, known gaps.
  Until that has happened the release notes say it has not. Chunks make two things possible: a file larger than memory, and
answering a browser's range request for the middle of a PDF by decrypting only the
chunks it covers. The format is written down in `docs/` and is what the recovery
tool reads.

Encrypted to the same standard: the original, the first-page picture and any other
thumbnail, and a HEIC photo's JPEG copy. Nothing of an encrypted library is ever
written unencrypted to disk: files are decrypted into a stream or into memory, sent
to the engine over the Docker network, and dropped. E2 audits every temporary file
(upload spooling, the HEIC conversion) against this.

Reading sends a decrypted document to the engine. What holds there today: every
request carries the pairing secret, the engine keeps and logs nothing a document
says, and browsers reach only its admin window through home's gateway. Transport
(built 2026-12-02): HTTPS with certificate verification, or explicit home-network
administrator permission for the exact HTTP engine address. HTTP is refused by
default for every document library; same-host location is never inferred from an
IP address. Every request rechecks permission and refuses redirects. The guide
recommends running the engine with no
published port and with a memory limit (both are Docker settings on the engine's
own container, so they are advice, not something home can enforce); E0 checks what
the engine's Unraid template publishes today.

The scanner's drop folder is the one exception by its nature: a scanner writes
plain files there over the share, and they stay plain until someone files them.
The To file page says so, and the tray stays short-lived.

#### The database

Encrypting text column by column would not do: full-text search cannot look inside
ciphertext, and an index left in the clear gives the words away. So everything the
app knows about what is in an encrypted library lives in **its own encrypted
database file**, opened only while documents are unlocked:

- titles and original file names, the date on the paper, page counts;
- the text of every page and the full-text index;
- which category and which tags a document has;
- the wrapped file keys' bookkeeping.

The main database keeps one opaque row per document (its id and its library), so
access rules, the activity log and the scan bookkeeping work as they do now and
hold nothing that describes a document. This departs from the proposal, which
asked for no second database: there is no separate Documents database today, only
home's one file, and encrypting that whole file would mean the app could not start
or sign anyone in before it had the key.

E0 settled how (see "E0 — done"): the first of these two, on a connection of its
own. As it was put before the trial: an SQLite build with
page-level encryption (SQLCipher-compatible) if one works with our stack on Windows
and in the image; otherwise the file is kept encrypted as a whole with the file
format above and loaded into memory on unlock, which a household's papers allow.
Standard libraries' rows move to the same shape (a plain documents database) so
there is one code path.

#### Unlocking

After the server or container starts, encrypted libraries are **locked**: they are
listed as locked, nothing in them can be listed, searched, opened or added to, and
the reading job skips them without marking anything failed.

The administrator chooses, in the app (Applications › Documents › Settings), one of:

- **Passphrase after each restart** (the default). An administrator, on the home
  network and with a fresh second factor, types the passphrase; the documents key
  lives in memory until the next restart or until someone presses Lock now.
- **Remember on this server.** The documents key is also wrapped by a key kept in
  system data, so documents unlock by themselves. The setting says what this gives
  up: a copy of the whole server then holds the key with the data, and only a
  single drive or a backup is still protected. That key is never put in a backup.

**Lock now** does all of this, and E1 tests each: ends every document stream in
progress, stops the reading job at the page it is on, closes the encrypted
database, and drops the keys and anything decrypted that was held in memory. It
cannot take back what has already reached a device: a downloaded file, a page open
in a browser tab. The button says so.

No container setting, variable or mount is involved either way.

#### Backups

- A backup carries the encrypted documents database and the wrapped keys, never the
  documents key, never the remembered-unlock key. A stolen backup is ciphertext.
  This also closes the gap where pre-upgrade and pre-restore copies held personal
  text.
- The rule that leaves personal libraries' text out of backups stays for Standard
  libraries, where it is still the only protection.
- Home does not back up any library's files, of any type. An encrypted library's
  folder can be copied by whatever backs up the server, and what it copies is
  ciphertext plus the wrapped keys.
- The proposal's backup engine (Restic or Kopia, incremental, S3, immutable copies,
  scheduled test restores, per-document restore) is a project of its own for all of
  home, not a part of Documents. It gets its own plan after E4.

#### Recovery without the app

A standalone tool, one file with no dependency on home, that takes an encrypted
library's folder and the passphrase or the recovery key and writes the documents
out as ordinary files with their original names. It is documented, shipped in the
repository, and run against a real library as part of E4 before anything is
released. The user guide tells people to print the recovery key and to try the tool
once.

#### The vault, later

Kept as a future kind, after an outside security review. Two things to weigh then:
reading text in the browser means Tesseract, which in our benchmark misread a phone
photo forty times more often than the engine and wrote Russian in Latin look-alike
letters; and a vault in a web page trusts the server to send honest JavaScript, so
its promise is weaker than it sounds unless there is a separately distributed
client.

**A vault is a third kind of library, not a second implementation of the same
encryption** (decided 2026-12-01, after an outside review proposed putting the
present code behind an interchangeable "encryption provider" so that a vault
could be swapped in). The two do different work in different places. In an
Encrypted library the server seals and opens files, reads their text, indexes
it and makes the page pictures. In a vault the server does none of that: it
stores what the browser sends and gives it back, and sealing, opening, reading
and searching all happen on the device. An interface with "seal" and "open" on
it would have nothing to do on the server for a vault, so no such layer is
built, and the present code is not rearranged to make room for one.

What a vault will need instead:

- its own value of the library's kind, beside Standard and Encrypted, which is
  where the code already branches (`isEncryptedLibrary()`);
- its own way in and out: the server takes and returns sealed bytes it cannot
  open, with no reading job, no server search and no cover made for it;
- its own key handling in the browser. The server may hold wrapped keys but
  never anything that unwraps them.

It can reuse the `.isdoc` file format and the recovery tool, since both are
described without reference to where the sealing is done.

#### From the proposal, not in the first release

Document versions; permissions on a single document; the backup engine; the vault.
One point needs a decision before E1 (section 8): the proposal says application
administrators should not get access to documents automatically.

## 3. What the survey found (code as of `preview/scene-search`)

- Adding a type: `LIBRARY_TYPES` / `MEDIA_MODULES` (`shared/library-types.ts`), a
  registry entry (`shared/media-types.ts`), a plugin in `modules/library/index.ts`,
  the job type in scan-lock / job-recovery / tasks-view, `core/sections.ts`, and on
  the web `app/sections.ts`, routes, a Media card, an `APPLICATIONS` workspace
  (`features/control/nav.ts`, `applications.ts`), search terms and both locales.
- `item_model_scans (item_id, pass, model, status, attempts)` is generic; its schema
  comment already names `ocr` as the next pass. The scene scanner is the template:
  one job per library, skipped (nothing marked failed) when the engine is away.
- No full-text index exists anywhere; search is `LIKE`. Documents bring the first
  FTS5 table.
- The server has no PDF library; ebook PDFs get no cover and open in a native iframe.
- Uploads check extension and size only.
- The engine compares its gateway secret with `!==`; D0 makes it constant-time.
- Personal libraries already lock admins out (`system-library-access.ts`), and that
  mechanism is what personal document libraries reuse.

## 4. Shape

**Storage.** A document is a `library_items` row of type `document` plus
`document_items` (file path, size, hash, page count, document date, source: scan /
upload / drop) and `document_pages` (page number, text, where the text came
from: text layer or OCR). Search is an FTS5 table over page text and title, always
joined to the network-aware `accessibleLibraryIds`. Russian has no stemmer in FTS5;
start with `unicode61` and prefix matching, measure, fall back to the trigram tokenizer
if recall is poor.

**Engine.** Three new endpoints beside `embed/*`: describe a PDF (page count, text
layer per page), render a page to an image, read an image (OCR). Stateless, same
gateway secret. A PDF with a real text layer is never OCR'd. Model and PDF renderer
are chosen by benchmark, as SigLIP was: candidates are PaddleOCR's PP-OCR models via
ONNX and Tesseract (both Apache-2.0, both claim Latin + Cyrillic — to be verified on
real scans, including typewritten Soviet-era pages) and PDFium for rendering (MuPDF is
AGPL and excluded). The container should be described publicly as more than faces by
then.

**Home pass.** Job `SCAN_DOCUMENT_TEXT`, pass `ocr` in `item_model_scans`, one page per
call, originals (not thumbnails) rendered at a fixed DPI, same absence handling and
3-hour unattended limit as scenes. Scheduled after the scene job.

**Web.** Media card "Documents"; a browse page on the shared header and toolbar
(filter: libraries, tags, year, source); a viewer with the page on the left and
details on the right; search results show the matching line. Control panel gets a
Documents workspace under Applications (Overview · Organize · Settings); the network
rule and outside switches sit on the library's Manage page and under Security &
Members, not in the workspace.

## 5. Phases

| Phase | What | Depends on |
| --- | --- | --- |
| **D0 Groundwork** | R1 fixes (`mediaKind`, stream type filter), `network_rule` in the resolver with request context, `sessions.mfa_at`, constant-time secret in the engine, home-only backup download, the R8 test skeleton. Useful on its own: any library can become home-only. | — |
| **D1 Library** | Type `document`, folder scan, browse page, viewer, activity entries (R7), home-only. No text yet; page thumbnails need the engine's render endpoint, so until D2 cards show a file icon. | D0 |
| **D2 Text** | Engine benchmark and endpoints, OCR pass, FTS5 search, Recognition-style status page. | D1, scene search released |
| **D3 Intake** | Upload with content check, phone camera capture, scanner drop folder (path set in the app, not the container), a "To file" tray where new arrivals wait for a title and library. | D1 |
| ~~D4 Email~~ | Dropped by the owner, 2026-11-28. Nothing was built. The number is left unused so D5 and D6 keep theirs. | — |
| **E0–E4 Encryption** | See "Encryption phases" below. Before D5, D6 and any release. | D0–D3 |
| **D5 Filing** | Built 2026-12-03: date, correspondent and category filled in from the text, suggestions; see "D5 Filing" below. Correspondent match words not built. | D2 |
| **L1–L3 Lifecycle** | Expiry and archive (L1), recycle bin and deletion protection (L2), retention rules (L3). See "Document lifecycle" at the end. | D1–D3, E3 |
| **D6 Outside** | **Postponed (owner, 2026-12-03): Documents is released without it**, as a release of its own later. Per-library outside switch, step-up window, view-only outside (which only removes the Download button: a browser that is shown a page can keep it, and the switch says so), access log page. Last on purpose: the feature is proven on the home network first. Nothing opens a document library from outside until then (every one is made `home`, and no route changes that); VPN is the way in. | D0–D3 |

### Encryption phases (planned 2026-11-30; E0–E4 built)

These come before D5 and D6, and before any release of Documents.

| Phase | What | Done when |
| --- | --- | --- |
| **E0 Trial** | Three short experiments, no product code: an encrypted SQLite build with our stack (Windows dev, the Docker image, FTS5, the test suite's in-memory databases); range requests over the chunked file format with a real PDF in a browser; Argon2id in the Node we ship. | Each has a yes or a named fallback, written here. |
| **E1 Keys and the lock** | The key hierarchy, setting encryption up (passphrase, recovery key shown once), locked and unlocked states, Unlock and Lock now, the two unlock modes, changing the passphrase. Settings and status in the Documents workspace. | A test walks: set up, restart, locked, unlock by passphrase, unlock by recovery key, wrong passphrase, remembered unlock. |
| **E2 Encrypted library** | The Encrypted kind in the Add library wizard, the app-managed file store, upload and filing from the tray into it, the viewer and download reading through decryption, encrypted thumbnails, the audit of temporary files. Moving a Standard library's documents into an Encrypted one. | No plain byte of an encrypted library is on disk: a test greps the library folder and the thumbnail store for known content. |
| **E3 Encrypted database** | Titles, names, dates, text, the search index, categories and tags of documents move out of the main database into the documents database. Search, filters, the Tags pages and the reading job work from it; all of them answer "locked" cleanly. | The main database and a backup contain no title, word, category or tag of a document: a test searches both. The R8 matrix gains the locked state. |
| **E4 Recovery and backups** | The standalone recovery tool and the written file format, backups carrying only ciphertext and wrapped keys, library key rotation, the user guide with the recovery drill. | A library is recovered by the tool from a folder copy and a printed key, on a machine without home. |
| **E5 Backup engine** | Its own plan, for all of home. | — |

What this changes for what is already built:

- **Plain data from the preview is cleaned up, not just abandoned.** Titles, text
  and first-page pictures of documents were written unencrypted by the preview
  builds. E3 ends with a cleanup that runs once: the old `document_*` tables are
  dropped, the main database is compacted and its write-ahead log emptied, the
  documents' thumbnails are deleted, and upload and conversion temporary folders
  are swept. It then lists every backup and safety copy made while the preview ran,
  since each holds the old text, and asks for them to be deleted. Only the preview
  installs (the owner's Unraid and the dev machine) are affected; nothing was
  released. What the app cannot promise is that deleted bytes are gone from the
  disk itself: on an SSD or an array that takes the disk's own secure erase, or
  encryption underneath, and the cleanup page says so.

- The `document_*` tables were added in `schema.sql` only and have never been
  released, so they can move without a migration. A preview install loses its
  catalogue and text at E3 and rebuilds them by scanning and reading again; the
  files are untouched.
- Categories and tags (built 2026-11-30) keep their screens. The list of category
  names stays in the main database, since names like Taxes are not secret; which
  document has which category or tag moves in E3.
- The branch also carries scene search. Holding Documents back until E4 holds
  nothing else back only if scene search is released from a branch without the
  document type switched on; decided at release time.

### E0 — done 2026-11-30

Three trials on the dev PC (Windows, Node 24.16), throwaway code, nothing in the
product. Each has its answer.

**1. Passphrase hashing: Argon2id, from Node itself.** `crypto.argon2` is in the
Node we run (24.16 here; the image is Node 26) and gives the RFC 9106 test vector.
At 64 MiB and 3 passes it takes about 0.1 s here; at 256 MiB, 0.4 s. E1 starts at
64 MiB / 3 passes / 1 lane, stores the parameters beside the wrapped key so they
can be raised later, and measures on the Unraid server before fixing them. No
added dependency, and no scrypt fallback needed.

**2. The encrypted database: yes, with `better-sqlite3-multiple-ciphers`.** The
fork of the driver home already uses (13.2.0, SQLite 3.54), in SQLCipher 4 mode
with a raw 256-bit key, so its own passphrase hashing is not relied on:

- FTS5 is compiled in; a Russian prefix search over 5,000 pages answers in under
  a millisecond. Writing those pages took 0.5 s against 0.24 s unencrypted.
- The file, its write-ahead log and its shared-memory file hold no readable title
  or word and no SQLite header, open or closed.
- No key and a wrong key are both refused. Changing the key of that 24 MB file
  took 0.4 s.
- It attaches beside a plain database and joins across the two; detached, it is
  gone from the connection.
- It runs in the same process as the stock driver without conflict.

Decision: the documents database gets **its own connection through the fork**;
the rest of home stays on the stock driver. Only document code touches the fork,
and nothing needs a join across the two (the library ids an asker may open are
passed in as values, as they are today). Lock is closing that connection.
Not tried: the Docker image. The package installed a ready-made binary on
Windows; whether one exists for Node 26 on Linux or it compiles in the image
(which already has the compiler for the stock driver) is seen on the first
preview build of E3. The fallback stays as written in section 2.3.

**3. The file format: yes.** A prototype of the format in section 2.3 (header
with file id, plain length, wrapped key and an encrypted name-title-date block;
64 KiB chunks; the header's hash bound into every chunk):

- 136 MB encrypts at about 600 MB/s and decrypts at about 450 MB/s with flat
  memory. Overhead is 16 bytes per chunk plus a header of a few hundred.
- 500 random ranges of a 13.5 MB PDF came back identical, 0.4 ms each, and so
  did the seams: first byte, across a chunk boundary, last byte, the tail.
- The browser's PDF viewer opened that PDF through decryption and paged to its
  end; range requests made from the browser returned bytes identical to the
  original's.
- The name, the title and the PDF marker are not readable in the file; the name
  and title come back from the file alone, which is what recovery needs.
- Every attempt to break it was refused: a flipped bit, two chunks swapped, cut
  at a chunk boundary, cut mid-chunk, the length lowered to match a cut, the
  chunk size changed, the file id changed, the name block altered, a chunk taken
  from another write of the same document, another file's header on this body,
  a wrong library key. E2's tests are this list.
- The same document written twice shares no key and no ciphertext.

One thing the trial showed: the browser fetched this 13.5 MB PDF whole rather
than by ranges, so a large document is decrypted start to finish on open. At
these speeds that is not a cost.

**Also checked: the engine's port.** Its Unraid template publishes port 4400 on
the server's address, so the reading endpoint is reachable from the home network,
not only from home. It answers 401 without the pairing secret, and with the
secret it only turns a file someone already has into text; it holds no documents.
The guide will show the unpublished, shared-network setup as the one to prefer
for document libraries.

### E1 — built 2026-11-30

The keys and the lock. Nothing is encrypted with them yet; E2 and E3 use them.

- **Server** (`modules/library/document/keys/`): `envelope.ts` is the cryptography
  alone (wrap and unwrap a key with AES-256-GCM bound to a purpose, Argon2id for a
  passphrase, the recovery key's alphabet); `lock.ts` holds the documents key in
  memory and the wrapped copies in `app_settings` (`documents.encryption`);
  `routes.ts` is the admin API under `/api/library/manage/document-encryption`.
- **Setting up**: a passphrase of 12 characters or more. The answer carries the
  recovery key once: 256 random bits as 13 groups of four letters and digits, in an
  alphabet without look-alikes, forgiving of case, spaces and O/0, I/l/1 when typed
  back. It is stored nowhere.
- **The lock**: locked after every start; Unlock takes the passphrase or the
  recovery key; Lock now tells whatever registered with `onDocumentsLock()` and
  overwrites the key in memory. Five wrong tries in ten minutes and the server
  stops listening to tries for the rest of that time.
- **After a restart**: ask for the passphrase (default), or remember on this
  server. Remembering keeps a key in `documents.key` beside the database and the
  documents key wrapped by it in the settings; a backup takes the settings and
  never that file, so a backup alone opens nothing. If the file is gone (a copy
  restored on another server) documents stay locked, and after the passphrase
  opens them remembering is off until asked for again.
- **Changing things**: a new passphrase, proved by the current one or by the
  recovery key (which is how a forgotten passphrase is replaced); a new recovery
  key, which ends the old one. Neither changes the documents key.
- **Who and from where** (owner, 2026-11-30: any administrator): administrators
  only, and only from the home network. Lock is the exception: it is accepted from
  anywhere, since it only protects. From outside the page reports the state.
- **The log**: set up, unlocked, a wrong try, locked, passphrase changed, recovery
  key replaced, mode changed — who and from where, never a secret. They show under
  Documents activity.
- **Web**: an Encryption card at the top of Applications › Documents › Settings
  (`DocumentEncryptionCard.tsx`), findable in the control panel's search.
- **Tests**: `apps/server/test/document-encryption.test.ts` (the walk the plan
  asked for, and that the database and the log hold no passphrase, recovery key or
  key) and `apps/web/test/DocumentEncryptionCard.test.tsx`.

Different from the plan as written, and why:

- **No fresh second factor is asked for to unlock.** The app cannot yet ask for a
  code again mid-session (that prompt is part of D6). The passphrase is itself a
  secret only an administrator holds, and the routes need the home network. When
  the prompt exists, unlock, the mode switch and a new recovery key should ask it.
- **Lock now has nothing to close yet.** The listeners arrive with what they
  close: document streams and the reading job in E2, the database in E3. The
  registry and its test are here.
- **Hashing cost measured on the NAS (2026-12-03), kept.** 64 MiB, 3 passes took
  164–186 ms in the production container on Tower (i5-7500); 128 MiB took 376 ms
  and 256 MiB 787 ms (a Windows dev PC: 105, 205, 419 ms). It runs only on unlock,
  a passphrase change and a new recovery key, and is RFC 9106's second
  recommended setting, so it stays as it is.

To do in E4: a test that a backup archive never contains `documents.key`.

### E2 — built 2026-11-30, but for one piece

The encrypted library: its files, sealed.

- **The file format** (`document/sealed/format.ts`), as measured in E0 with two
  changes. The plain length is not in the header, so a document can be sealed as
  it arrives without knowing its size; a cut is caught instead by authenticating
  the last chunk whenever a file is opened. And the name block carries the
  original file name, the format and when it was sealed; a title or a date
  entered later lives in the catalogue (E3) and in the recovery export (E4).
- **A key per library** (`document/sealed/library.ts`, table
  `document_library_keys`): made when the library is, wrapped by the documents
  key. A row in that table is what makes a library encrypted.
- **The folder**: `isputnik-keys.json` (the wrapped library key and the wrapped
  documents key, written again when the passphrase or recovery key changes),
  documents as `ab/<opaque name>.isdoc`, page pictures as `….cover.isdoc`, and
  `.incoming/` for sealed files on their way in. Names on disk say nothing.
- **Each file is bound to its document.** The library's key opens every file of
  the library, so the file's own id is recorded when it is filed
  (`document_sealed_files`) and checked on every open: one document's file put
  in another's place is refused.
- **Making one**: the Add library wizard asks how documents are kept: Encrypted
  (preselected when documents are unlocked) or a folder as it is. Encrypted
  needs documents unlocked and an empty folder.
- **Adding documents**: an upload is checked from its first bytes and sealed as
  it streams, so no plain copy reaches the library's disk, staging included. A
  paper filed from the scanner's folder is sealed from there and the plain file
  removed.
- **Opening**: the same route, headers and range rules as a plain document,
  decrypting only the chunks a range touches.
- **Reading**: the document is decrypted in memory and sent to the engine; the
  picture of the first page is sealed into the library's folder and served by
  the document's own route. Nothing of an encrypted library goes to the
  thumbnail store.
- **Locked**: an encrypted library is fenced off from every request, the way a
  home-only library is from outside: absent from lists, search, tags and every
  document route. The Documents page says that encrypted documents are locked.
  An administrator managing libraries still sees the library, marked locked.
  The reading job skips it and marks nothing failed.
- **Lock now** ends every sealed transfer under way (torn down, not ended, so
  half a document is not taken for a whole one), drops the library keys from
  memory, and stops the reading job at the document it is on.
- **Tests**: `document-sealed-format.test.ts` (round trips, ranges, and the E0
  list of alterations, each refused) and `document-encrypted-library.test.ts`,
  which owns the rule: after uploading, filing and reading, no file under the
  library's folder or the thumbnail store contains a known sentence, a file
  name or a PDF marker.

Not built in E2:

- **HEIC in an encrypted library.** Converting one needs a plain file on disk for
  ffmpeg, which such a library never has. A HEIC photo is stored and can be
  downloaded, but has no preview and is not read. Needs a converter that works
  from memory.

**Moving documents between libraries** (owner, 2026-11-30: by the document, not
by the whole library) — built the same day, `document/move.ts`:

- One document or several are moved to another library: *Move to library…* in
  the viewer, or Select on the Documents page, tick, and move. Any direction:
  into an encrypted library, out of one, between two encrypted ones, between
  two ordinary folders.
- It stays the same document. Its id, title, date, category, tags and the text
  read from it go with it; it is not read again. Its page picture is kept the
  way the new library keeps pictures.
- The order makes it safe: write the copy, read it back and compare it with the
  original by SHA-256, change the catalogue, and only then remove the original.
  A failure before the catalogue changes leaves the document where it was.
- **The plain original is deleted** when a document moves into an encrypted
  library; left in its folder, the next scan would catalogue it again. The
  dialog says so before anything is done, and says that deleting a file does not
  scrub the disk. Moving out of an encrypted library says the file will be
  stored unencrypted again.
- Taking a document out of a library needs the right to delete there; putting
  it into one needs the right to add. A locked library can be neither end.
- The log records that a document moved and between which kinds of library,
  never what it was.
- A document moved into an ordinary folder lands at that folder's top level; a
  subfolder cannot be chosen yet.
- Tests: `apps/server/test/document-move.test.ts`.

Moving a whole library in one action was the other way considered; it can be
built on the same function if wanted.

What E2 left unencrypted (titles, file names, text, categories, tags) was moved
into the encrypted documents database in E3.

Also still to do: deleting a document from the app (there is no such action for
any document library yet; for an encrypted one it must also remove the sealed
files), and whether an administrator can grant themselves a private library.

### E3 — built 2026-11-30

The documents database: what document libraries hold, in a file of its own that
is encrypted once document encryption is set up.

**Two decisions changed from the plan as written.**

- *All of Documents locks* (owner, 2026-11-30). One database holds the
  catalogue of every document library, ordinary ones included, so while
  documents are locked none of them can be opened, searched, scanned or read.
  The alternative, keeping ordinary libraries open, meant two parallel sets of
  tables and merged search, and left their titles and text unencrypted in the
  database and in backups. An ordinary library's FILES are still plain on disk;
  what is now protected for it too is everything the app derived from them.
- *One driver for the whole app, not a second connection.* The E0 note chose a
  connection of its own for the documents database. Trying it showed the better
  arrangement: the whole server runs on the encrypting build
  (`better-sqlite3-multiple-ciphers`, installed under the name `better-sqlite3`,
  so no import changed), the main database stays an ordinary unencrypted file,
  and the documents database is ATTACHED to the one connection as `docs`. SQLite
  finds an unqualified table name in attached databases, so every existing query
  runs as written and joins across the two files. The whole server suite passed
  on the new driver before anything else was changed.

**What is where** (`apps/server/src/db/documents-database.ts`):

- `documents.sqlite`, beside the main database, holds: each document's file
  name and path, its title, the date on the paper, page count, the text of
  every page and the search index, which category it is in, its tags, and the
  bookkeeping of sealed files.
- The main database keeps one opaque row per document (`library_items`, whose
  `folder_path` is now just the row's id), the picture bookkeeping, the list of
  category NAMES, the wrapped keys, and the reading status by id. It holds no
  title, name, word, category assignment or tag of a document.
- Tags of documents are no longer in the shared tag tables: they are in
  `document_tags` (`document/tags.ts`). The shared Tags pages add them in by
  name, so a tag on a photo and on a document is still one tag there; a tag only
  documents wear does not exist for someone who can open none of them.
- No foreign key crosses database files, so deleting a library removes its
  documents' rows by hand, and a sweep at open removes rows whose document is gone.

**Three states of the attached database** (`document/keys/database.ts`):

- *Encryption not set up*: the file is attached as it is.
- *Unlocked*: attached with its key (SQLCipher 4 page encryption; the key is
  made from the documents key for this purpose alone and given raw).
- *Locked*: an empty in-memory stand-in with the same tables is attached
  instead. Every query still runs and finds nothing; the fence hides every
  document library; scanning and reading are skipped, so nothing is catalogued
  twice. An administrator still sees the libraries, marked locked.
- Setting encryption up copies the plain database into a new encrypted file,
  which takes its place; the plain file is deleted. Unlocking with a key from
  another set-up is refused and documents stay locked.

**Backups**: a zip backup now carries `documents.sqlite` beside the main
database, and a restore puts both in place together. With encryption on it is
copied as it is, ciphertext; the wrapped keys are in the main database, and the
key that lets a server unlock by itself is never added. Without encryption the
copy is an ordinary database and the rule that leaves personal libraries' text
out still applies to it. The bare database copy (the single `.sqlite` kind) does
not carry documents.

**Coming from the preview** (the owner's Unraid, the dev machine): at the first
open the old document tables are moved out of the main database and dropped
there, titles and tags are moved and blanked, and the settings page then says
that unencrypted traces remain, names the backups made before, and offers
*Clean up*, which rewrites the main database's file without the old pages.
Tried on the dev database: before the clean-up the main file still held
document names in unused space; after it, no database file held any.

**Tests**: `apps/server/test/document-database.test.ts`. With encryption on, no
file of either database, and no backup copy, contains a known title, file name
or word; locked closes ordinary libraries too; nothing is scanned twice across a
lock; a restart needs the passphrase; a foreign key file is refused; old tables
are adopted.

Not done, or to know:

- **The Docker image with the new driver has not been built before this push.**
  The first preview build is the test. If the driver has no ready-made binary
  for the image it compiles there (the build tools are present).
- Between an upgrade and the first unlock on a preview install, the old tables
  are still in the main database. The fence hides Documents throughout; the
  move happens at that first unlock.
- ~~Renaming or merging a tag from an admin screen does not reach documents'
  tags.~~ Fixed 2026-12-01: a rename or merge on Control panel › Tags is done
  on documents' tags too (`renameDocumentTag`, `document/tags.ts`), in the same
  transaction. Made while documents are locked, it is written down in
  `app_settings` (`documents.tag_renames_pending`: the shared tag's old key, new
  key and new name, which the main database holds in the clear already) and
  applied at the next unlock. Test: `test/document-tag-rename.test.ts`. Still
  so: a tag that ONLY documents wear is not listed on the admin page, which
  would show every administrator the tag names of libraries they may not open;
  it is renamed on the documents. Deleting a shared tag there takes it off
  documents the same way (`deleteDocumentTag`; locked, `{ deleted: key }` joins
  the same waiting list, applied in order with the renames). Removing unused
  tags (prune) keeps a tag a document wears (fixed 2026-12-01): the admin
  page's counts still leave documents out, on purpose, but prune asks the
  documents database itself, and the reply says how many it kept, never which
  or where ("in use where this page doesn't count"). What an administrator can
  still work out is that a tag name the page already shows them is in use
  somewhere it does not count. While documents are locked prune is refused
  (423, `documents.locked_prune`) rather than guessing. Before this, prune
  removed such a tag's shared row and left it on the documents, out of the
  admin page's reach.
- Library keys of encrypted libraries stay in the main database, wrapped.
- Still to do from the review: whether an administrator can grant themselves a
  private library; deleting a document from the app.

### E4 — built 2026-11-30

Recovery without the app, a new documents key, and the guide.

- **The recovery tool**, `scripts/recover-documents.mjs`: one file that imports
  nothing but Node (24.7 or newer). Given a copy of an encrypted library's folder
  and the passphrase or the recovery key, it writes every document out as an
  ordinary file under the name it was added with; `--pictures` adds the first-page
  pictures, `--database-key` prints the key of `documents.sqlite`. The secret is
  asked for, or read from the environment, never from the command line. A damaged
  file is named and the rest are still recovered.
- **It shares no code with the app**, which makes it the second, independent
  reader of the format. The suite runs it as a separate process against libraries
  the app wrote (`document-recovery-tool.test.ts`), and it was run against the dev
  server's own encrypted library after a key replacement.
- **The format, written down**: `docs/documents-encryption-format.md` — the key
  hierarchy, every wrap and its associated data, the key file, the sealed file
  byte by byte, the database key. It says plainly that it has not been audited.
- **Replacing the documents key** (Settings › Replace the documents key).
  Changing the passphrase changes what opens the key, not the key, so an old
  backup still opens with the passphrase of its time. Replacement makes a new
  documents key: the database is re-keyed, each encrypted library's key is wrapped
  again, a new recovery key is shown and the old one stops working. The new key,
  wrapped by the old, is stored before anything is re-keyed, and every step first
  checks whether it is already done, so an interruption is finished by the next
  unlock (with the passphrase or with the old recovery key), which then shows a
  recovery key that works. `document-key-rotation.test.ts`.
- **A backup never carries the unlock key**: a test puts `documents.key` beside
  the database and checks that neither a full nor a minimal zip contains it, while
  both contain `documents.sqlite`.
- **The guide**: `docs/users/documents.md`, on the Help page under Documents. It
  covers the two kinds of library, setting encryption up, locked and unlocked,
  moving documents, backups, the recovery drill ("try it once now"), and what to do
  if a key may have leaked. No screenshots yet.

Different from the plan as written:

- **"Library key rotation" became "documents key replacement".** The plan
  promised that rotating a library key would only rewrap file headers. The format
  as built binds the whole header, wrapped key included, into every chunk, so a
  library key cannot be changed without encrypting each file again. What was built
  instead replaces the documents database key. It does not revoke library keys
  recovered from an old backup and its passphrase; those still open existing and
  future files obtained from that library. Library and file keys do not change in it;
  moving documents into a new encrypted library is how those are renewed, and the
  dialog and the guide say so.

Not done:

- **Outside review of the format.** Still required before Documents is released;
  the format description and the release notes say it has not happened.
- Opening `documents.sqlite` with a SQLCipher tool other than the app's own driver
  has not been tried.
- Screenshots for the guide.
- From earlier phases: HEIC previews in an encrypted library, deleting a document
  from the app, moving a whole library, whether an administrator can grant
  themselves a private library, timing the passphrase hashing on the NAS.

With E4 the encryption phases are built. What stands between this and a release of
Documents is the outside review, a test on the owner's server, and the leftovers
above; D5 (filing help) and D6 (outside access) come after.

**Release checklist (2026-12-03).** D5 and the leftovers are built; D6 is postponed
to a release of its own. What remains before Documents is released: a test on the
owner's Unraid server (with a Camera upload from a phone) and the outside review of the encryption — which may come after
the release, since the app says Documents is experimental until it has.

### After E4 — the leftovers, 2026-11-30

Done:

- **Deleting a document** (`document/remove.ts`): from the viewer, or Select and
  Delete for several. For good, file included: no recycle bin for documents (L2 of
  the lifecycle plan proposes reversing this, 2026-12-02). The
  file goes first, and if it cannot be removed nothing else is. Needs the right
  to delete in the library; the deletion-protection policy applies. Logged without
  a name.
- **An administrator and a library that is not theirs.** Checked: with no role
  on a private library an administrator cannot open its member list, so cannot
  add themselves. They can still change the library's owner or make it public on
  its settings. That stays allowed, so a library whose owner has left is not
  stranded, and is now recorded as `library.document.access_taken`, shown under
  Documents activity.
- **Timing the passphrase check on the server.** The settings card shows how
  long the last check took ("Checking it takes 0.4 s on this server"), so the
  cost can be read on the NAS itself. 0.1 s on the dev PC.
- **Screenshots for the guide**: the list, an open document and the encryption
  settings, taken from the demo rig's invented papers (shots 134–136).
- **The image builds with the new driver**: the E3 preview build succeeded.

- **Locked is said, not hidden** (owner, 2026-11-30, after testing on the dev
  server: with Documents locked the menu entry was simply gone, for the owner
  too). The owner confirmed that a lock closes every document library, and
  asked that it be shown. The Documents card now stays for anyone who has a
  document library to open from here, marked "Locked", and its page explains.
  Someone with no document library, or asking from outside, still learns
  nothing. `ignoringLibraryHiders()` in `shared/library-network.ts` exists
  for that one question and must never wrap anything that reads content.

- **No page picture of a document goes into a backup** (found 2026-11-30 when
  the owner asked whether their backup was right). The first-page pictures of
  ORDINARY document libraries are in the thumbnail store, unencrypted, and both
  the full and the minimal backup carried them: 21 first pages in a backup that
  was otherwise ciphertext. Every document library's bucket is now left out of
  every kind of backup, the copy of the database no longer points at them, and
  those documents are marked unread in the copy, so a restore reads them again
  and draws the pictures. An encrypted library's pictures were never affected:
  they are sealed in its own folder. A bucket kept out of backups is now kept
  out of the minimal kind too, which also closes the same hole for personal
  libraries.

Not done, and why:

- ~~**HEIC in an encrypted library.**~~ Built 2026-12-01. Tried first on
  libheif's own `examples/example.heic`: the bundled ffmpeg 6.1 cannot open a
  HEIF still at all ("moov atom not found", from a path or a pipe), so the
  ffmpeg conversion never worked for ANY document library, nor for Gallery's
  HEIC thumbnails. HEIC is now decoded from bytes by libheif in WebAssembly
  (`heic-decode`, ISC, over `libheif-js`, LGPL-3.0; owner agreed to the
  dependency) in a worker thread of its own, since it takes about 80 ms a
  megapixel on the thread that calls it; sharp makes the JPEG. Over 50 MP is
  refused before decoding. Both the reading job and the viewer's preview read
  the bytes first, sealed or plain, so an encrypted library's photo is read and
  shown with nothing plain on disk. Tests: `document-encrypted-library.test.ts`
  (with a stand-in decoder) and `heic-decoder.test.ts` (the real one;
  its full decode runs only when `HEIC_SAMPLE` names a file, as there is no
  HEIC fixture in the repo: nothing here can write one, and the libheif photo's
  licence is unclear). Checked by hand on the sample through the built server,
  through tsx and through vitest. Still not tried on a real iPhone photo.
  Gallery's thumbnails still go through ffmpeg and so still fail on HEIC; they
  could use the same decoder.
- **Opening `documents.sqlite` with a standard SQLCipher tool.** No independent
  SQLCipher build installs on Windows; it wants trying on Linux with the
  `sqlcipher` command and the key from `recover-documents.mjs --database-key`.
  Made a test 2026-12-01 (`document-recovery-tool.test.ts`): a copy taken as a
  backup takes it, the key from the tool's `--database-key`, opened with the
  real `sqlcipher` command, titles read and the text searched, and a wrong key
  refused. The CI test job installs Ubuntu's `sqlcipher` and sets
  `REQUIRE_SQLCIPHER=1`, so there it cannot skip; on Windows it does. The test
  job runs on `main`, on pull requests and before every release image, not on
  preview pushes; it was started by hand on `preview/scene-search` at
  0af4ba68 (run 46776603435) and PASSED: Ubuntu's `sqlcipher` opens a copy
  with the printed key, reads it and searches it, and refuses a wrong key.
- ~~**Moving a whole library in one step.**~~ Built 2026-12-03: the library's
  manage page › Advanced › Move all documents queues `MOVE_DOCUMENT_LIBRARY`
  (`document/move-library.ts`), which runs `moveDocument` for each document in
  turn, yielding between them, under the one-library-task lock. Admin only, with
  the per-document rights (delete in the source, upload in the target); refused
  while locked or while either library has a move queued. The recycle bin's
  documents stay; locking part way stops it and says so. Logged once, by counts.
- **Outside review of the format**, which only someone outside can do.
- D5 (filing help) and D6 (outside access) are phases of their own.

### First outside read of the code, 2026-11-30

The owner ran the branch through an AI code review. It was an implementation
review, not a cryptographic audit; it found five faults in what happens when
something is interrupted, all real, all fixed the same day
(`test/document-key-safety.test.ts` holds a case for each):

1. **Set-up stored its keys after encrypting the database.** A crash or a
   failed write between the two left an encrypted database nothing on record
   opened. The keys are now stored first; an interrupted set-up leaves a server
   the passphrase opens, which encrypts the (still plain) file at the first
   unlock and shows a recovery key then. Found on the way: that unlock would
   have encrypted the empty stand-in and deleted the plain file, and the plain
   file was removed before the encrypted one was renamed into place; it is now
   one rename over it.
2. **A replacement of the documents key, tried again after failing, began
   anew** and overwrote the record of the first, leaving a database that opened
   with neither key. A second try now finishes the first. While one is
   unfinished, the passphrase, the recovery key and "remember" cannot be
   changed.
3. **A backup taken while locked copied the database file without its
   write-ahead log.** After a server that stopped without closing, the newest
   changes are only in the log. It now goes into the zip
   (`documents.sqlite-wal`) and a restore puts the two back together.
4. **A passphrase changed while the key was being replaced** could store a wrap
   of the old key and report success. Set-up, unlock, a new passphrase and a
   new key now take turns. Locking never waits.
5. **A library's key file that could not be written was passed over in
   silence.** It is now recorded, said on the Encryption card with a "Try
   again", and every key file is written again at each start and each unlock.

### D0 — built 2026-11-28

- `mediaKind()` returns null for a type outside `MEDIA_MODULES`; `getShareableBook`
  refuses it, so nothing of an unlisted type can be shared.
- Every query that serves a `document_files` row carries the book-type filter
  (`BOOK_TYPES_SQL`): the stream route OPDS uses, the reader, send-to-ereader.
- `libraries.network_rule` (migration 95) and the fence: `registerObjectFence` in
  `core/permissions.ts`, `shared/library-network.ts`. Item shares, cover shares,
  bookmarks and single-item guest links ask the fence too.
- `networkClass()` moved from the apps gateway to `core/security.ts`.
- `sessions.mfa_at` (migration 95), set by a code, a backup code or a passkey;
  `sessionHasSecondFactor(request, minutes)` and `markSessionSecondFactor()`.
- Policy `backupDownloadHomeOnly`, on by default, with its switch on Security ›
  Policies; the Backup page shows a note where the link would be refused.
- Engine: the gateway secret is compared in constant time (`isputnik.faces`,
  `src/identity.ts`).
- Test: `apps/server/test/library-network-rule.test.ts`, the start of the R8 matrix.

Left for later phases, on purpose:

- **No switch in the UI for the network rule.** Nothing sets a library to `home`
  until D1 creates document libraries that way. Offering the switch on Gallery
  needs its own audit first: album shares, multi-photo guest links, people-sharing
  lists and stories reach photos without a library role, and only the single-item
  paths ask the fence today.
- **Admin lists by library id** (control panel tables that read `libraries`
  directly) still name a fenced library from outside. Names only, no content; the
  R8 test in D1 pins each one down.
- **The step-up prompt itself** (asking for the code again) is D6; D0 only records
  the factor and answers "is it fresh".
- **Personal libraries' text out of backups** comes with the text, in D2.

### D1 — built 2026-11-28

- Server: `modules/library/document/` (`formats.ts`, `scanner.ts`, `routes.ts`),
  table `document_items`, job `SCAN_DOCUMENT_LIBRARY`, a nightly scan. A file is
  recognised by its first bytes as well as its extension; nothing is parsed.
- A new library is private, owned by whoever made it, and home-network-only.
  Routes refuse a linked display. Files go out with the app's own type, `nosniff`,
  `no-store` and a restrictive CSP (a full sandbox for images; a PDF cannot have
  one, since a sandboxed frame has no PDF viewer).
- Every open and download writes `library.document.viewed` / `.downloaded`, with
  where it came from and no title.
- Web: `/documents` and `/documents/:id` (`features/documents/`), a Media card that
  is drawn only where the server reports a document library to open from here, the
  Documents workspace under Applications, the type on the Libraries page and in
  the Add library wizard.
- Tests: `apps/server/test/document-library.test.ts` (scan, list, file, and the R8
  matrix: outside, proxy-blind, linked display, no session, shares, book routes,
  OPDS) and `apps/web/test/DocumentsPage.test.tsx`.

Left out of D1, to pick up:

- **Personal document libraries.** The resolver already honours
  `libraries.personal_user_id` for any type, but nothing creates one for documents;
  today a member's own papers are a private library an admin made and owns or
  grants. Making "My documents" on demand belongs with intake (D3), where a member
  first has something to put in it.
- **The user guide and its screenshots** (`docs/users/`), best written once search
  exists.
- **The Media card picture** is a drawn placeholder, not art in the style of the
  others.
- **Classic layout**: Documents is reached from Home's cards and the Media menu; the
  classic sidebar has no entry.
- **Tags on documents**: the tag routes accept a document through its library
  role, but the viewer has no tag editor yet.

### D2 — built 2026-11-28

**The engine** (`isputnik.faces`, branch `feat/ocr`):

- Chosen by benchmark (`bench/ocr/README.md`): PaddleOCR's PP-OCRv5 mobile detector
  with the East Slavic recogniser, 13 MB, Apache-2.0, on the onnxruntime the engine
  already has. One model reads Russian, Ukrainian, Belarusian and English. Against
  Tesseract it is as accurate on clean and scanned pages, far better on a phone
  photo (0.2% character errors against 34%), and two to four times faster on real
  scanned books; Tesseract with two languages also writes Russian words in Latin
  look-alike letters.
- `POST /faces/api/document/read` takes a PDF or a picture of a page and answers
  with text page by page, a few pages per request, with an optional picture of
  the first page. A PDF page that carries real text gives that; one that is a
  picture is drawn by PDFium (WebAssembly) and read.
- Nothing a document says is logged or kept there. Memory: about 365 MB while
  reading, released after ten idle minutes.

**Home**:

- `SCAN_DOCUMENT_TEXT` (`document/text/scanner.ts`) runs after every catalogue scan
  and upload, and nightly at 05:45. It sends the file and stores the text
  (`document_text`, the app's first FTS5 index), the page count and a first-page
  thumbnail. No switch: it runs whenever the engine is paired and has the reader.
  An absent engine fails nothing; a file it cannot open is tried three times.
- Search on the Documents page looks at titles and at what documents say, shows
  the page and the words around the match, and only ever looks in libraries the
  asker may open from where they are. A word finds its other forms ("договор"
  finds "договором") by prefix after dropping the ending.
- The viewer can show the text in place of the page.
- **Backups**: the text and first-page pictures of personal libraries are taken
  out of the backup's copy of the database and left out of the zip
  (`backups/exclusions.ts`); a restore reads those files again.

Limits, known and accepted for now:

- The alphabet has no pre-1918 Russian letters; handwriting is not read.
- A two-column page is read row by row across both columns: words are right,
  phrases that cross a column are not.
- A HEIC photo of a paper is turned into a JPEG in home before it is read or
  shown (library/shared/heic.ts, which Gallery shares since 2026-12-01): the
  one place a document is decoded outside the engine. Built on ffmpeg here, which turned out never to open a HEIC; since
  2026-12-01 it is libheif, from bytes (see "After E4 — the leftovers"). A HEIC
  waiting in the To file tray is shown the same way since 2026-12-01: tray
  items carry a `previewUrl`, and `/api/library/document-tray/:id/preview`
  converts the file's bytes in memory behind the same door as the file
  (`test/document-tray.test.ts`, `apps/web/test/DocumentsToFile.test.tsx`).
- Files over 64 MB are not read. Only the first 400 pages of a PDF.
- ~~The pre-upgrade and pre-restore safety copies of the database are whole: the
  personal-text exclusion covers backups made on request and on schedule.~~
  Overtaken by E3 (checked 2026-12-01): both copies take the main database only,
  and since E3 no title, file name or word of a document is in it, personal or
  not, encrypted or not. `test/document-database.test.ts` holds that, the
  pre-upgrade copy's own way (`VACUUM main INTO`). The pre-restore copy is the
  main file as it is, so on a server that ran a preview from before E3 it can
  still carry old pages until the Encryption card's clean-up is pressed; no
  released version had documents.
- Found on that check, fixed the same day: a restore renames the documents
  database it replaces to `documents.sqlite.previous`, which nothing reads
  again. Plain, it is every document's text, personal ones included, and once
  encryption was on it stayed the last readable copy on disk. A PLAIN one is now
  deleted when encryption is set up, at each unlock, and at each start with
  encryption on (`dropPlainPreviousDocumentsDatabase`); an encrypted one is
  ciphertext and is kept, and with encryption off it is left, the live file
  being plain too.
- The models are fetched from Hugging Face at image build, pinned by revision and
  checksum; moving them (and the scene model) to GitHub releases is still to do.
- Speed was measured on the dev PC only (1.4–3.5 s per scanned page); the Unraid
  server will be slower.

### D3 — built 2026-11-28, but for two pieces

- **Upload in the app.** `POST /api/library/document-libraries/:id/upload` and an
  Upload button on the Documents page for anyone with the library's upload right.
  Every file is checked by content before any is given a place; one that is not
  what its name says refuses the whole upload. Names are made safe and never
  overwrite. Up to 50 files; the library's upload size limit applies.
- **The scanner's folder and the "To file" tray** (`document/tray.ts`). One folder
  for the household, set on Applications › Documents › Settings; it must be in a
  storage container and apart from every library. The folder is the tray: there is
  no table of waiting papers. Documents › To file lists what waits; a paper is
  looked at, then filed into a library the filer may add to (moved, catalogued,
  optionally named, queued for reading) or discarded. A file that is not what its
  name says is never sent to a browser and cannot be filed.
- **Who sees the tray** (owner, 2026-11-28): administrators and the people or
  groups an administrator names — never Everyone, since whoever opens it sees
  every waiting paper. Home network only, never a linked display; to anyone else
  it answers as if there were no tray.

Not built:

- ~~**A picture from the phone.**~~ Built 2026-12-03 as **Pages from the camera**:
  the upload window's Camera mode takes one photo per page (`capture="environment"`),
  each turned upright by its EXIF and by hand, scaled to 2400 px, optionally made
  black and white, and joined in the browser into one PDF (`cameraPdf.ts`, JPEGs
  as DCTDecode images) that the server checks, reads and previews like any scan.
  Named by its title, never by a date (filing would take that for the paper's).
  Still not built: straightening a page photographed at an angle.
- ~~**A member's own personal library**, made on demand.~~ Dropped 2026-12-03 for
  a private library made for the member: see "A library for a member" below.

## 6. Email in — dropped

Planned as an outbound IMAP pull from a dedicated mailbox into the "To file" tray,
then dropped by the owner on 2026-11-28 as not needed. Nothing was built, and no
inbound channel from the internet exists. If it is ever wanted again, the tray is
where it would deliver, and the same content check and named-filers rule apply.

## 7. Not in scope

Email intake, office formats, editing or signing PDFs, sharing a document by link, documents on the
TV app, machine-learned auto-classification, handwriting.

## 8. Open questions for the owner

Answered 2026-12-02 (owner: "Yes, start L1"), from the lifecycle plan:

1. **A recycle bin for documents: yes.** L2 reverses the "deleted for good" decision
   of 2026-11-30. In an ordinary library a binned file stays on disk, plain, in a
   hidden folder, for the bin's 30 days.
2. **Expiry reminders: everyone who can open the document**, on the Documents page
   and the Home card, computed when they look (never stored, so no title reaches the
   main database). Email off unless turned on, and without titles.
   **Email changed 2026-12-05 (owner):** an email reminder is set on the paper, by
   whoever gives it a valid-until date, for the people they choose — see "Email
   reminders" under L1. The in-app line and badge still go to everyone who can open it.
3. **L1 before the release; L2 and L3 after.**

Open, 2026-12-02:

4. **The link to the OCR engine — resolved, built 2026-12-02.** HTTPS is accepted;
   HTTP requires explicit administrator permission for the exact engine address
   under Documents › Settings › OCR connection, managed from the home network.
   This works for the owner's Unraid engine at 192.168.2.133 on br0 without
   guessing whether it shares the host. Permission is off by default and is
   checked before every OCR request; redirects are refused. The guide explains
   that HTTP carries readable documents and the shared secret does not encrypt
   them. Tests cover refusal, HTTPS, trust, revocation, address changes and access.
5. **The viewer's own toolbar** (pages, zoom, rotate, print, from the mock-up).
   Building it means pdf.js, which parses the PDF inside the app's own origin; a
   crafted PDF has run script there before (CVE-2024-4367). Today a PDF opens in
   the browser's own PDF viewer in an iframe, which already has pages, zoom,
   rotate, search and print. Recommended: keep the browser's viewer.

Review update, 2026-12-03: a further local implementation review found and fixed
lock races, stale OCR results after a move, incomplete file writes and missing
metadata cache controls. Key-replacement claims were narrowed to match what the
keys actually protect. Findings, regression coverage, validation and remaining
limits are in [the review pack](documents-encryption-review.md#9-local-implementation-review--2026-12-03).
This is not an independent audit and does not change the L2/L3 release order.

Answered earlier — both questions from the security proposal:

- **Who may unlock** (2026-11-30): any administrator.
- **Administrators do not get access to documents automatically** (answered
  2026-11-30, closed 2026-12-01). For reading this held from the start: a
  document library is made private, and the resolver gives an administrator no
  role on a private library they were not granted (`resolveObjectRole`,
  `core/permissions.ts`), as it gives none on someone's personal library. The
  step around it was checked in the leftovers ("An administrator and a library
  that is not theirs"): with no role an administrator cannot open the library's
  member list, so cannot add themselves there. They can still change its owner
  or make it public on its settings; that stays allowed, so a library whose
  owner has left is not stranded, and it is always recorded as
  `library.document.access_taken`, shown under Documents activity. On
  2026-12-01 a gap in that record was found and closed: while documents were
  locked the check saw no role before or after the change and wrote nothing
  down. It now asks past the lock's fence (`ignoringLibraryHiders()`); test in
  `test/document-move.test.ts`.

What an administrator still CAN do is take access openly. Stopping that
altogether would need a second person to approve it, which a household
server does not have; recording it is the protection.

## Categories and tags (built 2026-11-30)

Asked for after the first Unraid test, modelled on what ebooks have. Encryption was raised in the same breath, set aside that day, and then made a core requirement (section 2.3).

- **Category**: one per document, from a managed list (`document_categories`, `document_item_category`). Twelve starters are seeded once (Identity, Taxes, Banking, Insurance, Medical, House, Car, Work, Education, Legal, Receipts and warranties, Other). Admins add, rename, reorder and delete them on Control panel › Applications › Documents › Document categories; deleting one leaves its documents with none.
- **Tags**: the shared tag system, free-form, set in Edit details by anyone who can edit the document. The Tags pages gain a Documents scope and list a tag's documents.
- **Where they show**: on each card, in the viewer's details, as Category and Tags facets in the Filter (with "No category"), and as a category choice when filing from the To file tray.
- **Security**: tag and category lookups go through the same library fence, so a home-only library's documents, counts and tags are not there from outside, and never on a linked display. Category names are household-wide and are not secret.
- **With encryption (E3)**: which document has which category or tag moves into the encrypted documents database; the list of category names stays where it is.
- **Not built**: choosing a category at upload; bulk filing of several documents at once; suggesting a category from the text (built since: category keywords, below).

### Category icons (built 2026-12-03)

- **Storage**: `document_category_icons (category_id, icon)` in the main database beside the names — its own table, so a database made before it needs no new column. No row: a folder. The key is from the web app's category icon set (`audiobooks/categoryIcons.tsx`, which gained the paper icons; `DOCUMENT_CATEGORY_ICONS` is the 24 the picker offers, named in `common:documents.icons`).
- **Starters**: the twelve get fitting icons once (`documents.category_icons_seeded`), also on installs seeded before; a renamed starter is left alone.
- **Shown**: the category list's rows, a card's category label, the read-only details, and `icon` on every category the catalog, facets and list send. Picked in the category's window with the shared `IconPicker` (a grid of toggles), saved with the window's Save (`PUT …/document-categories/:id/icon`).

### Category keywords (built 2026-12-03)

Books' keyword mappings (`category_aliases`, Re-match all), made for papers, so a household manages both the same way.

- **Storage**: `document_category_keywords` (keyword unique, in word form; priority 0–100, default 20) in the encrypted documents database — a bank's or a clinic's name says what papers a household has. A list table: copied with the database, never swept per item. While locked there are none; the routes answer 423.
- **Matching** (`document/keywords.ts`): whole words over the title, file name, correspondent and read text, case, accents and punctuation folded; highest priority, then the longer keyword. Only an EMPTY category is filled — never a chosen one.
- **When**: after a document's text is stored (`text/scanner.ts`, inside the same transaction), when a paper is filed from the tray with no category, and on **Apply keywords** (Document categories page) for every document without one.
- **Admin**: keywords are chips in the category's window (edit in place, priority, remove — the books' `KeywordChip`), added comma-separated; a word another category has is refused and named. Deleting a category takes its keywords (strays left while locked are swept on the next add). The log says how many, never which words.

## D5 Filing (built 2026-12-03)

Started by the owner ("Start D5 Filing"). Correspondent, note and category
keywords were already there; D5 adds what the text says to them. One rule
throughout, the keywords' rule: the app only fills an EMPTY detail, never changes
one a person set, and says what it filled.

- **Document type is the category.** A second "type" beside it would be the same
  thing named twice; not added.
- **Date** (`document/filing.ts`): dates with a month name (English, Russian,
  genitive and short forms), ISO, and numeric ones — day first, as across Europe,
  unless only the other way is a real day (`04/25/2024`); dots and dashes always
  day first; two-digit years only with dots. Nothing after today, nothing before
  1900. Eight digits run together count only in a FILE NAME (`20240315`): in text
  they are account numbers as often as not. The date filled in is the file name's,
  or else the LATEST date on the paper that is not the end of a period ("to",
  "until", "по", "до", a dash before it). Tried on the dev documents: "first date"
  gave an income certificate the start of employment (2019) and a bill its
  period's end; "latest" gives the issue dates.
- **Correspondent**: one already on another document of the SAME library whose name
  (3+ characters, whole words) stands in the title, file name or text; the longest
  wins. Never from another library: a name from someone's private papers must not
  turn up on another person's. No match words for correspondents yet.
- **Category**: the keywords, unchanged; a keyword match now counts the
  correspondent just filled.
- **Marks**: `document_auto_filled` (documents database, per item) records which
  of date, correspondent, category the app filled; PATCH clears a field's mark when
  a person saves it. The panel says "From the text — check it" while the value is
  unchanged.
- **When**: after a document's text is read (`text/scanner.ts`), when a paper is
  filed from the tray (file name and title only; the text comes later), and from
  **Fill in from the text** on the Documents Overview (`POST
  /api/library/manage/documents/fill-from-text`, administrators, 423 while locked;
  the log counts, never names).
- **Suggestions** (`GET /api/library/documents/:id/suggestions`, whoever may edit;
  worked out when asked, never stored): every date on it, the library's
  correspondents named in it, the category its keywords point to. The panel shows
  those not in the field at the moment as one-click chips under it, so a person who
  picked another can go back.
- **Tags** (owner, 2026-12-03: "build both"), what books have for tags:
  - *Offered from the text*: tags already on other documents of the SAME library
    whose name stands in the words, as chips under Tags. Never added by the app —
    unlike books, where a file's own genres become tags, a paper has no metadata,
    and rules "word → tag" (Paperless's) would scatter labels and need a second
    rule list. Revisit only if the same chip keeps being clicked for the same word.
  - *Bulk*: Select › Tags on the Documents page, the shared `BulkTagEditor` (given a
    `currentPath`, since documents keep their tags in the documents database):
    `POST /api/library/documents/tags/current` counts a selection's tags over the
    documents the person may open; `POST /api/library/documents/tags` adds and
    removes (removed first), only where the person may edit, answering changed /
    forbidden / failed. The log counts documents, never tag names.
- Tests: `apps/server/test/document-filing.test.ts`, `apps/web/test/DocumentFiling.test.tsx`.
- **Match words** (built 2026-12-03): `document_correspondent_words` (word in word
  form, unique, with the correspondent's key and name) in the documents database;
  a word counts as the name, still only in a library where that name is already
  on a document. Set in the correspondent's window (`POST
  /api/library/manage/document-correspondents/words`, logged by count); a rename
  carries them, removing the name from its last document drops them.
- **Letterhead** (built 2026-12-03): `letterheadNames()` reads the first ten lines
  of page one for a short line with a legal form or an organisation word (en, ru);
  up to two are added to the correspondent suggestions after the known names.
  Offered only, never filled in: a name nobody has used could be anyone's.
- **Details at upload** (built 2026-12-03): the upload window's folded "Details
  for these documents" give every file of that upload a category, correspondent and
  tags. Set after the files are in, through the document PATCH (the same rights
  and the same log as the details panel), so a failure is counted and said, never
  half-done in the upload itself. Filling from the text then only fills what is
  still empty.

## A library for a member (built 2026-12-03)

Asked as "My documents"; built smaller, on purpose.

- **Why not a personal library.** Gallery's personal library (`personal_user_id`)
  shuts the administrator out of the app's screens. For documents that would be a
  promise the app cannot keep: the administrator holds the household key, the
  machine and the backups, so "the admin cannot open it" would hold only in the
  screens. It would also mean a second meaning for `personal_user_id` (Gallery
  expects one per member, and phone sync finds it by `personalLibraryIdOf`), and
  the admin fence covers only Gallery's routes. Not worth the code for a promise
  that is not true.
- **What there is instead.** Documents › Overview › Libraries › *Library for a
  member* makes, in one step, what the Add library wizard makes in four: a new
  empty folder `<container>/<folder>/<member's name>` ("Name (2)" when taken), a
  private document library the member owns, home network only, encrypted when
  encryption is open (the switch is off and disabled otherwise). The administrator
  who makes it gets no role on it and does not see it; taking access is possible
  only openly, recorded as `library.document.access_taken`. The window says so.
- The window starts where the last one was made (`documents.member_library_place`
  in app_settings). The log (`library.document.member_library_created`) names the
  member as target and the kind of library, never its name.
- Real privacy from the administrator stays the per-person vault (2.3, "The vault,
  later").
- Code: `modules/library/document/member-library.ts` (`GET`/`POST
  /api/library/document-libraries/for-member`, admin), web
  `features/control/sections/MemberLibraryDialog.tsx`. Tests:
  `apps/server/test/document-member-library.test.ts`,
  `apps/web/test/DocumentMemberLibrary.test.tsx`.

## Document details panel (built 2026-12-01, not yet committed at the time of writing)

The viewer was rebuilt from the owner's mock-up: the details on the left, edited in
place with one Save, and the page on the right. Two pieces of D5 came with it.

- **Correspondent**: who a paper is from or to, one per document, kept by name like a
  tag (`document_item_correspondent` in the documents database). A name already in
  use under the same key keeps its first spelling. Facet in the Filter, found by search.
- **Note**: free text (`document_notes`), found by search.
- **History** (administrators): the document's own entries in the activity log —
  opened, downloaded, edited, moved, read again — newest first, with opens from
  outside marked, ending with how it came in (`GET …/:id/history`).
- **Read again** for one document (`POST …/:id/read-text`), for whoever may edit.
- **History only reaches as far back as the activity log.** The optional "Prune the
  activity log" job (off by default, 365 days) deletes older entries, and a document's
  history with them.
- **Correspondents page** (built 2026-12-02): Applications › Documents ›
  Correspondents, administrators. Rename, merge (rename to a name in use) or remove,
  over the libraries the administrator may edit. Names travel only in request
  bodies, never in a URL; the log counts documents, never names.
- **Cards** say who a paper is from and its date; sort "Valid until (soonest first)".
- **Not built**: custom fields (dropped by the owner, 2026-12-02). The viewer's own
  toolbar: not built on purpose, see section 8.

## Document lifecycle: expiry, archive, bin, retention (planned 2026-12-02)

From the owner's proposal (`isputnik-document-retention-proposal`, Downloads,
2026-12-02), reviewed against the code the same day. Phases L1–L3 below. Nothing is
built.

### What the proposal sets, kept as it is

- **Keep forever is the default**, for every existing and new document. Nothing is
  ever disposed of unless someone chose that for this document or its category, and
  automatic disposal is switched on for the install.
- **Expiry never deletes.** An expired paper stays active until someone archives it,
  or a rule they set does.
- **Archiving is a flag, not a move.** An archived document stays in its library,
  with its permissions and encryption; its file is not touched or re-encrypted.
- **Nothing automatic is permanent.** Retention puts a document in the recycle bin;
  only the bin's own period, or a person, deletes it for good.
- **The lock is never bypassed.** While documents are locked the lifecycle job finds
  nothing (it sees the stand-in database) and does nothing; it runs again at the next
  unlock (`onDocumentsUnlock`, `keys/lock.ts`).

### Where the review changed it

1. **A recycle bin reverses a decision.** The leftovers (2026-11-30) chose "deleted
   for good, no bin", because a bin in an ordinary library has to keep the plain
   file. The proposal needs one. L2 reverses that decision, if the owner agrees (section 8):
   - **Encrypted library**: the sealed file stays where it is; only the catalogue says
     it is in the bin.
   - **Not the app's shared Recycle Bin.** That bin (`trashed_items`,
     `shared/trash.ts`) keeps each item's title and original path in the main
     database and shows them on its page, which E3 forbids for a document. Documents
     get a bin of their own, in the documents database, on the same promise (each item
     keeps the window it was given) and the same default of 30 days.
   - **Ordinary library**: the file moves into `<library>/.isputnik-bin/<item id>/`.
     The scanner skips dot entries (`scanner.ts`), so it is not catalogued again. A
     flag alone would not do: a scan revives any file it finds (`deleted_at` is
     cleared when a file reappears).
2. **Documents have no owner.** Access is per library, so there is nobody to "notify
   the owner". Reminders and notices go to the people who can open the document (L1).
3. **No title leaves the documents database.** The inbox, email and the activity
   log are in the main database, which holds nothing that says what a paper is
   (section 2.3, E3). So nothing about expiry or disposal is STORED as a message:
   reminders are computed when someone looks, from the documents database, and
   shown only while it is unlocked. Email carries no title, only "a document needs
   your attention" and a link, and only if the owner turns it on.
4. **"Prevent restored backups from resurrecting purged documents."** Backups never
   hold library files, so a restore cannot bring a file back. It does bring back a
   purged document's title, tags and text inside `documents.sqlite`. L2 keeps a list
   of purged document ids (opaque ids, not secret) in `documents-purged.json` beside
   the database, OUTSIDE backups, since it is always newer than any backup. After a
   restore, everything on the list is forgotten again (`forgetDocuments`). If the
   server itself is lost, the list goes with it; the guide says so.
5. **New tables, not new columns.** The documents database has no migrations; it
   gains tables (as correspondents and notes did). Expiry and archive state say what
   papers a household has ("passport expires in May"), so they live there. Category
   rules ("Taxes: 7 years") are not secret and live in the main database next to the
   categories.
6. **"After the date on the paper" replaces "after upload" as the usual start.**
   Tax records are kept N years from the date on them, not from when they were
   scanned. "After it was added" stays, for papers with no date.
7. **Deletion approval is left out.** It is a workflow of its own (who approves,
   where a request waits, what happens to one nobody answers). The bin and advance
   notice cover mistakes.
8. **Fewer modes.** One choice: Keep forever · Follow category · Delete. Delete then
   asks "counted from" (expiry, archiving, the date on the paper, when it was added, or
   a fixed date) and "after" (30 days, 90 days, 6 months, 1, 3, 5, 7 or 10 years, or a
   number of months).
9. **The bin is a page, not a filter.** Status (Active, Expiring soon, Expired,
   Archived, Scheduled for deletion) is a facet on the Documents page; the bin is
   Documents › Recycle bin, with Restore and Delete now.
10. **Archive is the seventh tile** in the details panel's row. On a phone the row
    wraps; that is accepted.
11. **Expiry reminders come first.** For a family they are worth more than automatic
    deletion, so they are in L1, not left to the end.

### Storage

Documents database (new tables, created by `documentsSchema()`; a document with no
row has the defaults):

```sql
-- One row per document whose lifecycle differs from the defaults.
CREATE TABLE document_lifecycle (
  item_id          TEXT PRIMARY KEY,
  expires_on       TEXT,              -- YYYY-MM-DD, the date on the paper's "valid until"
  auto_archive     INTEGER NOT NULL DEFAULT 0,  -- archive when it expires
  archived_at      TEXT,
  archived_by      TEXT,              -- users.id
  protected        INTEGER NOT NULL DEFAULT 0,  -- deletion protection (L2)
  protected_by     TEXT,
  protected_at     TEXT,
  retention        TEXT NOT NULL DEFAULT 'keep' CHECK (retention IN ('keep', 'category', 'delete')),
  retention_from   TEXT CHECK (retention_from IN ('expiry', 'archive', 'paper', 'added', 'date')),
  retention_months INTEGER,           -- 30/90 days are stored as days below
  retention_days   INTEGER,
  dispose_on       TEXT               -- for retention_from = 'date'
);

-- What is in the recycle bin, and until when (L2).
CREATE TABLE document_bin (
  item_id     TEXT PRIMARY KEY,
  binned_at   TEXT NOT NULL,
  binned_by   TEXT,                   -- NULL when a retention rule put it there
  purge_after TEXT NOT NULL,
  reason      TEXT NOT NULL CHECK (reason IN ('manual', 'retention'))
);
```

Main database: `document_category_retention (category_id PK, retention_from,
retention_months, retention_days)` (L3), and app settings `documents.bin_days`
(default 30) and `documents.auto_disposal` (default off). The scheduled disposal
date is never stored; it is worked out each time from the rule and the trigger date,
so a change to either is reflected at once.

Both new tables join `PLAIN_TABLES` in `db/documents-database.ts`, so moving,
deleting, the orphan sweep and the copy between plain and encrypted databases carry
them like the rest.

### L1 — Expiry and archive

- **Valid until**: an optional date in the details panel, below the date on the paper.
- **Archive / Restore**: a tile in the panel's row, for whoever may edit. Archived
  documents are left out of the list, search, facets counts, Home and the Tags pages
  unless the Status filter asks for them; the viewer says "Archived on … by …" with
  Restore. Events `library.document.archived` / `unarchived` (no title), shown in History.
- **Status facet**: Active (the default view: not archived, not in the bin), Expiring
  soon (valid until within the next 60 days), Expired (valid until has passed, not
  archived), Archived.
- **Reminders**, computed when someone looks, never stored: a line on the Documents
  page ("2 documents expire within 60 days, 1 has expired") opening those views, and a
  count on the Documents card on Home. For anyone who can open those documents, from
  the home network, while unlocked.
- **Auto-archive when expired**: a checkbox under Valid until. Done by the daily
  lifecycle job ("Document lifecycle", in `maintenance/jobs-catalog.ts`), which in L1
  only archives.
- **Done when**: tests show an archived document absent from list, search, facets and
  Tags pages and present under Archived; the Expiring soon boundaries; nothing about
  expiry in the main database (a test greps it for a known title after the job ran);
  locked, the job changes nothing and runs at unlock.

### L1 — built 2026-12-02

As planned above, with these details:

- `document_lifecycle` was created with ALL the columns of the storage section
  (protection and retention included), so L2 and L3 need no change to an existing
  documents database. It joins `PLAIN_TABLES`. Code: `document/lifecycle.ts`.
- **Today** is the server's local date (its TZ). Expired: valid until is before
  today. Expiring soon: from today to 60 days ahead, inclusive.
- **Archived documents** leave the list (unless Status asks for them), search, every
  facet count but Status, the tag and correspondent counts and a tag's document list;
  their own page still opens. `POST …/:id/archive {archived}` for whoever may edit;
  events `library.document.archived` / `unarchived`.
- **The lifecycle job** is `document_lifecycle` (documents category, daily 00:30), in
  the document media type; it also runs after every unlock. An archive it makes has no
  actor; History shows it as done automatically.
- **Reminders**: `due {expiring, expired}` in the catalog answer, and
  `documentsDue` on `/api/home/libraries` as the Documents card's badge. Both are
  counted per request from what the person may open; nothing is stored.
- **Email reminders — per paper** (owner, 2026-12-05; replaces the 2026-12-02
  broadcast to everyone who could open a library, which was all-or-nothing and noisy
  in a shared "Family papers"). Whoever edits a paper's valid-until date sets its
  reminder beside it:
  - **When:** 1 week, 1 month, 3 months or 1 year before, and optionally again on the
    day it expires. A new reminder starts on for the person setting the date, 1 month
    before, and the day itself.
  - **Who:** people and groups chosen from those who can open the paper's library. Sent
    to those who still can, when it goes out; a group is its members on that day.
  - **What it says:** the library and the date, never a title, file name or sender.
  - **Where it is kept:** `document_reminders` in the documents database (encrypted
    with it), what was sent in `document_reminders_sent`, once per paper, person,
    kind and date. Clearing the date clears the reminder.
  - **The server's switch** (Control panel › Notifications, "Document reminders") now
    says whether this server sends them at all; it is on by default, since nothing is
    sent until someone sets a reminder. Without mail, or with the switch off, the
    paper's form says so instead of taking a reminder that would never go.
  Papers that had a date before this get no email until someone sets one.

### L2 — Recycle bin and deletion protection

Waits on the owner's answer to section 8, question 1.

- **Delete puts a document in the bin** for `documents.bin_days` (30). The bin page:
  Restore, and Delete now (confirmed, for good, as today). Binned documents are out of
  every list, count and search. The purge runs in the lifecycle job and goes through
  `remove.ts` as today, then adds the id to `documents-purged.json`.
- **Moving between libraries** is unchanged; a binned document cannot be moved.
- **Protect from deletion**: a switch in a new **Retention & lifecycle** section of the
  panel, set and removed by whoever may delete in the library. A protected document
  cannot be deleted by hand or by a rule; Move still works (the document is the same
  one). Deleting a document library is refused while any of its documents is
  protected, saying how many.
- **After a restore** (the backup restore in `modules/backups/`, when the restored
  documents database is first opened): forget everything on the purged list.
- **The guide** says plainly that deleting a document does not delete it from backups
  made before; each backup goes with its own retention.
- **Done when**: tests for an ordinary library (file in `.isputnik-bin`, not
  re-catalogued by a scan, back in place on Restore, gone after the purge) and an
  encrypted one (sealed file untouched until the purge); protection refuses Delete, the
  rule and library deletion; a restored backup does not bring back a purged title.

### L2 — built 2026-12-03

As planned above, with these details:

- **The bin flag is the main row's `deleted_at`**, so a binned document leaves every
  list, count, search and tag page with no query changed. `document_bin` (documents
  database) holds `original_path`, `purge_after`, who and why. Code: `document/bin.ts`.
- **Ordinary library**: the file moves to `<library>/.isputnik-bin/<item id>/` and the
  row's `relative_path` follows it, so a scan neither revives it (the walker skips
  dot entries) nor marks it missing. Restore moves it back, to "name (2).pdf" when the
  old place is taken, and removes the emptied bin folders.
- **Encrypted library**: the sealed file never moves; the bin is a row.
- **Routes**: `POST …/documents/delete` now bins ({binned, forbidden, protected,
  failed, days}); `GET …/documents/bin`, `POST …/bin/restore`, `POST …/bin/purge`
  (destructive, for good, through `remove.ts`), `POST …/documents/:id/protect`,
  `GET/PUT …/document-bin/settings` (7, 30 or 90 days; 30 by default). The bin is
  shown and acted on only in libraries the person may delete in.
- **Purged list**: `documents-purged.json` beside the database, outside backups;
  `forgetPurged()` runs at start and at every unlock. The nightly lifecycle job
  purges what is due (`purgeExpiredBin`).
- **Protection**: `document_lifecycle.protected`; Delete refuses it (counted as
  `protected`), deleting its library answers 409, Move still works.
- **Web**: Delete's dialog says it goes to the bin; Documents › Recycle bin
  (`/documents/bin`, a toolbar button while something is there); a Retention &
  lifecycle section in the panel with the protection switch (Delete greyed while
  protected); Documents › Settings › Recycle bin and retention.
- **Dev note**: `apps/web/vite.config.ts` takes `API_PORT` for the /api proxy, so a
  second checkout's dev server can run beside the first.

### L3 — Retention rules

- **Per document**, in Retention & lifecycle: Keep forever (default) · Follow category ·
  Delete (counted from + after, as in point 8). The section shows the result in words:
  "This document will never be deleted automatically", "Goes to the recycle bin on 3
  April 2033 (7 years after the date on the paper)", or "Not scheduled: it has no
  valid-until date".
- **Per category**, on Document categories (administrators): an optional rule. Only
  documents set to Follow category use it; an explicit Keep forever wins. Changing a
  rule first shows how many documents it would schedule, and the earliest date, before
  it is saved.
- **Automatic disposal** is off for the install until an administrator turns it on
  (Documents › Settings). While off, dates are shown but nothing is binned.
- **The lifecycle job** re-checks each candidate just before acting: its rule, the
  trigger date, protection, whether it is archived or already binned. It is safe to
  run twice. It only ever bins.
- **Notice**: the Scheduled for deletion status (within 30 days), counted on the
  Documents page like reminders. Optional email without titles.
- **Restored from the bin after a rule binned it**: its retention becomes Keep forever,
  and the panel says so, so it is not binned again the next night.
- **Calendar arithmetic**: months and years add to the calendar date, clamped to the
  month's last day (31 January + 1 month = 28 or 29 February).
- **Done when**: tests for each "counted from", the clamping, category inheritance and
  the explicit override, the switch being off, a protected document skipped, the
  restored-then-not-rebinned case, and locked → nothing done.

### L3 — built 2026-12-03

As planned above, with these details:

- **Code**: `document/retention.ts`. The disposal date is computed each time
  (`planOf`), never stored; `addPeriod` adds calendar months clamped to the month's
  end, then days. Dates on the paper are YYYY-MM-DD; "archived" and "added" count
  from the server's local date of that moment.
- **Per document**: `document_lifecycle.retention` keep / category / delete, with
  `retention_from` and months or days, or `dispose_on` for a chosen date. Set
  through the document's PATCH (`retention`, `retentionFrom`, `retentionMonths`,
  `retentionDays`, `disposeOn`), which needs the right to DELETE in the library.
  The detail answers `retention` = {mode, source, rule, disposeDate, missing,
  protected}.
- **Per category**: `document_category_retention` in the main database (counted
  from expiry, archive, paper or added; no fixed date). `PUT …/document-categories/
  :id/retention`, and `POST …/retention/preview` for {documents, earliest, dueNow}
  before saving (423 while locked).
- **The switch**: app setting `documents.auto_disposal`, off; on the bin settings
  route (`autoDisposal`). The web asks before turning it on.
- **The run**: `runRetention()` in the Document lifecycle job and after unlock,
  before the bin purge. Checks each candidate again, skips protected documents,
  bins with reason "retention" and no actor. Restoring it sets Keep forever (L2).
- **Status**: "scheduled" = sent to the bin by a rule within 30 days, or due now.
- **Advance notice** (built 2026-12-03): `sendDisposalNotices()` in the nightly
  run, after `runRetention`, under the same Notifications switch and only with
  automatic deletion on: whoever may delete in a library is emailed the count of
  its documents a rule bins within 14 days and the first date, never a title.
  Told once per document, person and date (`document_disposal_notices`, documents
  database).

### Not in this plan

Deletion approval; per-person retention; legal-hold workflows; a client-side
"vault" provider (section 2.3 "The vault, later").

## Built: the OCR badge opens the text (owner, 2026-12-13)

Built 2026-12-13: the badge is a toggle for everyone (`aria-pressed`, titled
*OCR: Available. Show the text* / *Show the page*); **Read the text again** is a
compact button for editors above the text view and beside **Show text** on the
File tab. A failed read opens the text view with the failure line under that
button.

On a document's page, the **OCR** badge beside the title reads the text again
when clicked (`DocumentView.tsx`, `readAgain()`), for anyone who may edit. That
is the wrong way round: someone wanting to see what was read starts a new read
instead, and loses the text shown while it waits.

- **The badge opens the text.** Clicking it shows the read text in place of the
  page (what **Show the text** on the File tab does today), for everyone who can
  open the document, editors or not. Clicking again goes back to the page. The
  badge still says how reading went (read, waiting, failed).
- **Reading again is its own button**, **Read the text again**, only for people
  who may edit: on the text view, and on the File tab's Text pane beside
  **Show the text**. It asks nothing (reading again changes no one's edits),
  and says *Reading the text again…* while it waits, as now.
- A document whose reading **failed** opens the text view with the failure
  message and **Read the text again** in it, so the way to retry stays one click
  away.
