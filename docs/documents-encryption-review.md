# Documents encryption — review pack

For someone outside the project who has agreed to review how iSputnik encrypts a
household's documents. Written 2026-12-02 against branch `preview/scene-search`
(commit `ada554bd` or later). Documents is not released until this review has
happened ([documents-plan.md](documents-plan.md), section 2.3).

**What we ask for.** Read the format and the key handling, and tell us what is
wrong, weak or misleading — in the construction, in how the code implements it,
or in what we claim about it. Plain notes are fine. We expect half a day to a day.

**What iSputnik is.** A self-hosted family media server (Node 26, Fastify, SQLite)
that runs as one Docker container on a home NAS, usually Unraid. Documents is its
library for papers — passports, tax returns, contracts — read by OCR so they can
be searched. One household, a handful of members, one or two administrators.

---

## 1. Scope

**In scope**

1. The sealed file format (`.isdoc`): chunked AES-256-GCM, header binding, nonces.
2. The key hierarchy: passphrase → Argon2id, recovery key → HKDF, the documents
   key, library keys, per-write file keys, and how each is wrapped and stored.
3. The documents database: SQLCipher 4 page encryption with a raw key from HKDF.
4. Locking and unlocking: what is in memory when, what Lock now drops, the
   optional "unlock by itself" key file.
5. Replacing the documents key after a suspected leak, and what an interruption
   leaves.
6. The standalone recovery tool, which reads the format with no code shared with
   the app.
7. Whether the guarantees and limits we state (section 3 below, and the format
   spec) are true and fairly worded.

**Out of scope** (unless something here undermines the above)

- The web app's own authentication, sessions and permissions.
- The OCR engine container's internals.
- "Standard" document libraries, which are not encrypted by the app at all.
- The future browser-side "vault" kind, which does not exist yet.

---

## 2. Threat model, short

The full list is section 2.1 of the plan. What encryption is for:

- **Protects against:** a drive taken out of the server, a copied appdata or
  library folder, a leaked or stolen backup. Each should show ciphertext only.
- **Does not protect against:** anyone with a shell on the host while documents
  are unlocked. A running, unlocked server and its administrator are trusted. The
  app says this in the same words where an encrypted library is created.
- **Still visible in ciphertext, by design:** how many documents there are, their
  approximate sizes, and when each was written. Not their names: files on disk are
  named by a hash of an opaque id.

---

## 3. Read in this order

1. **[documents-encryption-format.md](documents-encryption-format.md)** — the
   format and keys, written to be implementable without iSputnik. Start here; it is
   the thing under review. About 220 lines, ending with known-answer test vectors
   for checking an implementation of your own.
2. **[documents-plan.md](documents-plan.md), section 2.3** — why each choice was
   made, and what was ruled out.
3. The code, smallest first:

| File | What it holds |
| --- | --- |
| `apps/server/src/modules/library/document/keys/envelope.ts` | Wrapping (AES-256-GCM, purpose as associated data), Argon2id over the passphrase, the recovery key's encoding and HKDF, `wipe()`. |
| `apps/server/src/modules/library/document/sealed/format.ts` | The `.isdoc` writer and reader: header, name block, chunks, nonces, range reads (`sealBuffer`, `sealFile`, `openSealed`). |
| `apps/server/src/modules/library/document/keys/lock.ts` | The documents key's life: set up, unlock (with the five-wrong-tries limit), Lock now, change passphrase, new recovery key, "remember on this server", key replacement and its `pending` step. |
| `apps/server/src/modules/library/document/sealed/library.ts` | Library keys, the folder's `isputnik-keys.json`, stored names, the `.incoming/` folder, the check that a sealed file is the one recorded for that document. |
| `apps/server/src/modules/library/document/sealed/upload.ts` | Sealing an upload as it streams in, so no plain copy reaches the disk. |
| `apps/server/src/db/documents-database.ts` | The separate `documents.sqlite`, attached to the app's connection as plain, encrypted, or an empty in-memory stand-in while locked; re-keying; backup snapshots. |
| `apps/server/src/modules/library/document/keys/database.ts` | Deriving the database key and opening, closing and re-keying the encrypted database on unlock, lock and replacement. |
| `apps/server/src/modules/library/document/keys/routes.ts` | The HTTP side: administrators only, home network only, rate-limited, every action logged without a secret. |
| `scripts/recover-documents.mjs` | The recovery tool: one file, Node only, no dependency on the app. |

