# Document encryption: keys and file format

What iSputnik writes when document encryption is on, described closely enough to
read it without iSputnik. The design and its reasons are in
[documents-plan.md](documents-plan.md), section 2.3. Two programs implement this
description and share no code: the app (`apps/server/src/modules/library/document/`)
and the recovery tool (`scripts/recover-documents.mjs`), which the test suite runs
against libraries the app wrote.

**Not audited.** This format has not been reviewed by anyone outside the project.
It uses standard primitives in a published construction, but until it has been
reviewed, treat it as careful engineering rather than as proven. A reviewer starts
from [documents-encryption-review.md](documents-encryption-review.md).

All primitives are from Node's `crypto`: AES-256-GCM, Argon2id, HKDF-SHA-256,
SHA-256. Integers are big-endian. Strings used as associated data or HKDF `info`
are ASCII.

## Keys

```
passphrase ──Argon2id──▶ wrapping key ─┐
recovery key ──HKDF────▶ wrapping key ─┼─▶ DOCUMENTS KEY (256 random bits)
server key file (optional) ────────────┘        │
                                                 ├─ HKDF ─▶ database key ─▶ documents.sqlite
                                                 └─ wraps ─▶ LIBRARY KEY (one per encrypted library)
                                                                   └─ wraps ─▶ FILE KEY (one per file, per write)
```

**Wrapping** a 32-byte key under a 32-byte wrapping key is AES-256-GCM:

```
wrapped = nonce(12, random) | ciphertext(32) | tag(16)        60 bytes
```

with associated data naming what is wrapped. Where stored as text it is base64.

| Wrapped | Under | Associated data |
| --- | --- | --- |
| Documents key | Key from the passphrase | `isputnik.documents/key/passphrase/v1` |
| Documents key | Key from the recovery key | `isputnik.documents/key/recovery/v1` |
| Documents key | Server key file | `isputnik.documents/key/remembered/v1` |
| New documents key, during a replacement | Old documents key | `isputnik.documents/key/rotation/v1` |
| Library key | Documents key | `isputnik.documents/library-key/v1/` + library id |
| File key | Library key | `isputnik.documents/file-key/v1/` + the file's 16-byte id |

**From the passphrase**: Argon2id over the passphrase in Unicode NFKC, UTF-8, with
the salt and cost stored beside the wrapped key (`kdf`, `memory` in KiB, `passes`,
`parallelism`, `salt` in base64), 32 bytes out. Current cost: 64 MiB, 3 passes,
1 lane.

**From the recovery key**: the key is 256 random bits shown as 52 characters of
Crockford's base32 (`0123456789ABCDEFGHJKMNPQRSTVWXYZ`) in 13 groups of four; the
256 bits are followed by four zero bits. Read it case-blind, ignoring spaces and
dashes, with `O` as `0` and `I`, `L` as `1`. The wrapping key is
HKDF-SHA-256(those 32 bytes, empty salt, info `isputnik.documents/recovery/v1`).

**The database key**: HKDF-SHA-256(documents key, empty salt, info
`isputnik.documents/database/v1`), 32 bytes.

## Where the wrapped keys are

- The main database, `app_settings` key `documents.encryption`: a JSON object with
  `passphrase` (`cost`, `wrapped`), `recovery` (`wrapped`), and, on a server told
  to unlock by itself, `remembered` (`wrapped`).
- The main database, table `document_library_keys`: each encrypted library's key,
  wrapped by the documents key.
- Each encrypted library's folder, `isputnik-keys.json`: a copy of what that folder
  needs to be opened on its own.

```json
{
  "format": "isputnik.documents/keys/v1",
  "libraryId": "…",
  "libraryKey": "<wrapped, base64>",
  "documentsKey": {
    "passphrase": { "cost": { "kdf": "argon2id", "memory": 65536, "passes": 3, "parallelism": 1, "salt": "<base64>" }, "wrapped": "<base64>" },
    "recovery": { "wrapped": "<base64>" }
  }
}
```

The server key file (`documents.key`, beside the main database) holds 32 random
bytes in base64. It exists only when "unlock by itself" is on and is never put in a
backup.

## An encrypted library's folder

