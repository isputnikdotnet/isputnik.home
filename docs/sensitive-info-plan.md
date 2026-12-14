# Sensitive information plan

*2026-12-12. Status: P1–P3 built (P3 on 2026-12-13, see Built at the end). Owner's decisions below; one question still open.*

## Decisions (owner, 2026-12-12)

| Question | Decision |
|---|---|
| On by default? | **On.** It runs only on this server, and it only suggests. The feature rows under Documents and Gallery can switch it off. |
| Sharing | **Warn only.** A `checked` finding asks before sharing, and **Share anyway** always works. Nothing is ever refused. |
| Who may dismiss | **Anyone who can edit the item** may mark it "Not sensitive". |

A passport photographed for a form, a bank card snapped to read its number, a
scan of a medical letter: such papers end up among ordinary photos, or in a
Standard document library that anyone with access to the share can read. This
plan lets the app notice them and offer a safer place: an encrypted document
library, or not sharing them at all.

## What it is, and what it is not

- **It suggests; it never acts.** It shows a badge and an offer ("Move to an
  encrypted library", "Send to Documents"). Nothing is moved, hidden, locked or
  deleted unless a person says so.
- **No warning does not mean safe.** A detector misses things. Nothing in the UI
  says "no sensitive information found" or marks an item as checked and clean.
  The wording is always *looks like*.
- **Everything stays on this server.** Text and pictures are read by the faces
  container, which already does OCR and scene search. No cloud service, no
  new model download for phase 1.
- **It is about the household's own files.** It is not data-loss prevention, not
  a scanner for other people's leaks, and not a compliance tool.

## What already exists

| Piece | Where | Used for |
|---|---|---|
| OCR text of every document page | `library/document/text/` (search index in the documents database) | phase 1: pattern and keyword checks |
| Category keywords, whole-word matching over a document's text | `library/document/keywords.ts` | phase 1: the keyword half, same matching rules |
| Encrypted document libraries (E1–E4) | `library/document/sealed/`, `docs/documents-plan.md` §2.3 | the "safer place" a document is offered |
| A SigLIP vector per described photo | `library/gallery/scene/` (`vectors.ts`, `search.ts`) | phase 2: finding candidate photos cheaply |
| Text → vector, image → vector, OCR | the faces container (`isputnik.faces`) | phases 1 and 2 |
| Send to Documents from Gallery (4.107) | `library/document/from-gallery.ts` | phase 2: the way out of Gallery |
| Share links and album shares | `library/shared/shares/`, `share-access.ts` | phase 3: the warning before sharing |
| Scheduled jobs, `registerScheduledJobs` (4.108) | `modules/maintenance/jobs-catalog.ts` | checking what is already there |

## What it looks for

Each finding is a **kind**, never a value. The stored record says "payment card",
not the card number: a table of found numbers would be the most sensitive thing
in the database.

| Kind | Hard signal (checked) | Soft signal (hint only) |
|---|---|---|
| `identity` — passport, ID card, driving licence, birth certificate | Passport machine-readable zone: two or three lines of `<`-filled text with ICAO 9303 check digits | паспорт, passport, удостоверение, driving licence, date of birth beside a photo |
| `payment_card` | 13–19 digits in groups that pass the Luhn check | CVV, CVC, valid thru, срок действия |
| `bank` — account and transfer details | IBAN (mod-97 check); Russian account number with its БИК (key digit check) | р/с, к/с, БИК, SWIFT, routing number |
| `tax_social` — national numbers | US SSN (format and excluded ranges); ИНН (10/12 digits, check digits); СНИЛС (check number) | ИНН, СНИЛС, SSN, social security |
| `medical` | none | diagnosis, диагноз, анализ, prescription, рецепт, a clinic's letterhead words |
| `secret` — passwords, PINs, recovery codes | none | password, пароль, PIN, recovery codes, seed phrase |

**Hard** signals need the checksum to pass, so false alarms are rare: a string of
16 random digits passes Luhn one time in ten, and a passport's zone has five
check digits. **Soft** signals are words, so they are only enough for a
low-key hint, and a document needs two different soft words (or one hard
signal) before it is flagged. The keyword lists are English and Russian, the two
languages OCR reads, and live beside the category keywords so the admin can add
to them.

A finding has a **confidence**: `checked` (a hard signal passed its check) or
`likely` (soft signals only). The UI shows both. Only `checked` findings trigger
the sharing warning in phase 3.

## Where the findings live, and who sees them

- **Documents:** in the documents database, beside the text it came from.
  Encrypted with the rest, and absent while documents are locked. A finding
  about an encrypted library's paper is still recorded (it feeds the sharing
  warning) but never offers a move.