Primitives are all from Node's `crypto` (OpenSSL underneath): AES-256-GCM,
Argon2id (`crypto.argon2`, Node 24.7+), HKDF-SHA-256, SHA-256, `randomBytes`. The
database cipher is SQLCipher 4 through `better-sqlite3-multiple-ciphers` 13.2.

---

## 4. What we claim, and where it is tested

All tests are in `apps/server/test/`.

| Claim | Test |
| --- | --- |
| A flipped bit, swapped chunks, a dropped or repeated chunk, a cut at or inside a chunk, bytes added, a changed header field, a changed name block, a chunk from another write of the same document, and another file's header on this body are all refused. | `document-sealed-format.test.ts`, "a sealed file that was altered" (one case each) |
| A truncated file is refused before any byte is handed out, whatever range is asked for. | same file, "refuses the cut before any byte is given out" |
| A wrong key fails the same way as any other damage. | same file, "refuses the wrong key, saying no more than…" |
| The same document is never written the same way twice. | same file, "never writes the same document the same way twice" |
| Nothing of the document or its name is readable in a sealed file. | same file, "shows nothing of the document or its name in the file" |
| A wrapped key opens only with the right wrapping key and purpose. | `document-encryption.test.ts`, "wrapping a key" |
| Only wrapped keys are stored: never the passphrase, the recovery key or a key. | `document-encryption.test.ts`, "stores wrapped keys only" |
| A wrong passphrase or recovery key opens nothing, is logged, and five wrong tries stop further tries for ten minutes. | `document-encryption.test.ts`, "the lock" |
| Lock now ends transfers in progress and closes the database. | `document-encryption.test.ts`, "locks on request…"; `document-encrypted-library.test.ts`, "ends a transfer that is under way" |
| No plain byte of an encrypted library reaches the disk: uploads, filing from the scanner tray, page pictures, HEIC conversion. | `document-encrypted-library.test.ts`, "no plain byte on disk" and "a HEIC photo in an encrypted library" |
| The documents database on disk holds no title, name or word in the clear. | `document-database.test.ts`, "encrypts what was there, and leaves no title, name or word readable on disk" |
| A standard `sqlcipher` CLI opens a copy with the raw key and reads it. | `document-recovery-tool.test.ts`, "the documents database, opened with a standard SQLCipher tool" (required in CI on Ubuntu; skipped on Windows) |
| A library folder plus the passphrase, or plus the recovery key, is enough to get every document back without the app. | `document-recovery-tool.test.ts` |
| Key replacement changes the documents database key and wraps the unchanged library keys again; an interrupted replacement is finished by the next unlock. Library keys recovered from old copies still decrypt that library's files, including future files. | `document-key-rotation.test.ts`, `document-key-safety.test.ts`; limit explained in section 6 |
| A page picture is never shown in another document's place, though one library key opens them all. | `document-key-safety.test.ts`, "the picture of a document's first page" |
| Known-answer vectors: every derived key, the unwraps, the stored name and a two-chunk sealed file, checked by the app, again with plain Node `crypto` from the spec alone, and by the recovery tool. | `document-vectors.test.ts`; the values are in the format spec's "Test vectors" |

Run them:

```
npm run test:server -- document-
```

(Use the script; running `npx vitest` from the repository root uses the wrong
database settings. Node 24.7 or newer is needed for Argon2id.)

---

## 5. Questions we would most like answered

1. **Counter nonces under per-write keys.** Each file key is fresh random for one
   write, so the chunk counter is the nonce. The name block uses counter
   `0xFFFFFFFF` with flag `2`; chunks use their index with flag `0` or `1`. Is the
   nonce space separation sound, and is reusing one key for the name block and the
   chunks acceptable?
2. **Header binding.** H = SHA-256 of header bytes 0–89 is the associated data of
   every block. Is hashing the header (rather than passing it whole as associated
   data) fine here?
3. **The passphrase is the weak point of a stolen folder or backup.** Every
   encrypted library's `isputnik-keys.json`, and every backup, carries the
   documents key wrapped by the passphrase, so whoever holds a copy can guess
   offline. Today: Argon2id 64 MiB, 3 passes, 1 lane; a minimum of 12 characters;
   no strength check. Are these enough for a household on a modest NAS, and what
   would you add — more cost, a strength estimate, or not putting the passphrase
   wrap in the folder at all (keeping only the recovery wrap there)?
4. **The recovery key.** 256 random bits, HKDF with an empty salt and a fixed
   info string, no stretching. Is that right for a full-entropy key?
