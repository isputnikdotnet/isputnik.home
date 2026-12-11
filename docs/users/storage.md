# Storage

Before you can add a library, the server needs to know where things live. It all
sits in **Control panel → System Settings → Storage**, a page of folders in three
numbered sections. Every row is a name, its folder and one button on the right:

| Section | What it lists | The button |
|---|---|---|
| **1. System locations** | The system folder, then **What goes here**: the database, thumbnails, backups, metadata and App storage — each *In the system folder*, or its own folder if it was given one | **Change** moves the system folder; **Manage** opens a page with each of the rest |
| **2. Library locations** | The folders your libraries may use — grouped by drive, with its free space, once there are several — then **What goes here** (digital libraries for audiobooks, ebooks and photos), and in a box of its own where personal libraries are made (or *Off*) | **Add location** adds one; **Remove** forgets one no library uses (its files stay; greyed while in use); **Manage** opens the Libraries page; **Change** / **Set up** opens personal libraries on Device Sync |
| **3. Containers and applications** | The applications whose files the app keeps: Gallery's Photo Inbox and kept maps, Stories' recordings, Videos' download cache | **Manage** opens that application's own settings |

Section 3 waits until a system folder is chosen and a library location exists. A
problem — backups on the same disk as the database, a disk nearly full — is a line
under the folder it concerns. The parts below describe what **Manage** opens:

| | What it is | Why it's needed |
|---|---|---|
| **Library locations** | The folders on this server your libraries are allowed to use | A safety boundary: a library can only ever point somewhere inside a location you added, so a mistyped path can't wander off into the rest of the disk. |
| **System data** | The one folder the app needs to run: thumbnails, backups and metadata go there | Required. No library can be added until thumbnails have somewhere to go. Thumbnails and backups can each have a folder of their own. |
| **App storage** | One optional switch for the Photo Inbox, the library for what the family makes in the app, renders and map data, kept in one folder | Off until you switch it on. The four parts go together, so it is one answer rather than four. |

Until system data is chosen and at least one library location exists, **Add library**
stays disabled and the Libraries page tells you so, with a button straight back
here.

The Recycle Bin's location is not on this page: it is on the **Recycle Bin**
page, in its settings, where you are when you think about deleted files.

## Library locations

A library location is a folder on this server you allow libraries to use. A library
then takes the whole location or any folder inside it. (Until 4.73 these were called
*Digital Library containers*; "container" now means only the apps that run beside
iSputnik, and the Docker container itself.)

Choose **Add location** and give it a name and a folder:

![The Add library location dialog](images/12-storage-add-container.png)

| Field | Example |
|---|---|
| **Name** | `Family media` — a label for you, shown when picking folders |
| **Folder** | `D:\ProjectTesting\AppDocTest` — must already exist on the server |

The folder has to exist already; the app won't create it. If the path is wrong
or unreadable, you're told immediately rather than at scan time.

Locations come first on the page because libraries usually live inside one. Each
row shows how many libraries use it and how much of its disk is free; **Remove** takes
it off the list (the folder and its files stay) once no library uses it.

## System data

System data is the folder the app keeps what it needs in: the **thumbnails** it
makes, the **backups**, and exported book **metadata**. The **database** is not
part of the choice. Every setting lives in it, including this one, so it stays
where the server was installed (`DB_PATH`), and the block shows its path so you
know where it is.

On a new install the block asks for the folder and suggests the one next to the
database: `/config` in Docker, the app's `data` folder otherwise. Take the
suggestion or type another folder, on any disk. It doesn't have to be inside a
library location, but it can't be inside a library, and it can't be a location itself.
The app makes the folder if it isn't there yet and checks that it can write in it.
Choosing it shows a box with the exact path first.

Under the folder, a line tells you how much of its disk is free, and the ⓘ beside
the heading gives a rough idea of how much room the app needs: about 80 KB per
photo or video for thumbnails (roughly 8 GB for 100,000), a few hundred MB per
backup, and a few KB per book of metadata. When less than a tenth of the disk is
free, the block warns you.

