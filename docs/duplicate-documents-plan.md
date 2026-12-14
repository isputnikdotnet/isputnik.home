# Duplicate documents: one paper, kept once

*2026-12-13. Status: DD1, DD2 and DD3 built 2026-12-13 ("build all", owner). The questions at the end were taken as proposed; see Built.*

The owner asked what a duplicate-documents utility would be worth, and then for
this plan.

## Why

Papers end up twice more often than people think:

- the same statement or bill **downloaded twice**;
- a letter **scanned twice**, or once by the scanner and once by a phone;
- a PDF dropped in the **To file** tray and also copied into a library folder;
- the same paper kept in **two libraries** "to be safe";
- a photo of a paper moved from Gallery (`from-gallery.ts`) when a scan of it
  was already there.

With photos a duplicate costs disk space. With papers it costs more:

- a search finds two, and nobody knows which is the real one;
- one copy is tagged, filed in a category, given a note or an expiry reminder,
  and the other is not, so whoever opens the wrong one misses it;
- a sensitive paper counts twice in the notice and in the admin alert;
- a copy left in a plain library undoes moving the other into an encrypted one.

Today nothing notices: documents have **no content hash** (Gallery has
`gallery_details.content_hash`), so even a byte-for-byte second copy goes
unseen.

## What it is

A **Possible duplicates** notice and filter in Documents, beside *Looks
sensitive*. It is not Gallery's duplicate cleanup: that one is built around jobs,
keeper folders and near-match searches across tens of thousands of photos. A
family has hundreds or a few thousand papers, so every paper can be compared
with every other in well under a second.