5. **The database key.** HKDF of the documents key straight into SQLCipher's raw
   key, so SQLCipher's own PBKDF2 is skipped. Any concern?
6. **"Unlock by itself".** The documents key is also wrapped by 32 random bytes in
   `documents.key` beside the database, never in a backup. The setting says a copy
   of the whole server then holds the key with the data. Is that warning complete?
7. **Key replacement.** A new key is wrapped by the old one and stored as `pending`
   before anything is re-keyed, so an interruption can be finished. Library keys and
   file keys do not change, so an attacker who already holds an old library key can
   still open files written before and after. Is that limit acceptable, and is it
   stated plainly enough?
8. **Memory.** `wipe()` zeroes key Buffers, but JavaScript strings (the passphrase
   as typed) and SQLCipher's own copies cannot be zeroed. Worth more than the
   threat model's "a running server is trusted"?
9. **What we say to users.** The format spec opens with "Not audited… treat it as
   careful engineering rather than as proven." After your review, what should it say?

---

## 6. Known gaps, and where the code differs from the plan

We would rather you hear these from us.

- **Unlocking does not ask for a fresh second factor.** The plan says it should.
  Today unlocking is for administrators, from the home network only, rate-limited,
  with the five-tries limit. The step-up prompt does not exist in the app yet.
- **OCR transport can explicitly allow HTTP.** HTTPS is accepted with normal
  certificate verification; HTTP is refused by default for all document reading.
  An administrator on the home network may trust the exact configured HTTP engine
  address in Documents › Settings › OCR connection. This permits unencrypted
  traffic, including decrypted documents; the shared secret does not encrypt it.
  No address is inferred to be on the same host. The transport is checked before
  every request and redirects are refused. Review `document/text/transport.ts`,
  `transport-routes.ts`, `engine-client.ts`, and `test/document-transport.test.ts`.
- **The name block carries less than the plan says.** The plan lists the file
  name, title, date on the paper and format; the code stores `name`, `format`,
  `sealedAt` and, for a page picture, `of`. The format spec matches the code.
- **No library-key rotation.** The plan describes rotating a library key by
  rewriting file headers. What was built instead is replacing the documents key
  (section "Replacing the documents key" of the spec); library and file keys stay.
- **The scanner's folder is plain by nature.** A scanner writes plain files over
  the network share; they stay plain there until someone files them, and are then
  sealed and the plain file deleted. Deleting does not scrub the disk underneath.
- **Not tried on a real NAS for Argon2 timing.** The cost was timed on the
  developer's PC (about 0.1 s). The app shows the measured time on its Encryption
  card, so a slow NAS will show it.

---

## 7. Trying it yourself

- **Run the app:** `npm install`, then `npm run dev` (server on :4000, web on
  :5173). Set up encryption on Control panel › Applications › Documents ›
  Settings, then add a library on Control panel › Libraries & Scanning › Add
  library, choosing Encrypted, and upload a PDF to it. The user guide
  ([users/documents.md](users/documents.md)) walks through both.
- **Look at the result:** the library folder holds `isputnik-keys.json` and
  `ab/<hash>.isdoc` files; `documents.sqlite` sits beside the main database.
- **Recover without the app:**

```
ISPUTNIK_PASSPHRASE="…" node scripts/recover-documents.mjs <library folder> <output folder>
node scripts/recover-documents.mjs --help
```

Without the variable it asks for the passphrase or the recovery key.
`ISPUTNIK_RECOVERY_KEY` works in place of the passphrase; `--database-key` also
prints the key that opens `documents.sqlite` in a SQLCipher 4 tool, and
`--pictures` also writes the first-page pictures.

---

## 8. Sending findings

Anything you would treat as exploitable: report it privately, as
[SECURITY.md](../SECURITY.md) describes. Everything else: an issue on the
repository, or a reply to whoever asked you, is fine. A rough severity on each
point (must fix before release / should fix / note) helps us decide what blocks
the release.

---

## 9. Local implementation review — 2026-12-03

Reviewed the code at `56360f6e` on `preview/scene-search`, then made the fixes
below in that worktree. This was an AI-assisted source review with regression
tests, not an independent cryptographic audit or penetration test. It does not
complete the outside-review gate in the plan.

The review followed key setup and replacement, lock/unlock, upload and download,
HEIC conversion, scanning and OCR, moves and deletion, the attached database,
backup snapshots, and standalone recovery. It also compared the guide's claims
with those paths. The OCR container's internals, browser PDF engines, real NAS
performance and physical power-loss recovery were not tested.

