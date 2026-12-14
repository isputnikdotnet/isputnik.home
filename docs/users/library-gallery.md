# Gallery

A gallery library turns a folder of photos and videos into a browsable timeline —
closer to Google Photos than to a bookshelf.

## How files become items

**One photo, one item.** Unlike audiobooks (a folder is a book), every file
stands on its own. That's what lets the same set of pictures be browsed several
different ways at once.

The scanner reads each file's EXIF data for the date it was taken, the camera,
and the location if the file carries one. When there's no EXIF date — as with
scans or exports — it falls back to the file's modification time.

## The views

Along the top:

| View | What it gives you |
|---|---|
| **Timeline** | Everything newest-first, grouped by date. The default. |
| **Recently added** | The same Timeline ordered by when photos arrived, newest upload first — what just came in, grouped by the day it was added. |
| **Memories** | "On this day" — the same date in previous years. |
| **Albums** | Sets you assemble by hand; a photo can be in several. |
| **Slideshows** | Saved sequences with music and transitions, playable or rendered to a movie file. |
| **Folders** | A file-explorer over the actual folder structure on disk. |
| **People** | Faces grouped into people, once face recognition has run. |

![The Gallery in Timeline view, with the other views listed down the side](images/32-gallery.png)

They're all views of the same photos — nothing is copied or moved between them.

**Albums** are the ones you build yourself, each with a name, a description and
a cover:

![The Albums view, one card per album](images/35-gallery-albums.png)

**Slideshows** keeps the ones you have saved, and offers a row of suggestions
built from the library itself — a day that has a lot of photos, or everything
featuring one person:

![The Slideshows view: suggestions above, your own saved slideshows below](images/36-gallery-slideshows.png)

**Memories** is "On this day": photos taken on today's date in earlier years.
It appears in the side menu only on days that have some.

## How the grid looks

**View**, next to Filter and Sort, sets two things and remembers them for next
time:

- **Tile size** — Small, Medium or Large. Small fits far more on screen for
  hunting through a big year; Large is for actually looking at the photos. It
  applies to the timeline and to an open folder.
- **Dates** — *Group by day* is the default: a heading over each day, with the
  checkbox that takes the whole day at once. *One continuous grid* drops the
  headings and runs every photo together as a single wall, which reads better
  when you're scrolling for a picture rather than for a date. Selecting still
  works there — use **Select** in the toolbar, since there are no day headers to
  tick.

## Viewing

Click a photo to open the viewer. From there: pan and zoom, step through with
the arrow keys, rotate, like, send, or add to an album or slideshow. The panel
down the right has three tabs. **Details** is what the family knows about the
photo: when and where it was taken, who is in it, tags, the description,
recordings, and the notes people leave under it. **Map** is the pin, with a
search box for marking or moving it. **File** is what the camera and the disk
know, with Rotate and Replace file underneath. Videos play inline; a format the
browser can't decode is offered as a download, and the server can transcode a
web-playable copy.

![The viewer, with the Details tab open beside the photo](images/37-gallery-lightbox.png)

**Recordings** are voice memories kept on the photo. Press **Record** on the
Details tab: one big button starts and stops, the waveform shows the microphone
is hearing you, and the take plays back before you save it, with Record again
and Discard beside Save. Each saved recording is a line with a play button;
pressing one loads it into the player above the list, which draws the
recording's wave and lets you jump around in it. Recording needs the app opened
over https, or on the server itself, since browsers allow the microphone only
there.

![Recording a voice memory: press once to start, once to stop, then listen back before saving](images/38-gallery-recording.png)

Rotation works for videos too — a clip filmed sideways turns upright in the
viewer and in its thumbnails, and keeps playing while you turn it.

**Live Photos.** An iPhone keeps a short clip with each Live Photo, as a second
file with the same name (`IMG_1234.HEIC` and `IMG_1234.MOV`). The two stay one
photo, marked *LIVE* on its tile; the clip is not a video of its own. In the
viewer, press **LIVE** to play the motion with its sound, hold the photo on a
phone, or hover it with the mouse (muted). A clip from an iPhone is converted
once into a format every browser plays. Two files pair when they sit in the same
folder under the same name, the clip is a few seconds long, and — where both
carry Apple's identifier — the identifiers match; a longer video that happens to
share a photo's name stays a video. Moving or deleting the photo takes the clip
with it.