- **Gallery:** in the main database, one row per photo: `(item_id, kind,
  confidence, detector_version, dismissed)`. No text, no snippet.
- **A finding is seen only by people who can already open the item.** It is
  never counted on a page that includes items the person cannot open, never
  shown in search results to someone without access, and never sent to guests.
- **"Not sensitive"** on an item dismisses its findings for good, until the
  detector version changes the kinds it knows. Dismissing is per item, and any
  person who can edit the item may do it (owner, 2026-12-12).
- **Backups:** the findings follow their database: in the main backup for
  Gallery, in the documents database for Documents. A personal document
  library's text is kept out of backups (documents plan), and so are its findings.

## Phases

### P1 — Documents (text already read)

1. A detector module, `library/document/sensitive.ts`: patterns and checksums,
   keyword lists, `detect(text) → findings`. Pure functions with golden tests
   (a real-format passport zone, valid and invalid cards, IBANs, ИНН/СНИЛС,
   look-alikes that must not pass).
2. It runs where the text pass finishes (`text/scanner.ts`), and when a paper is
   filed from the tray, which is where category keywords already run.
3. **In a Standard library** a flagged document shows a badge on its card and
   viewer, plus "Looks like an identity document. Encrypted libraries keep papers
   like this sealed on disk. **Move to an encrypted library**". That uses the
   existing move (`move.ts`), and the badge says which library it would go to.
   The move seals the file and deletes the plain original from the Standard
   library's folder, so it goes through a `ConfirmDialog` that says so.
4. **A filter**, *Possibly sensitive*, in the Documents toolbar's Filter, with a
   count per kind.
5. **A scheduled job**, *Check documents for sensitive information*, weekly and
   on. It runs the detector over documents whose `detector_version` is older,
   so existing papers are covered once and a new pattern reaches them all.
6. On Applications › Documents › Overview, a card says how many papers in
   Standard libraries look sensitive, linking to the filter.

Done when a passport scan dropped into a Standard library shows the badge and
moves to an encrypted library in two clicks, and dismissing it keeps it quiet.

**Built 2026-12-12** (not released), with these differences from the list above:
the pure detector is `library/shared/sensitive.ts` (Gallery will share it), and
`library/document/sensitive.ts` runs it and keeps findings in the documents
database (`document_sensitive`, `document_sensitive_checked`). The viewer's
**Move to an encrypted library** opens the existing `MoveDocuments` dialog, which
already picks an encrypted library and says the plain original is deleted, so the
badge does not name a library. The filter is called *Looks sensitive*. The
Overview has a Features row, **Notice sensitive papers**, with the on/off switch
and a link to the filter, but no count; the Documents page itself shows the count
("2 papers look sensitive…", **Show them**). The job is **Check documents for
sensitive papers**.

### P2 — Gallery (photos of paper)

Scene search's own notes (`scene/search.ts`) say SigLIP scores are low and
noisy: no single score floor separates "there" from "not there". So a phrase
alone ("a photo of a passport") cannot flag a photo. Two steps instead:

1. **Candidates from vectors.** A small set of reference vectors per kind: the
   vectors of a few invented sample photos of a passport, a card, a printed form,
   made once and shipped with the app, plus phrase vectors. A photo is a
   candidate when it is closer to a kind's references than to a set of ordinary
   photos (beach, people, food) by a margin. Rank-based, not floor-based. Cheap:
   every described photo already has its vector, and no engine call is needed.
2. **Confirmation by OCR.** Only candidates are sent to the faces container's
   `document/read`, and the P1 detector runs over that text. A candidate whose
   text gives a `checked` or `likely` finding is flagged. One whose text gives
   nothing is not flagged (a photo of a card's back may slip through, which is
   acceptable).
3. **What the person sees:** a badge in the lightbox and on the photo's card,
   "Looks like an identity document. Photos of papers are safer in an encrypted
   document library. **Send to Documents**" (the 4.107 flow, which already moves
   the photo to Gallery's Recycle Bin). Plus a *Possibly sensitive* facet in
   Gallery's Filter, for reviewing the whole timeline once.
4. **A scheduled job** under Gallery, *Check photos for sensitive information*,
   that walks photos with a vector and an old `detector_version`. Like the face
   scan, it runs after the nightly library scan, and only while scene search is on.

Needs the faces container (scene search and OCR). Without it, P2 is off and its
switch says why.

Done when a phone photo of a passport is flagged within a night of arriving,
and the month's ordinary photos (the demo set) give no flags at all.

**Built 2026-12-13** (not released), with these differences from the list above:
the candidates come from phrase vectors only — fourteen paper phrases against
fourteen ordinary ones (`gallery/sensitive/check.ts`) — with no sample photos
shipped. Findings live in `gallery_sensitive` and `gallery_sensitive_checked`
(main database). The tile shows a small shield; the lightbox's Details carry the
notice with **Send to Documents** (only for people who sort scans, as the
selection's button) and **Not sensitive**. The filter is *Looks sensitive*. The
job is **Check photos for sensitive papers**, daily at 06:30, at most 300 photos
read and one hour a run. The Overview row is **Notice photos of sensitive
papers**.

**Tuned 2026-12-13** against isputnik.faces 0.3.0 on the demo set (319 ordinary
photos; 11 papers: the DocumentsTest scans and photos plus a made-up passport, bank
card and bank letter photographed on a table). Margin **0.02**: every paper scored
0.040 or more, and 18 of the 319 ordinary photos (6%) are read, most of them phone
pictures of screens and pages. None of 120 ordinary photos read was flagged, so the
"done when" holds: the passport is flagged (identity, checked), the demo photos give
no flags. Four test papers were read correctly but not flagged — the insurance card,
the work certificate, the vaccination record and the bank statement — each matching
one word of its kind where the detector wants two. Detector version 2 (owner,
2026-12-13) adds statement words to *bank* and vaccination, clinic and hospital
words to *medical*, in English and Russian, so the statement and the vaccination
record are now caught; the two-word rule stays. The insurance card and the work
certificate fit none of the six kinds and stay unflagged until a kind is added for
them (still open, above). The new version makes Documents' weekly check read every
document again.

Detector version 3 (owner, 2026-12-13) after two false "bank card" flags: an
account number copied from a website, and a TurboTax 1040 whose PDF text runs the
form's boxes together — while the SSN on that return was not found. A card number
now needs an issuer's prefix at its length (Visa, Mastercard, Amex, Discover, Mir,
JCB, UnionPay), a grouped one must stand on its own rather than be a slice of a
longer row of numbers, and an unbroken run counts only within 100 characters after
card words. An SSN is found with any dash, and spaced (`123 45 6789`) or as nine
digits only right after its label; ITINs count too. The weekly check reads every
document again.

### Detector v4 — which paper it is (2026-12-13)

The owner saw a W-2, a birth certificate, a passport and a driver's license
flagged under the wrong kind, or not at all, while their titles were plain in the
text. Three causes: a W-2 whose SSN is masked had only one tax word; "driver's
license" reads "driver s license" once punctuation goes, which no word matched,
and "certificate of birth" was not a word at all; and the kinds came out in a
fixed order, so a birth certificate that mentions a hospital could lead with
"medical".