### Findings and changes

| Priority | Finding | Local fix and regression coverage |
| --- | --- | --- |
| High | Lock now could be undone by an already-running passphrase derivation or an unlock queued before the lock. | Each key operation records the lock generation when submitted; work from an earlier generation is cancelled and derived key buffers are cleared. `document-key-safety.test.ts` delays derivation and checks both pending and queued operations. |
| High | Async document work could continue across a lock: a converted preview could be returned, more OCR batches could be sent, uploads could finish, and a scan could write into the empty database used while locked. Standard-library downloads also continued. | Generation checks at async boundaries; upload cleanup; interrupted scans resume after unlock; both standard and encrypted streams stop. Covered by `document-encrypted-library.test.ts` and `document-database.test.ts`, including lock followed by immediate unlock. |
| High | OCR started in a standard library could finish after the document moved into an encrypted library and write a new plaintext page picture in the old thumbnail bucket. | Check that the document still belongs to the scanned library before saving results and around async thumbnail writes. Remove a newly written picture if the move or lock interrupted that write. `document-move.test.ts` moves a document during the OCR request and verifies that the late plaintext picture is absent. |
| High | Short filesystem writes could silently truncate sealed documents or recovered files. Header, sync and rename failures could leave a partial file or open descriptor behind. | Loop until all bytes are written, reject zero progress, and clean up failed sealed writes. Recovery syncs the completed output and creates it with owner-only permissions where supported. `document-sealed-format.test.ts` injects short writes and header/sync/rename failures; `document-recovery-tool.test.ts` runs recovery in a separate process with short writes. |
| Medium | The key-replacement guide, settings summary and a test title claimed that old copies could open nothing current. Library keys actually remain unchanged. | Corrected English/Russian settings text, the guide, format and plan. `document-key-rotation.test.ts` explicitly demonstrates that a previously obtained library key can decrypt a file added after documents-key replacement. Re-encryption into a new library remains necessary to replace those keys. |
| Medium | Document metadata responses did not explicitly prohibit HTTP caching. | The Documents plugin now sends `Cache-Control: private, no-store`, including catalogue and detail JSON. Covered by `document-database.test.ts`. This cannot remove copies a browser has already received. |

An apparent loss of scanned records during an early regression run was a test
fixture error: restoring every mock mid-test also removed the filesystem sandbox.
The corrected test restores only its own spy and confirms that the records survive
lock/unlock and the remaining scan completes. No database migration was needed.

### Limits that remain

- A lock stops subsequent work; it cannot retrieve bytes already delivered to a
  browser or OCR engine. An HTTP engine connection still sends plaintext when an
  administrator explicitly trusts that exact address.
- The existing second-factor, remembered-server-key, scanner-folder and
  library-key-rotation limits in section 6 remain. A running unlocked host remains
  trusted. Tests are evidence for the checked behavior, not proof of the design.
- The PDF viewer is the browser's own viewer embedded in an iframe. The iframe
  is not HTML-sandboxed; the earlier plan wording claiming that was corrected.
- At the time of this review only L1 (expiry, archive) existed. L2 (recycle bin,
  deletion protection) and L3 (retention rules) were built afterwards, on
  2026-12-03 (`document/bin.ts`, `document/retention.ts`): Delete now moves a
  document to the bin, in an encrypted library without moving or unsealing the
  file, and a retention rule bins only with automatic deletion switched on. A
  reviewer may want to look at `forgetPurged()`, which keeps a purged document
  forgotten after a backup is restored.

### Validation

- Final Documents run: `npm test --workspace apps/server -- document-` — 18
  files passed; 264 tests passed, one skipped (the Linux SQLCipher CLI check on
  Windows). This includes the regression demonstrating the key-replacement limit.
- Full web suite: 143 files, 1,337 tests passed.
- Full server run: 3,598 tests passed, three skipped, one failed. The failure was
  the unchanged `safe-fetch-address-policy.test.ts` case resolving `localhost`:
  it exceeded 15 seconds. The isolated retry failed the same way, and a standalone
  Node `dns.lookup("localhost", { all: true })` also exceeded 17 seconds. The full
  server suite is therefore **not green on this machine**. That run preceded the
  final added key-replacement-limit regression, which passed in the Documents run.
- `npm run typecheck`, `npm run lint`, `npm run check:ui` and `git diff --check`
  passed. The final added key-replacement test was also linted separately.

These review changes are on `preview/scene-search`; they have not been released.