**Scanned on both sides.** A print with writing on the back stays one photo:
the back is kept with the front and shown with **Flip** (the pill at the foot
of the viewer, or `B` on the keyboard), the right way up — the back has its own
Rotate, since prints usually go through the scanner the other way up. A small
mark in the corner of a tile says there is a back to flip to. The grid, albums,
slideshows and face recognition only ever see fronts.

How the two files pair up is a rule on the library's **Scanning** tab in the
Control panel: the **Epson FastFoto** preset pairs `X_b.jpg` with `X.jpg` (and
follows the `_a` enhanced copy when the raw scan is cleaned up), **Named back**
pairs `X_back.jpg`, and you can add patterns of your own, with `{name}` standing
for the front's file name. **Check this library** counts what a rescan would
pair before you save. The rule is off until you turn it on, and a pair already
made stays paired if you turn it off again. Uploads and drop links pair by the
same rule, so a batch of scans lands as photos with their backs.

The Photo Inbox is a system library and is not on the Libraries page: its rule
is on the Storage page instead, under App storage, behind **Scanning** on the
Inbox's row beside Reviewers. It opens the same Scanning settings, Check this
library included ([Photo Inbox](photo-inbox.md)).

Without a rule, or for a single print, the viewer's menu has **Add the back**,
which saves the file beside the front. **Split off the back** turns a back into
a photo of its own again — and if it was a photo before it was paired, its tags,
people and notes come back with it. **Remove the back** sets the file aside with
the replaced originals. **Written on the back**, on the Details tab and in
Review mode, is for copying out the inscription as it is written, so it can be
searched.

**Replace file** puts a different file behind a photo you already have — the
high-resolution scan over the low-resolution one you catalogued years ago, or a
straightened version. The photo itself stays exactly what it was: the stories
and albums that show it, its tags, the people tagged in it, its date and place,
its likes, all follow the new file. (Deleting it and uploading the better copy
cannot do that — it makes a new photo, and everything pointing at the old one is
left pointing at nothing.)

It has to be the same kind — a photo for a photo, a video for a video — and the
date the photo shows stays as it is, even when the new file carries a different
one or none at all, so a fresh scan of a 1974 print doesn't file itself under
today. The file that was there isn't overwritten: it moves into a `replaced`
folder beside the Recycle Bin, so a wrong file can be put back by hand.

## Working with several at once

The **Select** button in the header turns the grid into a picker — click photos
to tick them, or use a date header's checkbox to take a whole day. A toolbar of
icons appears with what you can do to the selection: like it, add it to an
album, slideshow or collection, tag it, add a person to it, set the date taken,
set the location, share it, or move it to the Recycle Bin. Hover an icon to see
what it does.

**People** puts one person on everything selected — the way to name who is in
a batch you have just uploaded. Open **Recently added** in the side menu so the
new photos sit at the top, select them (the day header's checkbox takes the
whole batch), choose **People**, and pick a name from the list or type a new
one. Anyone already tagged on a photo stays.

Date and location are two separate buttons, each with its own window — fix
whichever is wrong and leave the other alone. Both are for what the camera got
wrong or never knew, and what you set is kept as yours, so a later scan won't
overwrite it.

**Set date taken** works two ways. *Set one date* applies that exact date and
time to everything selected, so those photos sit together in the timeline —
right for a batch of scans that share one occasion. *Shift by an offset* moves
each photo from its own date by the same amount, in either direction, which
keeps the order and spacing the camera recorded — the fix for a camera left on
the wrong timezone or a clock that was hours out. Photos with no date at all
can't be shifted, and the message afterwards says how many that was.

