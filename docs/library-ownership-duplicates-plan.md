# Personal libraries, phone links and Duplicate cleanup — plan

Status: agreed with the owner 2026-12-11. **All three parts built** (2026-12-11).
Companion to [photo-sync-plan.md](photo-sync-plan.md), [immich-migration-plan.md](immich-migration-plan.md)
and [duplicate-detection.md](duplicate-detection.md). As in the other plans, decisions are recorded
so they need not be argued again.

## Why

The owner's old phone history (Immich's `library/admin`, iSputnik's *Current Phone*) was adopted as
their personal library before the Immich migration's Duplicate cleanup had run over it
(immich-migration-plan.md, step 4). From then on the cleanup could not look inside it: it never reads
a personal library, because its results are every admin's and a personal library is private to its
owner (photo-sync decision 3). Adoption was one-way. So thousands of copies of photos also in
*Archive One* could not be cleaned up.

4.102.0 shipped a narrow owner's check for exactly this (Profile › My library › *Copies in family
libraries*: exact copies only, a list of paths). The owner wanted the real Duplicate cleanup —
compare the copies side by side, decide — not a second, lesser tool.

## How other apps scope it (research, 2026-12-11)

- **Immich** finds duplicates among the assets one user **owns**: their uploads and any external
  library assigned to them. Not what others share with them. Cross-user detection exists only in
  third-party tools that read its database.
- **PhotoPrism** suggests one instance per family member; **Synology Photos** keeps Personal and
  Shared Space apart, with no duplicate finder across them.

So "the libraries you are responsible for" is the norm, not "everything you can see".

## Decisions

1. **No special "personal" track for duplicates.** Rejected along the way: letting members run the
   cleanup once an admin allows it (option A), and an admin running it over a member's library with
   their consent (option B). Access decides instead.
2. **Duplicate cleanup works on every gallery library the person MANAGES** (part 3). Managers may
   already delete there, so nothing new is granted. A personal library is its owner's to manage, so
   it is in their own cleanup and nobody else's. A library they can only view is not compared.
3. **A personal library can become an ordinary Public or Private library — by its owner only**
   (part 1). An admin never can: that would turn someone's private library into one the admin can see.
4. **Phones choose what to skip** (part 2): each phone, on Profile › My library › Phones, picks the
   Public and Private libraries it checks before storing a photo. This reverses the 2026-11-06
   decision that an admin links phones from a library's settings; that tab stays and edits the same
   links.
5. **A migrated phone history need not be a personal library.** Keep it as an ordinary (usually
   Private) library and link the phone to it; the personal library then holds only new uploads,
   which the link keeps free of copies. Adopting stays possible, after the cleanup.

## Part 1 — a personal library becomes Public or Private

**Who:** the owner, from Profile › My library, of their live personal library (not paused).

**What happens, in one step** (`releasePersonalLibrary` in `gallery/personal/service.ts`,
`POST /api/profile/personal-library/release` `{ visibility }`):

- The marker goes (`personal_user_id`, `personal_adopted_at`, paused/orphaned stamps); the library,
  its files and its catalogue stay as they are. Owner stays the member.
- Access starts clean: every grant on it is removed, the owner becomes **manager**, and
  **Public** adds Everyone as **member** (view and download) — the same default as any new public
  library; **Private** adds nobody.
- It is an ordinary library from then on: admins see it in their lists and in Duplicate cleanup,
  like any other.
- **Phones keep working.** Each of the owner's live phones is linked to it (photo-sync phase 6), so
  nothing in it is sent again, and moves to a **new, empty personal library** made in the same step.
  When personal libraries are off or their folder is unusable, no new one can be made: the phones
  wait (uploads refused, as when paused) and move to the next personal library an admin turns on.
- Logged as `library.personal.released` (the library's own life, which the activity gate keeps;
  no photo is named).

**UI:** a *Make it a shared library* card on My library: what changes, a Public / Private choice,
a confirmation naming the library and what admins will see. Afterwards the page shows the new
(empty) personal library, or why there is none yet.

## Part 2 — phones pick the libraries they skip

On each phone's card (Profile › My library › Phones): *Skip photos already in* — the gallery libraries
the owner can open that are neither personal nor system. Same table and rules as phase 6
(`photo_sync_library_links`; a link counts only while the owner can open the library).

**As built:** *Check libraries…* (4.103.0 called it *Skip libraries…*, which read as skipping the library) on each card opens a list of tick boxes (`PhoneSkipLibraries.tsx`);
`PUT /api/profile/phones/:id/links` `{ libraryIds }` (`setPhoneLinks` in `sync/links.ts`) replaces
what the member can see and leaves a link they can no longer see as it is. `GET /api/profile/phones`
carries `linkable`. Each change is logged as `photo_sync.linked` / `photo_sync.unlinked`.

## Part 3 — Duplicate cleanup for managers

- A cleanup belongs to the person who ran it; **one active cleanup per person** (today one per
  server). The Inbox check keeps its own.
- Its libraries are those the person manages; admins keep every ordinary library, never someone
  else's personal one.
- Non-admins open it from the Gallery page (*Find duplicates*), shown only to managers of a gallery
  library; admins keep the control-panel entry.
- Results are the runner's alone; an admin sees that a cleanup exists and may cancel it.
- The 4.102.0 page (*Copies in family libraries*) is removed when this ships.

**As built.**

- `galleryLibraryOptions(user)` (`duplicates/jobs.ts`): an admin gets every ordinary gallery library
  and their own personal one; anyone else the gallery libraries they manage. With no person, the
  system's scope (every ordinary library), which the Photo Inbox check keeps.
- One active cleanup per person and one active check per Inbox, checked in the transaction that
  creates the job. Migration 099 drops the old one-per-server partial unique index (a unique index
  per owner would have broken deleting an Inbox, whose check's `inbox_library_id` is SET NULL). An
  Inbox check is always an admin's (`checkOwner` in `inbox-check.ts`).
- `mayRead(job, user)`: the owner, or an admin when every library in the job is in their own scope.
  Every job route starts with a guard (`read` · `work` · `retire`); a job you may not read is a 404.
  Working needs the owner to still manage every library in it (`out_of_scope`, 403). Handing a job
  over stays admin-only and is refused to someone outside its scope or with a cleanup of their own.
- The routes refuse a linked display and an admin's preview as a member, and anyone who manages no
  gallery library. `GET …/duplicate-jobs/access` answers whether to show **Find duplicates**
  (`/gallery/duplicates`, `GalleryDuplicatesPage.tsx`) in the Gallery's navigation — non-admins only.
- The page takes `?job=` (the Inbox page's Review link uses it); an admin's payload carries `others`
  (`OtherCleanups.tsx`: Open when readable, Cancel always).