- **Where:** a notice at the top of Documents ("3 papers may be kept twice ·
  Show them"), a *Possible duplicates* facet in the filter, and a line on a
  paper's own page ("Also kept as *Bank statement March* in Family papers").
- **A pair** opens side by side: both pages, then title, date on the paper,
  library, size, pages, added on, category, tags, correspondent, note, expiry
  and reminder, protection, and whether each is in an encrypted library.
  What differs is marked.
- **Keep this one** sends the other copy to the Bin (`bin.ts`), so it can be
  undone for as long as the Bin keeps it. Before that, what someone added to
  the copy that goes is **carried over** to the one that stays (below), and
  what was carried is listed in the confirmation.
- **Not duplicates** remembers the pair and does not ask again, unless one of
  the files changes.
- **More than two:** a group of three or more opens as one, with one paper
  chosen to keep.

## How duplicates are found

Three levels, the surest first. Each says how sure it is, and the words follow
it: *the same file*, *the same text*, *may be the same paper*.

### 1. The same file

- A SHA-256 of the file, taken when the scanner reads it (new or changed size or
  modification time), stored in `document_items.content_hash`. One new column,
  so a migration; existing papers are hashed by a one-time background pass,
  one file at a time.
- **Encrypted libraries:** the hash is of the plain file, taken when the paper is
  read before sealing, and kept in the documents database, which is encrypted
  at rest like the rest of it. It says only that two files are equal, never what
  is in them. A sealed paper and its plain twin in another library are found
  this way, which is the case that matters most (the plain copy should go).
- Two files with the same hash are the same paper, full stop. No threshold.

### 2. The same text

Two scans of one paper never share a byte, but the text read from them (the
PDF's own text or the OCR, `document_text`) is nearly the same.

- **Fingerprint:** the text folded (case, accents, punctuation, white space),
  cut into overlapping runs of five words, reduced to a MinHash of 64 numbers.
  Kept in a new table `document_fingerprints (item_id, text_version, minhash
  BLOB, words INTEGER, numbers BLOB)` in the documents database; rebuilt when the
  text is read again.
- **Compared:** every pair of papers a person can see, estimated overlap of their
  word runs. At a few thousand papers that is a few million comparisons of 64
  numbers, done in memory, in well under a second; no index needed.
- **The trap: papers of the same kind.** Twelve monthly statements from one bank
  share almost all their words; only the dates and amounts differ. So a text
  match must ALSO match on the **numbers**: the set of numbers and dates in each
  text (amounts, account and reference numbers, dates) must overlap almost
  entirely. Statements of different months fail that, two scans of one
  statement pass it. A date on the paper set by a person that differs between
  the two also rules a pair out.
- **Too little text** (under ~40 words: a receipt, a blank back page, a
  photo with no text read) is never matched on text; only on the file.
- Proposed bars: **same text** at ≥ 0.9 word overlap and ≥ 0.9 number overlap;
  **may be the same paper** at ≥ 0.75 and ≥ 0.8. To be tuned on the owner's own
  papers before release, as the sensitive detector was.

### 3. The same paper in another form

A phone photo and a PDF scan of one letter are level 2 with the lower bar: the
OCR of a photo is rougher. They are shown as *may be the same paper*, and never
suggested for keeping without a person looking.

### Not matched

- A paper and its **back side** or a second page scanned on its own: they are
  parts, not copies. Out of scope (see below).
- Different **versions** of a paper (a contract and its signed copy): their text
  is the same but they are not the same paper. They will show as *may be the
  same*; **Not duplicates** is the answer, and it is remembered.

## Carried over when a copy goes

The one kept gets, from the one that goes, whatever it does not already have:

| What | Rule |
|---|---|
| Tags | the union |
| Category, correspondent | taken only when the kept copy has none |
| Date on the paper, valid until | taken only when the kept copy has none; if both have one and they differ, the confirmation asks which |
| Note | appended, with "From the other copy:" |
| Expiry reminder | taken when the kept copy has none; recipients merged when both have one |
| Title | the kept copy's, unless it was never named by a person and the other was |
| Protection from deletion | if the copy that goes is protected, it cannot go: the confirmation says so and offers to keep that one instead |
| Archived | the kept copy stays as it is |
| "Not sensitive" mark | carried over, since it was a person's decision about the same paper |

Nothing is carried silently: the confirmation lists it ("Tags *tax 2025*, the
note and the reminder to Dad move to the copy you keep").

## Who sees what

- A pair is shown only to someone who can **open both** papers. A paper in a
  library you cannot open is never named, not even as "a copy elsewhere".
- **Keep this one** needs the right to delete the copy that goes (the same check
  as the Bin) and to edit the one that stays (for what is carried over).
- **Not duplicates** is shared: one person's answer counts for everyone who can
  see the pair, and Activity says who.
- Across an encrypted and a plain library, the plain copy is the one suggested
  to go, and the side-by-side view says why.
- The tray: a paper arriving in the To file tray that matches one already filed
  says so in the tray ("Already filed as … in …", for those who can open it),
  and **Discard** is offered beside **File**.

## Phases

1. **DD1, the same file.** The hash column and migration, hashing in the
   scanner, the one-time pass, the notice and the filter, the side-by-side view,
   **Keep this one** with everything carried over, **Not duplicates**, and the
   line on a paper's page. This phase alone finds downloaded-twice and
   copied-twice papers.
2. **DD2, the same text.** Fingerprints, the number check, both bars, groups of
   three or more; tuning on real papers before release.
3. **DD3, the tray and the admin alert.** "Already filed" in the To file tray;
   a daily Info admin alert ("12 papers may be kept twice"), counts only, each
   admin seeing only libraries they may open, like the sensitive-findings alert.

## Not in this plan

- Photos: Gallery has its own duplicate cleanup.
- Joining a paper's parts (front and back, pages scanned one by one) into one
  document.
- Finding duplicates across ebooks, audiobooks or videos.
- Deleting without the Bin. Every removal here goes through it.

## Questions for the owner

1. Should a pair found by **the same file** be cleaned up in one go ("Keep the
   copy in the encrypted library, for all 14 pairs"), or always one pair at a
   time? Proposed: one go for *the same file* only, with the list shown first.
2. Is the admin alert in DD3 wanted, or is the notice in Documents enough?
3. When both copies have a different date on the paper, ask (proposed), or keep
   the kept copy's without asking?

## Built (2026-12-13)

All three phases, in `modules/library/document/duplicates/`:

- `fingerprint.ts`: pure. Folded words, five-word runs, a 64-number MinHash,
  numbers as their digits (two or more), and 16 bands of 4 to find candidate pairs
  without comparing every pair. Bars as proposed: same text at 0.9/0.9, maybe at
  0.75/0.8, at least 40 words. Not yet tuned on the owner's own papers.
- `store.ts`: the documents database gains `document_hashes`,
  `document_fingerprints`, `document_duplicate_dismissed` and
  `document_duplicate_seen`, all new tables, so no migration and no change to
  `document_items`. Hashes are taken by a background pass (20 s after start,
  every 5 minutes, after an unlock, and when the page is opened), plain files
  streamed, sealed ones read through their key. A fingerprint is made in
  `storeDocumentPages`, and papers read before this are caught up from their
  stored text. Pairs are worked out over everything in memory and kept a minute
  or until something changes; who sees what is decided per request.
- `routes.ts`: the list, preview, keep, keep-same-files and dismiss. The catalog
  gains a `duplicates` filter and facet, a paper's detail its `copies`.
- `alert.ts`: `duplicatesFound`, daily after 07:00, info, counts only, each
  admin seeing the groups whose every library they can open.
- Tray: `alreadyFiled` on each waiting paper, by hash.

The questions, answered as proposed: one go only for the same file; the alert is
built (mutable on the Alerts page); differing dates are asked about.

## Tuned on real papers (2026-12-14, 4.118.0)

The owner's 95 papers showed what the text bars miss: two phone photos of one
driver's license (5-word runs 0.23 alike, single words 0.62, numbers 0.93) and a
check (22 words, under MIN_WORDS; numbers 1.0). A photo's misreadings break up
the runs; its numbers survive. Added: a MinHash of the words one by one (stored
after the runs' in the same blob, fingerprints made again from the stored text),
and **the same numbers** - at least 3 shared, 0.85 of them, and 0.5 of the words
in any order - as "maybe". Candidates come from an index of numbers, not counting
one on more than a tenth of the papers. On the owner's library it flags nothing
else: the closest other pairs share 0.63 of their numbers.

Tried and dropped: comparing first-page pictures. Yearly tax forms of one
template are as alike as two copies (dHash distance 2 of 256).