```
isputnik-keys.json
ab/abcdef0123….isdoc          a document
ab/abcdef0123….cover.isdoc    the picture of its first page (JPEG)
.incoming/                    sealed files that have not been given a place yet
```

A file's name is the first 32 hex characters of
SHA-256(`isputnik.documents/stored-name/` + the document's id), under a folder
named by its first two characters. The name says nothing about the document.

## A sealed file (`.isdoc`), format 1

```
offset  size
0       8     magic: 49 53 50 44 4F 43 00 01   ("ISPDOC", 0x00, 0x01)
8       1     format version: 1
9       1     chunk size as a power of two: 16 (64 KiB)
10      16    file id, random
26      60    file key, wrapped by the library key (associated data above)
86      4     M = length of the sealed name block, including its tag
90      M     name block
90+M    …     chunks
```

Let **H** = SHA-256 of bytes 0–89. H is the associated data of the name block and
of every chunk, so no part of the header can be changed without every decryption
failing.

**Nonces** are 12 bytes: seven zero bytes, a 32-bit counter, one flag byte.

- **Name block**: AES-256-GCM(file key), nonce counter `0xFFFFFFFF` flag `2`,
  associated data H. Plaintext is a UTF-8 JSON object: `name` (the file name the
  document was added with), `format` (`pdf`, `jpeg`, `png`, `tiff`, `heic`, or
  `cover`), `sealedAt` (ISO time), and on a page picture `of`: the id of the
  document it is the picture of, which the app checks before showing it (the
  library's key opens every file of the library, so the place a file lies in
  proves nothing).
- **Chunk *i*** (from 0): AES-256-GCM(file key), nonce counter *i*, flag `1` for
  the last chunk and `0` for every other, associated data H. Each chunk on disk is
  ciphertext followed by its 16-byte tag. Every chunk but the last holds exactly
  65,536 bytes of the document; the last holds the rest, and an empty document is
  one empty last chunk.

A file key is used for one write of one file and never again, which is what makes a
counter a safe nonce.

To read: let B = file size − (90 + M) and S = 65,536 + 16. The number of chunks is
⌈B / S⌉; it must be at least one and the last chunk at least 16 bytes. The
document's length is B − 16 × chunks. A reader must refuse a file whose last chunk
does not authenticate with flag `1`: that is how a file cut short at a chunk
boundary, or with bytes added, is caught. The app authenticates the last chunk
when it opens a file, before giving out any byte.

What this construction guarantees, each of which the test suite checks: a flipped
bit, swapped chunks, a dropped or repeated chunk, a cut at or inside a chunk, a
changed header field, a changed name block, a chunk from another write of the same
document, and another file's header on this body are all refused.

The app also records each document's file id in its database and refuses a sealed
file of the same library found in another document's place. A reader working from
the folder alone has no such record and takes each file as it finds it.

## The documents database

`documents.sqlite`, beside the main database: titles, file names, dates, the text
of every page and its full-text index, categories and tags, for every document
library. Once encryption is set up it is encrypted page by page as SQLCipher 4
does it, with the database key given as a raw key (no passphrase stretching). A
SQLCipher 4 tool should open a copy given that raw key (`x'…'`). The app's
driver is `better-sqlite3-multiple-ciphers` (cipher `sqlcipher`, `legacy = 4`).
The test suite checks the promise with the standard `sqlcipher` command
(Ubuntu's package, installed in the CI test job, where the check is required):
it opens a copy with `PRAGMA key = "x'…'";`, reads the titles and searches the
text (`apps/server/test/document-recovery-tool.test.ts`). On Windows, which has
no standard build, that check is skipped.

The recovery tool prints the database key with `--database-key`.

## Replacing the documents key

A new documents key is made; the old key wraps it (purpose `…/key/rotation/v1`)
and that wrap is stored as `pending` in the settings, with the new passphrase and
recovery wraps, **before** anything is re-keyed. Then the database is re-keyed and
each library key re-wrapped, each step first checking whether it is already under
the new key, and the settings are rewritten without `pending`. An interruption
leaves `pending` in place; the next unlock opens the old key, unwraps the new one
with it, and finishes.

Library keys and file keys do not change in a replacement.