**Documents** files photos of paper — receipts, letters, an insurance card, a
passport — into a document library (see [Documents](documents.md)). The window
asks which library (an encrypted one keeps them sealed), and with several photos
what they become: one document with a page per photo (a contract's pages, or a
card's front and back, in the order you selected them), or a document for each
photo (a pile of receipts). One document can be given a name, and any of them a
category; the rest is filled in from the paper's text once it has been read.
Where a scanner's folder is set up, **To file** is one more choice, for sorting
later. The photos then move to the Recycle Bin, so they leave the timeline but
can be restored; a photo the app may not delete — in an external library or a
locked folder — stays in Gallery and Documents gets a copy. Videos are left out.
The button appears to anyone with a document library they may add to, on the
home network.

**Set location** drops one pin for the whole selection, and they join the Map
view. Rather than hunting across a world map, type a place, address or postcode
into the search box and pick from the results — the map jumps there with the pin
already placed. Coordinates work too: paste `53.90064, 27.55910` and it goes
straight there. Clicking or dragging on the map still works for fine-tuning.

Plus Codes work as well, which is what "Copy address" in Google Maps usually
gives you for a spot with no street number: paste
`8MW8+4JV, Norman Manley Blvd, Negril, Jamaica` and the pin lands on the code,
not on the town. Those short codes only mean something next to a place name, so
keep whatever followed the code when you paste. A long code that starts with the
region — `77C38MW8+4JV` — stands on its own and needs no lookup at all.

**Saved places** spare you the address the second time. Under the search box
sits a row of chips: the places your household has saved — home, the dacha,
Grandma's — with the ones used most first, then the last few spots you pinned
yourself, drawn with a dashed edge. One click puts the pin there. To add a
place, put the pin where it belongs (search, or click the map) and choose
**Save this place**, then give it a name. Typing part of a saved name into the
search box finds it too, ahead of the towns.

![Set location with saved places under the search box: Home, Lake cabin and Grandma's, a recent place with a dashed edge, and Save this place for the pin](images/118-gallery-saved-places.png)

The list is one list for everyone who can edit photos, so a place you save is
there for the rest of the family. If an admin has set the Home location in the
control panel, it is already on the list as **Home**. **Manage places** renames
or deletes a place; deleting one only removes the shortcut, and photos already
pinned there stay where they are on the map. The same chips appear when you
move a single photo's pin in the viewer's Map tab, and under *Where?* in Review
mode.

The search asks OpenStreetMap's public lookup service, so it needs the server to
have internet access — the same place the map's tiles come from. Plus Codes are
worked out on the server itself, though a short one still needs that lookup for
the place beside it. Without any internet, dropping the pin by hand still works.

When an admin has turned on **Photo place names** ([Control panel → System Settings → Maps](control-panel.md#maps)),
a photo with a location also knows the town it was taken in, in your own
language: the viewer shows "Verona, Veneto, Italy" where the place goes, or under
it when someone has written the place in their own words — what a person wrote
always comes first. The names are worked out on the server, so no location leaves
the house, and a pin you move is named again straight away. A **Places** view joins
the others, listing every town your photos were taken in — grouped by country, most
photographed first, each with a photo from there — and clicking one shows the
Timeline narrowed to that town, with a chip to take the filter off again. **Filter**
has the same **Places** list, for combining a town with a year or a person. A
point far from any town (at sea, deep in a forest) gets no name rather than a
wrong one.

![The Places view: towns grouped by country, each with a photo taken there](images/111-gallery-places.png)

![The viewer's Map tab, with the town the photo was taken in under the pin](images/112-lightbox-named-place.png)

Anything with a location joins the **Map** view, where nearby photos gather into
one numbered cluster until you zoom in far enough to separate them:

![The Map view, photos gathered into numbered clusters over a world map](images/34-gallery-map.png)

## Photos of sensitive papers

A passport photographed for a form, a bank card snapped to read its number, a
medical letter: such photos can be read by everyone who sees your photos. Once
search by what a photo shows has described a photo, the app looks at whether it
is a photo of paper. Only the likely ones have their text read, by the same text
reader Documents uses, and the same check as Documents decides: an identity
document, a bank card, bank details, a tax or social number, a medical paper, or
passwords and codes.

- A photo that looks sensitive has a small shield in the corner of its tile.
- The lightbox's Details say what it looks like, with **Send to Documents**
  (where an encrypted library keeps it sealed on disk) and **Not sensitive**.
- **Looks sensitive** in the Filter shows them all, by kind.
- **Before sharing.** Sharing such a photo by link or with people, sharing an album that
  holds one, or adding one to an album that is shared asks first: it names the photo
  and what it looks like, or how many of them and of what kinds. **Share anyway**
  always works; nothing is ever refused. It asks only when the check is sure (a
  card or ID number whose check digits agree), not for a guess.

It only suggests: nothing is moved or hidden unless someone does it. Anyone who
may edit the photo's library can say **Not sensitive**; it then stays quiet. Only
the kind is noted, never what was read, and nothing leaves the server. It is
shown only to people who open the photo's library, never to someone who sees the
photo because a person in it was shared with them.

Administrators turn it on or off on Control panel › Applications › Gallery ›
Overview (**Notice photos of sensitive papers**; on by default). It needs search
by what a photo shows and the isputnik.faces container. **Check photos for
sensitive papers** on Infrastructure › Scheduled jobs runs each night after new
photos are described; a run reads at most a few hundred photos and stops after
an hour.

## Uploading

If the library allows uploads, the upload button takes files straight in. They
land in dated subfolders (`2024/2024-06-15`) based on when each was taken, so
uploads blend into a folder structure rather than piling up at the top.

## What the app keeps for itself

Story recordings, voice notes, family-tree uploads, rendered slideshow movies
and uploaded music all land in the **App files** library, part of App storage
([Storage](storage.md)). Most of it stays out of the Timeline, Memories, the Home
page, People, the map, every picker and the library filter, the same way a Photo
Inbox does: those files belong to the story, the photo or the tree that made them,
and that is where you meet them. Who sees each one follows the same thing: a
recording is seen by whoever can see its story, a voice note by whoever can see its
photo, a family-tree photo by every member ([Storage](storage.md)).

**Photos uploaded from the family tree are one choice away.** They stay out of the
Gallery unless you ask for them: open **Filter → Libraries** and choose **Family
tree photos** (on its own for just those, or with your libraries for everything).
The photo pickers — for a person, an event, a portrait, a story — always include
them, under Folders → *Family tree*, so a photo uploaded once can be used again.
Portraits the app cut out of a photo never show, so the same face doesn't appear
twice. A photo placed
in a story, an album or a slideshow keeps showing there for those people, and opens
in the viewer as any other. To see everything it holds, open **Control panel →
System Settings → Storage → App storage contents**.

## Photo Inbox

The whole process, from the scanner box to a tidy library, has
[its own guide](photo-inbox.md). In short:

A **Photo Inbox** is a gallery library for photos that are not part of the
collection yet: a box of prints you are re-scanning, or a batch a relative
handed over. An admin turns any gallery library into one with the **Photo
Inbox** switch in the library's settings (the Access tab). Everything that lands
in it stays out of the Timeline, Memories, the Home feed, People and the pickers
until someone decides it stays — face recognition waits too.

Fill it the way you fill any library: drop files into its folder and re-scan,
or upload. Then open **Inbox** in the gallery's row of tabs (it appears once an
Inbox exists; the Home page shows a card while photos are waiting). The review
page groups photos by **delivery** — the top-level folder each batch arrived in
— and selection offers two verbs:

- **Keep** moves the photos into a real library. You choose the library and
  either a folder (with suggestions from the folders it already has) or the
  dated `YYYY/YYYY-MM-DD` layout uploads use. Keep asks rather than guessing:
  a scanned print carries the scan date, not the day the picture was taken, so
  the dated layout is usually wrong for scans. Your last choice is remembered
  for the session. Tags, likes and edits travel with the photo.
- **Discard** moves them to the Recycle Bin on the shorter clock Duplicate
  cleanup uses.

An empty Inbox is a finished review. Keeping or discarding takes the delete
right on the Inbox and, for Keep, the upload right on the destination.

**Copies of what you already have.** After a scan or an upload the Inbox is
checked against the rest of the library on its own: byte-identical files, and
near-identical ones the way [Duplicate cleanup](duplicate-cleanup.md) finds
them, with an incoming scan also matched turned on its side. Only the Inbox's
photos are candidates, so the library is never compared with itself, and the
library's copy is always the one kept. The Inbox page says how many photos look
like copies; an admin works through them on the Duplicate cleanup page, where
each set offers **Replace** (the new file takes the library item's place, and
its albums, tags and people stay put), **Discard incoming**, or **Not the same**
(keep both — the photo stays in the Inbox for a normal Keep). **Replace larger**
does every set whose new copy has more pixels in both directions at once. The
check waits while another cleanup is in progress, and **Check for copies** on
the Inbox page starts it by hand.

**Letting someone drop photos.** A relative without an account can still fill an
Inbox: **Drop link** on the Inbox page mints a link for them. Give it a label
(it names the folder their photos land in), how long it lasts, and a cap on how
many files and how much in total it may receive; **One delivery only** closes
the link after the first batch. The address is shown once, so copy it then. They
open it, see your label and what they may send, pick their photos, and get a
"Received 37 photos" back — nothing more. What arrives waits in the Inbox like
any other delivery, marked with a link icon, and the copy check runs on it as
usual. Links you have handed out are listed in the same dialog and under
**Shared links** on your profile, and any of them can be taken back at once.

## Face recognition

**Off by default, and entirely local** — the models run on your server, nothing is
sent anywhere. An admin turns it on on **Control panel → Applications → Gallery →
Recognition**: under Face recognition, **Libraries** lists every photo library
with its own switch. Beside it are how strongly faces are grouped into people
(**Grouping strength**) and the **People check**, which finds people who are
probably one person in two groups. Scanning one
library's faces again, or removing what was found in it, is on that library's own
page under **Libraries & Scanning**. The work itself is done by the
**isputnik.faces** container beside iSputnik ([Adding the apps](apps.md#faces));
until one is paired the Recognition page says so and the switches stay off. The
same page switches on [search by what a photo shows](photo-search.md).

A member's own **My library** is not on that list of switches: once an administrator
allows it, only its owner turns face recognition on there, and only they see what it
finds ([Your account](your-account.md#face-recognition-in-my-library)).

![The People page: named groups first, then unnamed ones, with the single-photo groups collapsed](images/33-gallery-people.png)

Once enabled, a background job finds faces and groups them into people. You then
name the ones you care about; naming is what makes a group stick. The **People**
view lists them, and a person's page shows every photo they appear in.

**Seeing who is where.** In the photo viewer, the **Show faces** button (the face
icon in the top bar, or the link beside *People* in the details) draws a box around
each face with its name under it. It stays on for the next photos until you turn it
off. With it off, resting the pointer on a person's chip in *People* lights up just
their face.

**Naming one face.** If you can edit the photo, click a box and type who it is, or
choose **Not *name*** when recognition got it wrong. This changes only that face,
so everyone else in a group photo stays as they were. When the face belongs to a
group nobody has named yet, the box ticked by default names the group's other photos
too. What you say here stays put when faces are regrouped or the library is scanned
again.

This is also what connects to the [family tree](family-tree.md): link a family
member to a face group and their profile fills with photos automatically.

### Your own name for someone

Everyone shares one **People** list, and each person in it has one **family name** —
the one everybody sees. You can also keep **your own name** for someone: "Mom" for
the person the family calls Anna. Nobody else ever sees it, administrators included.

On a person's page, the pencil beside the name opens the name with a choice:

- **My name** — yours alone. Leave it empty and save to take yours away.
- **Family name** — what everyone who can see this person sees. This choice is there
  only if you may edit People (you can edit a photo library the family shares).

Wherever you meet that person — People, their page, a photo, the filter, search,
Memories — you see your own name, with the family name on a line under it on their
page. Searching finds them by either name, but your name finds them only for you.

Naming someone in a photo of your own **My library** always gives them your name, not
a family one: a person known only from your photos stays unnamed for everyone else.
Such a person can't be shared with anyone until someone gives them a family name.

## Housekeeping

### Moving a folder to another library

Open the folder in the **Folders** view with a single library chosen in the
library filter, and an administrator sees **Move to another library** beside
Lock folder and Rescan. Pick the library to move into; the box says how many
photos go and the exact folder they land in, which keeps the same path inside
the new library. **Move folder** queues it.

The move runs as a task on the Tasks page. On the same disk it is one rename;
across disks every file is copied and checked by size before the original
goes. The photos keep their ids, so every story, album, slideshow, tag,
person and like that names them keeps working, and the folder locks inside the
folder come along. Until the last file is across, the folder is still where it
was; then it switches in one step, this view refreshes to the folder above,
and a scan of the folder's new home re-reads it. A folder cannot be moved into
a Photo Inbox or a read-only library, onto a folder that already exists there,
or while either library is being scanned.

This is the way to unmix a library: the family videos that landed in the App
files library go to Current Phone; a `Slideshow music` folder left in a family
library goes to App files.

Re-scan after copying files in. Deleting a photo moves it to the **Recycle Bin**
first, so it can be restored until the bin is emptied.

**Locking a folder.** An admin browsing the **Folders** view (with a single
library in scope) can open a folder and press **Lock folder**: from then on
nothing in it — or in any of its subfolders — can be deleted from the app, by
anyone, until it's unlocked from the same place. Locked folders wear a small
padlock on their tile. The lock only stops deleting: viewing, uploading into the
folder, editing details and rescanning all carry on as normal, and Duplicate
cleanup treats the locked copies as the ones to keep. It's the right guardrail
for the folders you'd never want a careless selection or cleanup to touch.

If the same picture has been imported more than once, **Duplicate cleanup** in the
control panel finds it — identical files, near-identical ones, and whole folders
that duplicate each other — and moves what you agree to remove to the Recycle Bin.
It has [its own guide](duplicate-cleanup.md).

Your originals are never modified — rotating a photo or video in the app changes
the generated preview, not the file on disk. (This is why a downloaded original
still has its old orientation.)