Once it is set, the folder is the first row, with its free space — tap it to
**Change** it. Under it is one row for each thing that lives there; tap Thumbnails or
Backups to give them a folder of their own, and a move in progress shows under its row:

| Row | Where it goes | Change |
|---|---|---|
| **Database** | set when the app was installed | — |
| **Thumbnails** | `thumbnails` in system data | a folder of their own, for example on a faster disk |
| **Backups** | `backups` in system data | a folder of their own, for example on another disk |
| **Metadata** | `metadata` in system data | — |

When backups sit on the same disk as the database, the row says so: a failed disk
would take both. A folder on another disk, or a copy made regularly somewhere
else, is the safer arrangement.

An environment variable still works for a folder: `THUMBNAIL_PATH`,
`BACKUP_PATH` or `METADATA_PATH` are used when no folder was chosen on this
page, and the row says so.

Tapping the folder's row (**Change**) moves system data somewhere else. Thumbnails, backups and
metadata that live in it move along, each as a task; the ones with a folder of
their own stay where they are. **Change** on the Thumbnails or Backups row gives
that one a folder of its own, or sends it back to system data, and carries what
is already there across the same way.

**Browse** beside the folder field walks the server's drives, so you can pick a
folder instead of typing its path. You can still type, for example to add a new
folder's name after the drive you picked; it is created when you save.

> **Running in Docker?** Use the path *inside the container* — the one you mapped
> your volume to — not the path on the host.

## App storage

App storage is one switch for four things that always go together:

| Part | What it holds |
|---|---|
| **Photo Inbox** | Scans and drop-link uploads waiting to be reviewed ([Photo Inbox](photo-inbox.md)) |
| **App files** | Story recordings, voice notes on photos, family-tree uploads, finished slideshow movies and uploaded music |
| **Renders** | Work files while a slideshow is saved as a movie |
| **Map data** | Kept maps and the place-name databases ([Maps](control-panel.md#maps)) |

It is **off** on a new install, and it is optional: libraries, stories, albums and
the gallery all work without it. While it is off, recording and uploading in the
app, slideshow movies and music, kept maps and the Inbox are unavailable, and the
places that offer them say so, with a link here for admins.

![Storage before anything is configured](images/10-storage-empty.png)

### Switching it on

Before switching on, choose where it lives:

- **In system data** (already chosen): a folder called `app-storage` inside system
  data. One click, and fine for a small household, but it shares that disk with the
  thumbnails and backups.
- **Custom folder**: type a folder, on any disk. It does not have to be inside a
  library location, but it can't be a location itself or sit inside a library. In a
  household with a lot of video, a folder on your media disk is the better home.

The free space on that disk shows under the choice, and the ⓘ beside the heading
gives a rough idea of what each part needs. Then flip the switch: a box names the
exact folder, and nothing happens until you confirm.

Switching on makes the **Photo Inbox** and **App files** libraries and the
**Renders** and **Map data** folders there. Nothing is downloaded: kept maps are
still switched on from the Maps page. Music waiting to be imported and map data
already kept elsewhere follow into App storage as tasks.

Both libraries are **system libraries**: the app makes them, keeps their names,
and they are not listed on the Libraries page or in the gallery's library filter.
Nothing in them shows up on the Timeline, Memories, the Home page, People, the map
or the pickers on its own; a recording or a voice note is reached from the story or
the photo it belongs to, and a photo a story, album or slideshow already holds keeps
showing there. Who reviews the Inbox is set on **Gallery › Settings**, in its Photo Inbox
card (the Inbox's row here leads there), under **Reviewers**: admins
always do, and anyone you name can add details or keep and discard
([Photo Inbox](photo-inbox.md)). **Scanning**, beside it, holds what the
Libraries page would show on a gallery library's Scanning tab: what a scan reads,
and the rule that pairs a print scanned on both sides with its back
([Gallery library](library-gallery.md)).

**Who sees a file in App files** follows what it belongs to; there is nothing to
set. Admins see everything. Anyone else sees:

| The file | Seen by |
|---|---|
| A story recording, or a photo a story holds | whoever can see the story |
| A voice note | whoever can see the photo, and whoever recorded it |
| A slideshow's photos, cards, clips and saved movie | whoever can see the slideshow |
| Uploaded music | every member |
| A family-tree photo or portrait | every member |
| A file nothing in the app owns | admins only |

Files put into App files by hand, or ordinary photos in a library chosen as App
files before 4.6, are used by nothing in the app, so only admins see them. The App
files row says how many there are, and the Contents page lists each file with what
it belongs to, if anything. Move the folders of the ones nothing uses to another
library to share them again. Where a file sits does not matter: a photo uploaded
while writing a story lands in a dated folder and still belongs to the story.

![Storage once configured](images/11-storage-configured.png)

### The parts

Under the switch, one row per part: its folder, what it holds, and an ⓘ with what it
is for, the space it needs and what switching off does to it. There is no switch per
part. A part may still sit **outside App storage**: a Photo Inbox or App files
library made before 4.6 keeps its folder, and renders or map data the 4.6 upgrade
found elsewhere stay there. Such a row says so and offers **Move in**, which moves it
as a task after a box naming the folder.

App files made under its former name, *Made in the app*, offers **Rename folder**:
the same task, the library following its folder, so nothing is rescanned.

### Moving it

**Change**, while App storage is on, moves it to another folder: in system data, or
a custom one. Everything inside moves along, each part as a task; a part outside it
stays where it is. Every check happens first: if the new folder already holds one
of the parts' folders, a library is being scanned, or a move is still running,
nothing changes and the box says why.

### Switching it off

Switching off removes the parts, so it is refused while any of them still holds
something the family would lose:

- photos are still waiting in the Photo Inbox;
- App files holds files (the Contents tab shows what owns each one);
- the Recycle Bin holds items from either library;
- a slideshow movie is rendering, or the place-name database is being built.

The switch says why before you confirm. Otherwise kept maps and place names are
deleted (both download again), the empty libraries and folders go, and the sign-in
location databases move back beside the database.

### What it holds: the Contents page

**System Settings → Storage → App storage contents**, a page under Storage, answers the other question
about App storage: what is in it, and why. The top table gives every part a count
and a size, counted from the app's own records where it keeps them (the two
libraries) and from the disk where it does not (renders, map data), plus the hidden
`.staging` folder where uploads wait between arriving and landing. Under it, the
**App files** library is listed folder by folder and file by file, each with the
thing it belongs to: the story a recording narrates, the photo a voice note sits on,
the track a music file plays as, the slideshow a movie was rendered from, the person
a family-tree photo is of, each a link where there is a page to go to.

![The Contents page: every part with its size, and the App files library folder by folder with what owns each file](images/107-storage-contents.png)

A file nothing owns any more, because the story, photo or slideshow it served has
since gone, is marked an **orphan**, and that is the one thing the page deletes: it
goes to the Recycle Bin like any deleted file. Files the app's folders do not account
for, such as photos uploaded into the library by hand, are listed as **Other files**,
with the way out: open their folder in the gallery and move it to another library.

### How a move runs

Every move is a **task**: it appears on the Tasks page as a *Storage move* with its
progress and an estimate, it can be stopped there or from the row, it is timed, and
a server restart picks it up again where it was. The row on this page shows
"Moving… 14 of 230" while it runs, and afterwards anything it could not carry with a
**Try again**. The activity log records when a move starts and how it ended.

What keeps it safe:

- On the same disk a move is a rename: instant whatever the size, and either it
  happens or it does not.
- Across disks nothing is copied while you wait. The task copies one file at a time
  and checks each one arrived whole, by size, before the original is removed. A file
  that does not check out stays where it was and is listed.
- A library keeps its old folder until the last file is across and verified, then
  switches to the new one in one step and the old folder goes. Stopping the move, or
  a failure, leaves the library exactly where it was.
- One move runs at a time, and never while a library is being scanned; a scan waits
  for a move the same way.

Once system data is chosen and a library location is listed, you're ready for
**[Setting up libraries](libraries.md)**.

### An install that already had these set

Nothing moves when you update to 4.6. The first start writes system data from what
was already in use: the folder that holds your `thumbnails` folder when it has that
name and holds no library (in Docker, `/config`), otherwise the folder next to the
database. Thumbnails, backups and a Recycle Bin that lived somewhere else keep that
folder as a place of their own.

App storage becomes its one switch the same way. An install with an App storage
folder has it on, at that folder. An install that used a Photo Inbox, App files,
uploaded music or kept maps without one has it on, in system data, with each of
those left where it was and offering **Move in**. An install that used none of
them has it off.

## Personal libraries

A **personal library** is a private photo library that belongs to one member. Only that member
can open it — administrators included. **Applications › Gallery › Device Sync** decides, in the
**Personal libraries** section at the top of its main column (it was at the bottom of Storage until
4.73, and Storage still says where they are kept); the libraries themselves are listed on Device
Sync's **Statistics** page:

| Setting | What it does |
|---|---|
| **Members may have a personal library** | Off by default. While off, nobody can turn one on |
| **Personal libraries location** | Right under the switch: the one folder new personal libraries are made in, shown as its path: one folder per member inside it, named after them. **Change** opens a dialog to pick a library location and a folder name, and shows the path it makes before you save. The folder may not sit inside another library, and changing it moves no library already made |
| **Access** | Under the location: every member, or only the members and groups you tick — shown in a line; **Change** opens the choices |
| **Size limit per member (GB)** | Optional. Uploads that would pass it are refused |

Members turn their own library on from **Profile › My library**.

Below the settings is the list of personal libraries on the server — whose each one is, how
much it holds and how many phones back up into it, with the totals above it. You never see what
is in one (a member's own page shows their phones and when each last made contact — see
[Setting up phone backups](phone-sync-setup.md#watching-the-phones)); on the **Libraries** page it shows as "Personal —
<name>" with its size and no actions.

**Use an existing library**, on a member's page under **Users**, turns an existing gallery library
into their personal library — for example, the photos imported from their phone. You confirm it,
and it takes effect at once. If they already have a personal library that is empty, it is
replaced (**Use an existing library instead**) and their phones move across; one with photos in
it stays theirs until you delete it. In both cases
every other grant to it is removed, yours too, and photos in it shared by anyone else stop being
shared. The files stay where they are.

**When a member is removed**, their personal library is kept and marked *member removed*. To give
it to another member who has no personal library, open their page and choose **Use an existing
library** (it becomes theirs, still private). Or **Delete** it on Device Sync — the library leaves
the app; the files on disk stay.

## How to organise the folder underneath

One library location with a folder per library and App storage beside them is the
arrangement most people end up with, and it's what the rest of these guides
assume:

```
D:\ProjectTesting\AppDocTest\      ← the library location
├── Audio\                         ← an audiobook library
├── Ebooks\                        ← an ebook library
├── Gallery\                       ← a gallery library
├── FamilyTree\
└── iSputnik\                      ← App storage
    ├── Photo Inbox\               ← a library the app made
    ├── App files\                 ← a library the app made
    ├── Renders\
    └── Map data\
```

System data sits wherever you chose, often outside the location altogether:

```
/config\                           ← system data (Docker)
├── db\                            ← the database, set at install
├── thumbnails\
├── backups\
└── metadata\
```

You can add several locations if your media lives on different drives. Each
location opens a page saying how many libraries use it, and its **Remove** stays off
while a library still depends on it.

## Your original files are never modified

Worth stating plainly, because it governs the whole design: **scanning reads,
it never writes.** The app catalogues what it finds, and everything it derives —
covers, previews, metadata, your reading position — is kept in its own database,
in system data and in App storage. Renaming a library, editing a book's
title, or deleting a library never touches the files on disk.

The exceptions are the things you'd expect to touch files, and only those:
uploading adds a file, deleting an *item* (when the library allows it) moves it
to the Recycle Bin, and moving a folder on this page moves what it holds, after
telling you so.

Uploads wait in a hidden `.staging\` folder inside App storage while they
arrive, rather than in the system's temp folder, so a long recording cannot
fill a small root partition.
