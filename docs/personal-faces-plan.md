# Faces and private names in personal libraries — plan

Status: **agreed with the owner 2026-12-11** (approach D, with private names). **F1 built 2026-12-11**
(see "F1 as built"); **F2 built 2026-12-11** (see "F2 as built"); **F3 written 2026-12-11**. F1–F3 ship
together.
Amends [photo-sync-plan.md](photo-sync-plan.md) decision 5. Companion to
[people-sharing-plan.md](people-sharing-plan.md), [face-engine-plan.md](face-engine-plan.md) and
[library-ownership-duplicates-plan.md](library-ownership-duplicates-plan.md). As in the other plans,
decisions are recorded so they need not be argued again.

## Why

A personal library is never scanned for faces (photo-sync-plan.md, decision 5;
`faceRecognitionEnabledForLibrary`, `enqueueFaceScanBatches`, `enabledFaceLibraryIds`). That was the
safe answer while People was one list the whole family shares. The cost: a member's own phone
photos — the photos fullest of family — never show under the people in them. Today the only way to
get faces is to convert the library to Private or Public (library-ownership-duplicates-plan.md,
part 1), which gives up the "mine alone" library.

## The design in one rule

**Sharing a photo shares that photo. Publishing a name is a separate, deliberate act.**

- **One person record.** A person has an optional **family name** and, for each member, an optional
  **private name**. Photo access and naming are separate questions.
- **Shared libraries.** Recognition groups photos of the same person. Members who may edit People
  can give the family name; seeing photos alone does not let anyone rename people. The family name
  shows wherever someone can see photos of that person. Everyone sees only the photos they can open
  (or that are shared with them by person), so your "Mom" page includes your personal photos and
  another member's does not.
- **Your personal library.** Naming someone from your own photos defaults to **"My name for this
  person"**: only you see it. **"Set family name"** is a separate choice, offered only if you may
  edit People. A private name never becomes the family name by itself.

| Person | What you see | What others see |
|---|---|---|
| Family name "Anna", your private name "Mom" | Mom | Anna |
| Your private name "Alex from work", no family name | Alex from work | Unnamed — and only if they can open a photo of him |

- **Sharing a photo** gives the recipient that photo — not your library, not your other photos of
  the people in it. A face that is a family person shows the family name; a person known only by your
  private name shows as unnamed (someone who may edit People can give a family name). Your private
  name stays yours.