- **Papers** (`PAPERS` in `shared/sensitive.ts`): passport, ID card, driver's
  license, birth certificate, Social Security card, W-2, 1099, tax return,
  2-НДФЛ, СНИЛС, ИНН certificate. Named by a TITLE phrase plus one SUPPORTING
  word of such a paper (a letter that mentions "birth certificate" is not one),
  or for passports and ID cards by their machine-readable lines. The paper's
  kind is added (likely) if the words had not found it, and goes FIRST.
- Stored in `document_sensitive_paper` (documents database, one per document);
  the web says "Looks like a W-2". Photos get the better detection, not yet the
  paper's name (their findings have no place for it).
- **The household's own phrases** (owner's ask): `documents.sensitive_phrases`
  in app_settings, edited on Applications › Documents › Overview. Each names a
  paper by itself, like a category keyword. A change re-checks every document.
  The built-in rules themselves are not editable: they are tuned and tested, and
  a wrong edit would quietly flag or miss every paper.
- "&" is dropped with punctuation, so "Wage & Tax Statement" is matched as
  "wage tax statement" too.

### P3 — Before sharing

When someone creates a share link, adds to a shared album, or sends to someone,
and a chosen item has a `checked` finding:

- A `ConfirmDialog` before anything is shared: *Share "IMG_2041"?* "It looks
  like a passport. Anyone with the link can see it." The confirm label is
  **Share anyway**. A `likely` finding does not ask: asking too often teaches
  people to click through.
- Several items: one dialog naming how many and of what kinds, with a link to
  see them.
- Guests and outside access never see the finding itself.

It never blocks: warn only (owner, 2026-12-12).

## Settings

Applications › Documents and › Gallery each get one feature row, **Sensitive
information** (on/off, **on** to start with), with the shared kinds list on a page under it. The kinds
can be switched one by one, and the keyword lists extended. Search terms go in
`features/control/search-index.ts`. No container settings.

## What it will not do

- It will not read photos that scene search has not described, or call any
  outside service.
- It will not keep the found values, snippets or page positions.
- It will not encrypt anything by itself, or hide a photo from the timeline.
- It does not try to find faces of children, nudity or location secrets. Those
  are different questions with different answers, and they are not in scope.

## Risks

- **False alarms train people to ignore it.** Mitigations: the two-signal rule
  for soft words, `likely` never interrupting sharing, and "Not sensitive"
  sticking.
- **Misses look like approval.** The UI never says "checked, nothing found".
- **The findings table is itself a map of where the papers are.** Mitigations:
  kinds only, the same access as the item, and documents' findings sealed with
  documents.
- **OCR load in P2.** Only candidates are read, one at a time, through the
  existing queue. The job's report says how many were read.

## Still open

1. **Kinds:** are the six above right for the family? Anything to add, such as
   vehicle documents, property deeds or insurance policies? Until the owner says,
   the six above are built.

Answered 2026-12-12: on by default, warn only, any editor can dismiss (see Decisions).

## Built: P3 (2026-12-13)

- `POST /api/library/gallery/sensitive/before-share` `{itemIds?, albumId?, intoAlbumId?}`
  → `{count, kinds[{kind,count}], shared}`: checked findings only, not dismissed,
  only photos the asker can open in Gallery; nothing while the check is off; with
  `intoAlbumId`, nothing unless that album has a live link or a person share.
- One hook, `features/share/useShareWarning.tsx` (`confirmShare` + `shareWarning`),
  asked by: the selection's Share (link and people), the send sheet for one photo
  or an album (link and people), Add to album, and the album's Add photos picker
  (`PhotoPicker.beforeAdd`). A failed question shares without asking.
- The dialog has no "see them" link: Gallery has no address for its filter. Not
  done: stories that hold sensitive photos, and documents (they are shared only
  inside the family, by access, not by link).