- **Sharing "photos of Mom"** (an admin's person grant) shares only her eligible photos in shared
  libraries — never your personal ones, although they are the same Mom record. This is already how
  grants work (`neverSharedLibraryIds()` in `people-access.ts`).

Example: you name someone "Alex from work" privately, then move one picnic photo with Alex into the
family library. The family sees the picnic photo, an unnamed face on it, not your label and none of
your other photos of Alex. Someone who may edit People can name him "Alex"; that becomes the family
name, and you still see "Alex from work".

## How other apps scope it (research, 2026-12-11)

Answered from what the products were known to do by mid-2026, not re-checked on the web.

| App | Private photos | Shared photos |
|---|---|---|
| Synology Photos | Personal Space: each user turns faces on; their People is theirs alone | Shared Space: admin turns it on; one shared People. The lists never merge |
| Immich | Faces for every user; People is per user | Partner sharing / shared albums show photos, never the partner's people |
| Google Photos | Face groups per account, opt-in in some regions; labels private | Partner sharing can auto-share "photos of X"; labels stay private |
| Apple Photos | On device; People per Apple account | Shared Library: each participant keeps their own People |
| Nextcloud Recognize | Clustered per user | Shared files appear under the owner's faces |

Every one gives a private space its own People: their unit is the account. Ours is the family —
People is shared, carries person grants and links to the family tree
(`gallery_people.linked_person_id`, `family_tree_persons.gallery_person_id`). Private names give us
what their separate lists give them (labels nobody else sees) without two "Mom"s.

## Options weighed

| | A. Never scan (before) | B. Private People per owner (Synology) | C. People per account (Immich/Google/Apple) | **D. One People, access-filtered faces, private names** |
|---|---|---|---|---|
| Faces in personal photos | No | Yes | Yes | Yes |
| Same human twice | — | Often | Everywhere | **No** |
| Private labels | — | Yes | Yes | **Yes** (private names) |
| Converting the library | Faces start from zero | Merge / match people | — | **Nothing to merge** |
| Person grants, family tree | Unaffected | Private people can't link | Breaks the shared list | **Unaffected** |
| Main risk | — | Duplicates, merge bugs | Undoes the family model | **Leaks**: every face and name read must go through one helper |

## Decisions

1. **Approach D.** A personal library's faces join the one family People. Each viewer sees a face
   only on a photo they can open (or that a person grant gives them — never a personal one).
2. **Two switches, both off by default.** The admin allows face recognition in personal libraries
   (one row in the existing personal-library settings); then each owner turns it on for their own
   library in Profile › My library. Neither alone scans anything. The owner's switch writes the
   **same per-library face setting** every library has — no second flag.
3. **Turning it off clears it**, through the existing `faces/clear.ts` path (crops included), then
   regroups. Hand tags the owner made stay. The confirmation says so. If the admin withdraws "allow"
   while owners have it on, every personal library's faces are cleared, after a confirmation that says
   how many libraries.
4. **No admin exception.** An admin sees a personal library's faces only when it is their own. The
   admin's Faces page shows each personal library as one line (whose, on/off, faces found, last scan)
   and nothing inside it. Review before sharing already leaves personal libraries out
   (`personReviewItemIds`, `personShareCounts`).
5. **A person exists for a viewer only through photos they can see.** A group made only of private
   faces is invisible to everyone else. When a family photo of that person appears, others see the
   person under the family name, or unnamed — never the private name.
6. **Person grants and "this is me" never reach a personal library** — already true
   (`neverSharedLibraryIds()`); kept and covered by a test. Only an admin shares people with members.
7. **Private names.** One table, `gallery_person_private_names(user_id, person_id, name)`; nothing
   changes in `gallery_people`. What a viewer sees: their private name, else the family name, else
   unnamed. Grant-only views (`peopleOnlyViewOf`) always show the family name.
8. **Who may set a family name** — the existing People edit rule (`canWriteAnyGallery`: anyone who
   may add photos to a family gallery library; personal libraries don't count). A private name needs
   only that the viewer can see the person.
9. **A private name anchors the person.** Regrouping keeps only named, linked or curated people
   (`clusterGalleryFaces`); an unnamed group gets a new id each pass, which would lose "Alex from
   work". Giving a private name marks the person `curated`.
10. **Merges, splits, deletes.** When two people merge, each member's private name on the person that
    remains wins and the other's is dropped (the member sees a note in their activity). On a split the
    private name stays with the original. Deleting a person deletes its private names
    (`ON DELETE CASCADE`).
11. **Search** matches your private names and the family names for you; only family names for anyone
    else.
12. **Owner's edits on a shared person are ordinary edits.** Renaming the family name, merging or
    splitting a person who also appears in family photos changes it for the family, under decision 8,
    and is logged with the person and the editor — never the photo.
13. **Grouping stays global.** Private faces take part in `clusterGalleryFaces()` with every other
    face. A private photo can be the bridge that puts two faces in one unnamed group; accepted. An
    automatic match never shares anything by itself: grants need a **confirmed** face, which goes
    through the admin's review first.
14. **How a personal photo leaves the library** stays as photo-sync-plan.md says: by the owner's hand
    — moved to a family library (the Inbox's Keep path), an album share, a download. A moved photo is
    then a family-library photo like any other; an album-shared one is seen as that one photo. Its faces
    show family names or unnamed to the recipient. Sharing straight from a personal library without
    those is a separate feature, not this plan.
15. **Converting the library needs no face step.** When it becomes Private or Public its faces become
    visible to whoever can now open it; its owner's private names stay private names.
16. **Orphaned library.** When a member is removed, their private names go with them (`ON DELETE
    CASCADE` on `user_id`), and their orphaned library's faces stay hidden until it is handed over.

## Shared pieces — nothing built twice

The owner's rule for this plan: no second copy of anything we already have.

| Need | Reuse |
|---|---|
| Who sees which photo or face | **`galleryScopeSql`** — the one access rule every list uses (libraries, person grants, family uploads) |
| Personal photos never shared by person | **`neverSharedLibraryIds()`** — grants, "this is me", review |
| Faces on/off for a library | The per-library setting (`faceRecognitionEnabledForLibrary`) |
| Turning off removes faces | **`faces/clear.ts`** |
| Finding and grouping faces | The same scanner, engine and `clusterGalleryFaces()` — no private grouping |
| People list, person page, merge, rename | The same People pages and routes — no "My people" page |
| Who may set a family name | `canWriteAnyGallery` |
| Profile switch | `CommandRow` + `Modal`, as on My library today |
| Admin allow | One row in the existing personal-library settings |
| Confirmations | `ConfirmDialog` |

**The one new shared piece: which name a viewer sees.** Person names are read straight from
`gallery_people.name` in at least six server files today (`catalog.ts`, `catalog-asset.ts`,
`catalog-filters.ts`, `memories.ts`, `people.ts`, `people-access.ts`), plus For you, search and the
family tree. Each adding its own "private, else family" would be five solutions to one question. So:

- **Server:** one `personNameSql(viewer, alias)` beside `galleryScopeSql`, returning the SQL for the
  viewer's name of a person (and a `familyOnly` flag for grant-only views). Every name read goes
  through it.
- **Web:** the existing rename dialog gets one choice, "My name for this person" / "Family name".
  No second dialog. Lists simply show the name the server sent.
- **Guard:** a server test that fails when a source file reads `gallery_people.name` outside the
  helper (an allowlist for writes and the helper itself), so it does not drift back.

**One path for faces and people assignments.** Checked 2026-12-11: every write to `gallery_faces`
already goes through one owner per step, and this plan adds none.

| Step | The one place |
|---|---|
| Detect faces | `faces/scanner.ts` (through the faces engine) |
| Group into people automatically | `faces/cluster.ts` (`clusterGalleryFaces`) |
| Assign by hand — face to person, tag, confirm, "not them", merge, split | `gallery/people.ts`; the admin's review (`people-access.ts`) calls it |
| Hand tag becomes a detected face | `faces/adopt.ts` |
| Remove a library's faces | `faces/clear.ts` |

Everything else only carries faces with their photo (`move.ts`, `folder-move.ts`,
`duplicates/absorb.ts`), redraws crops (`faces/thumbnails.ts`) or drops a tree-portrait crop's faces
(`familytree/portraits.ts`). Personal photos use the same functions; a private name is a label per
viewer and never decides which person a face belongs to. **Guard:** a server test fails when a file
outside this list writes `gallery_faces`, so a second path cannot appear unnoticed.

## The leak list (every place a face or name is read)

From `grep -rln gallery_faces apps/server/src` on 2026-12-11. Each row needs "already scoped",
proven by the F2 test, or a fix.

| Where | Shows | State today |
|---|---|---|
| `gallery/people.ts` — People list | count, cover photo, face crop, name | Faces scoped per viewer; cover crop re-picked per viewer. Name → helper |
| `gallery/people.ts` — person page | photos, total, name | Scoped. Name → helper |
| `gallery_people.face_count`, `cover_face_id` | stored, install-wide | Never shown raw; cover re-picked per viewer. Audit every read |
| `gallery/catalog-asset.ts` | faces and names on a photo | Only for a photo the viewer can open. Names → helper |
| `gallery/catalog-filters.ts`, `catalog.ts` | "photos of X" filter, people facet | Runs in the viewer's scope; facet names → helper |
| `gallery/memories.ts` | "with Mom" | Items pre-scoped; names → helper |
| `home/feed.ts`, For you | "new photos of …" | Scoped; names → helper |
| `gallery/people-access.ts` | grants, review, grant-only view | Personal libraries never shared; grant-only names family-only |
| Admin grant picker (People sharing) | which people an admin can share | Must not list a person seen only in someone's personal photos |
| Face suggestions ("is this …?") | candidate people on a photo | Only on a photo the viewer opens; candidates visible to them; names → helper |
| `familytree/photos.ts` | a tree person's photo wall | Scoped to `accessibleLibraryIds`. Test |
| `familytree/portraits.ts` | portrait crop from a picked photo | Open question 1 |
| `library/covers.ts` | face crop thumbnails by key | Gated on the item's library access. Test a private crop key is refused to others |
| App search | people by name | Decision 11 |
| `faces/health.ts`, `stats.ts` | install-wide counts | Numbers only, admin pages. Allowed |
| `duplicates/*`, `move.ts`, `folder-move.ts`, `absorb.ts` | carry faces with a photo | No display. No change |

## Phases

**F1 — switches and scanning.** Admin "allow" row; owner's `CommandRow` in Profile › My library;
the three refusals (`faceRecognitionEnabledForLibrary`, `enqueueFaceScanBatches`,
`enabledFaceLibraryIds`) honour both switches; turning off clears (decision 3). Search terms for the
admin row. Locales en + ru.

**F1 as built (2026-12-11).**
- Admin: `faces` in the personal-library settings (`personal/settings.ts`, optional so an older
  client keeps the stored value); a switch on Applications › Gallery › Device Sync › Personal
  libraries. Withdrawing it with owners' libraries on asks first, naming how many, then clears them
  (`withdrawPersonalFaces`). The admin's Recognition dialog lists personal libraries apart, one
  read-only line each (whose, on/off, how far); the admin's switch and "remove face data" refuse them.
- Owner: `PUT /api/profile/personal-library/faces`; on My library a "Face recognition" section
  with Turn on… / Turn off…, each confirmed (the page is not a grouped list, so it follows the
  Convert section beside it rather than a `CommandRow`).
- One path: `faces/turn-on.ts` (`turnOnFaceRecognition`) is shared by the admin's switch and the
  owner's; `faceRecognitionEnabledForLibrary` is the one gate (allow + owner's setting + not
  paused or orphaned), and `enabledFaceLibraryIds` / `enqueueFaceScanBatches` ask it.
- Turning off clears through `clearLibraryFaceData(id, { keepHandTags: true })`.
- Found while checking it: a scan read the switch only when a batch started, so switching off
  mid-scan let the batch keep writing after the clear. The scanner now checks it before every
  photo's write and leaves nothing to continue (`face-engine.test.ts`).
- Tests: `personal-faces.test.ts` (8), `PersonalLibraryFaces.test.tsx` (2).

**F2 — names and the leak list.** `gallery_person_private_names` (a new table: schema.sql only, per
the dev rule) and `personNameSql`; every name read moved onto it; the rename dialog's choice;
private names anchor (decision 9); merges and splits (decision 10); search (decision 11); the guard
test. Then one test file, `personal-faces-scope.test.ts`: scan a personal library with a known face,
name it privately, share that person with a member, and check — as the owner, another member, the
grant recipient and an admin — People list, person page, counts, cover and crop, facet, memories,
For you, tree wall, grants, review, grant picker, crop URL, search. **F1 is not released without F2.**

**F2 as built (2026-12-11).**
- `gallery_person_private_names (user_id, person_id, name)` in schema.sql; rows go with the user
  or the person (cascade).
- `gallery/people-names.ts` is the one answer to "which name does this viewer see". A SQL function
  `gallery_name_viewer()` reports the request's viewer (NULL outside a request and while an admin
  previews as someone), so `personNameSql(alias)`, `privateNameSql(alias)` and `personNamedSql(alias)`
  drop into the existing prepared statements unchanged. Moved onto it: the People list (with
  `familyName` and `privateName` beside `name`), the person page (`personViewOf`), a photo's people
  and faces, the people facet, search, the people filter, memories, For you and the shared-people
  list. Left on the family name on purpose: activity log wording, people sharing (only a person with
  a family name can be shared or linked), and the tree's link to a gallery person.
- Naming by a typed name has one path, `resolvePersonByName(user, name, privately)` (the member's own
  names first, then family names); it replaced four copies in `people-routes.ts` and
  `findGalleryPersonByName`. `privately` is true when the photo — or every photo of a bulk tag or
  move — is in the member's own live personal library: a new person is then made with no family
  name and only her name. Activity log lines no longer repeat a typed name.
- `PATCH /people/:id` takes `privateName` (null or "" removes it) from anyone who can see the
  person; the family `name`, hiding and the cover still need the People edit rule.
- A private name sets `curated = 1`, so the group keeps its identity when faces are regrouped
  (decision 9). A merge brings members' private names along; one already on the target wins
  (decision 10).
- Web: the rename form has a My name / Family name choice (only for those who may edit People;
  everyone else gets My name alone). It opens on My name when you have one, says who sees the name,
  and an empty My name takes yours away. With your own name showing, the family name is a line under
  the title.
- Guards: `people-guards.test.ts` fails on a new raw `gallery_people.name` read outside an
  allowlist, and on a new file writing `gallery_faces`. `personal-faces-scope.test.ts` (10) checks the
  owner, another member, a grant recipient and an admin on: the People list, counts, the person
  page, a photo and its faces, the facet, search, the filter, grants, the PATCH and tag routes.
  Not covered there: memories, For you, the tree wall and crop URLs. Those read through the same
  scoped queries and the same helper, but no test exercises them with a personal library.

**F3 — docs.** photo-sync-plan.md decision 5 marked amended by this plan; users/phone-backup.md and
the Faces guide say what turning it on does and who sees which name; gallery-library.md.

**F3 as written (2026-12-11).** photo-sync-plan.md was marked amended with the plan itself.
users/your-account.md: "Face recognition in My library" (the owner's switch, who sees what,
turning off). users/library-gallery.md: personal libraries beside the admin's switches, and
"Your own name for someone" (the rename choice, where the name shows, naming in My library).
users/phone-backup.md: two rows in "Who sees what". users/phone-sync-setup.md: the admin's
"Owners may use face recognition" row and its withdraw. gallery-library.md: the one gate,
`turn-on.ts`, and a **Names** paragraph.

## Open questions

1. **Tree portraits from a private photo.** An owner can already pick their own private photo as a
   tree portrait (a deliberate act); its crop is then seen by everyone who can see the tree. Options:
   (a) allow, with a line in the picker "everyone who can see the tree will see this crop";
   (b) refuse private photos as portraits. Proposed: (a).
2. **Private names without personal faces.** Nothing in decision 7 needs a personal library: any
   member could keep a private name for a family person ("Mom" for Anna). Proposed: allow it, since it
   is the same table and helper.
