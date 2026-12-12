# Adding the games, video and faces apps

Some parts of iSputnik run in containers of their own, beside the main app:
**Games** (family board and arcade games), **Video** (TV shows and movies) and
**Faces** (the face recognition behind People in the gallery). You
install each one like any other container, then connect it to iSputnik in
**Control panel → Apps**. This guide is for whoever runs the server.

> **Video is in alpha.** Video libraries, the Video page and the
> player are here. MP4 and WebM files a browser plays as they are are sent as
> they are; the rest are converted while they play — usually just the sound
> (AC3, DTS and the like become AAC), the picture too when a browser can't show
> it (HEVC, 10-bit), which takes real CPU. A film with more than one sound track
> has a **Sound** choice under the player's **Settings** (a dub, a commentary), and the next film
> starts in the language chosen last. Subtitles, posters and online metadata
> come next. Each person resumes where they stopped, and
> Continue watching (on Video's **Overview**, Shows, Movies and For you) lists what
> they left halfway and the next episode. The video pages are laid out like the
> TV app: **Overview** leads with a banner of what you were watching, else the
> newest title, over rows of what's new; a show's page has a tab per season over
> its episodes.

## How the apps fit in

- **One way in.** Nobody reaches an app directly. Every request goes to iSputnik
  first — under `/games` or `/video` on the same address — which signs the person
  in, checks they may use the app, and passes the request on. So there is one
  sign-in, one address and one certificate, and every protection iSputnik already
  has (two-factor, rate limits, blocked addresses) covers the apps too.
- **No door of its own.** An app's container needs no port open to the internet,
  and none for people: only iSputnik talks to it. The Unraid templates do
  publish the app's port on your LAN so that iSputnik can reach it there; that
  gives nothing away, since without the secret the app answers everyone 401.
- **A shared secret.** iSputnik signs each request it passes on with a secret the
  app also holds, so the app knows the request came from iSputnik and nobody else.
- **Games is an app, Video is an engine.** Games draws its own pages. Video has no
  pages of its own: iSputnik shows its libraries, shows and movies, and the video
  engine scans the folders, keeps the catalog and plays the files. Video
  libraries are added and shared on **Libraries & Scanning → Libraries** like every other
  library.

## 1. Put the containers where iSputnik can reach them

iSputnik must be able to reach each app by address. Either:

- **A shared Docker network** (compose, or `docker network create isputnik` once
  and set every container to it). iSputnik then reaches an app by its container
  name: `http://isputnik-games:4200`, `http://isputnik-video:4300`. Docker's
  default `bridge` network does **not** resolve container names, so it won't do.
- **Fixed addresses**, for example Unraid's `br0` with a fixed IP for each
  container. iSputnik reaches the app at `http://<its IP>:4200` (games) or
  `:4300` (video).
- **A published port**, which the Unraid templates do by default: the container
  stays on `bridge` and publishes its port (4200 for games), and iSputnik reaches
  it at `http://<your Unraid IP>:4200`. Nothing to create; the other two layouts
  work as well, and the mapping is then simply unused.

## 2. Install the app's container

### Games

On Unraid, install **isputnik-games** from Community Applications (or add the
template from the [isputnik.games repository](https://github.com/isputnikdotnet/isputnik.games)).
Its **Gateway Secret** field is required, so make the secret first: open
**Control panel → Infrastructure → Services**, press **Pair with this server** on the Games card, then **Generate secret** and
**Copy** (it is shown once), and paste it into the field. Keep **Config & Data**
(`/config`) on your appdata share; it holds the matches, scores and the games'
own log of events. Then come back to the same page for step 3: the address is
`http://<your Unraid IP>:4200` as installed.

With compose, add the service from the games repository's `docker-compose.yml`
to the same file as iSputnik, so both share its network.

### Video

The video engine reads your video folders and never writes to them. Give its
container:

| Setting | Value |
|---|---|
| Image | `ghcr.io/isputnikdotnet/isputnik.video` (on Unraid, **isputnik-video** from Community Applications, or the template `isputnik-video.xml` in the [isputnik.video repository](https://github.com/isputnikdotnet/isputnik.video)) |
| `/media` | your video folder, **read-only** (for example `/mnt/user/data/video`) |
| `/config` | an appdata folder: the catalog database and poster cache |
| Network | the Unraid template publishes port 4300 on `bridge`, so the address is `http://<your Unraid IP>:4300`; a shared network or a fixed IP work too |
| `GATEWAY_SECRET` | the Unraid template requires it, so make it first: **Control panel → Infrastructure → Services → Video card → Pair with this server → Generate secret**, then paste it here. Elsewhere it can wait for step 3; the container stops as soon as it starts until it has one |
| `/transcode` | optional but recommended: a fast disk (a cache pool or SSD folder) for converted video that doesn't fit in memory, films kept after watching, titles kept ready and copies for download ([Where converted video is kept](#where-converted-video-is-kept)). Left out, video is converted in memory only and nothing is kept |

Lay the folders out the way Jellyfin and Kodi read them — `Show (Year)/Season
01/Show (Year) S01E01.mkv` for shows, `Movie (Year)/Movie (Year).mkv` for films.
`.nfo` files beside them are read first.

### Faces

The face engine finds the faces in your photos so iSputnik can group them into
people. From version 0.2.0 it also works out what a photo shows, which is what
lets Gallery search find photos by their content
([Finding photos by what they show](photo-search.md)); the two are switched on
separately. It keeps nothing: iSputnik sends it a photo and stores every face,
name and person itself, so there is no folder to mount and nothing of it in a
backup. Give its container:

| Setting | Value |
|---|---|
| Image | `ghcr.io/isputnikdotnet/isputnik.faces` (on Unraid, **isputnik-faces** from Community Applications, or the template `isputnik-faces.xml` in the [isputnik.faces repository](https://github.com/isputnikdotnet/isputnik.faces)) |
| Network | the Unraid template publishes port 4400 on `bridge`, so the address is `http://<your Unraid IP>:4400`; a shared network or a fixed IP work too |
| `GATEWAY_SECRET` | the Unraid template requires it, so make it first: **Control panel → Infrastructure → Services → Faces card → Pair with this server → Generate secret**, then paste it here. Elsewhere it can wait for step 3; the container stops as soon as it starts until it has one |
| CPU threads | optional: all cores but one by default, so the box stays responsive during a scan |

Without a paired Faces container there is no face recognition (since 4.65.1
iSputnik's own image carries no face models): the Recognition page (Applications →
Gallery) says so, and the switches stay off until one is paired. The people,
names and faces already found are kept and keep working — only finding new
faces needs the container. Once it is paired, the next scan uses it, and nothing
is scanned again.

## 3. Connect them on Infrastructure → Services

Everything on iSputnik's side is done here: nothing to change on the iSputnik
container, and no restart. Open **Control panel → Infrastructure → Services** and press
**Pair with this server** (or **Pairing**, once paired) on the app's card.

1. Under **Where the container is**, type the app's **Address** and press **Save
   address**: `http://isputnik-games:4200`, `http://isputnik-video:4300` or
   `http://isputnik-faces:4400` on a shared network, or `http://<its IP>:4200` /
   `:4300` / `:4400` with fixed IPs. It is how
   iSputnik reaches the app, not how your browser does. The **Container** line
   then says whether it answers; *Not answering* means check the address and
   that both containers are on the same network.
2. Under **The shared secret**, press **Generate secret**. It is shown **once** —
   press **Copy**.
3. Paste it into the app container's `GATEWAY_SECRET` (the **Gateway Secret**
   field on Unraid), apply, and let the container restart.
4. Press **Test connection**. **Paired** means the app answers and accepts
   iSputnik's secret.

The address and the secret both work the moment they are saved. iSputnik keeps
the secret encrypted with its server key, so a copy of its database — a backup,
say — doesn't carry it.

**Replace secret** makes a new one; the old one stops working at once, so the app
is unavailable until its container has the new one. **Forget secret** turns the app
off for everyone until it is paired again.

> **Prefer environment variables?** Set them on the iSputnik container instead:
> the address as `GAMES_URL` / `VIDEO_URL`, the secret as `GAMES_GATEWAY_SECRET`
> / `VIDEO_GATEWAY_SECRET` (a long random string, e.g. `openssl rand -hex 32`,
> and the same value as the app's `GATEWAY_SECRET`). A value set this way always
> wins, and Infrastructure → Services then shows it as *Set in this container's environment*. All of
> them are in the
> [configuration reference](https://github.com/isputnikdotnet/isputnik.home/blob/main/docs/configuration.md#apps).

## 4. Choose who may use it, and from where

**Control panel → Security & Members → User Management → App access**, for the chosen app:

- **Access.** Everyone signed in is a member until you change something. The
  **Access** row says who has it; **Change** opens the access window: everyone in
  household and anyone given a role, each with it — **Member** (uses the app),
  **Manager** (also looks after it — its admin pages), or **Denied** to keep them
  out. **Add people or groups** at the top adds someone with the role you choose;
  **Remove access** at the foot of a role's menu takes them off the list, and ticking
  several rows changes them all at once. Take **Everyone** down to
  *No access* to allow only the people you give a role.
  Administrators are always managers. Someone with no role doesn't see the app
  at all: no menu entry, and its address answers as if it weren't installed.
- **From where.** Each thing the app does has its own rule — **Anywhere**,
  **Trusted networks only**, or **Home network only**. Games has *Play* and
  *Manage*; Video has *Browse*, *Watch* and *Manage*. A request refused by a rule
  gets a message saying why ("This works only from the home network").

For Video, which libraries each person sees is set on each library, on **Library
→ Libraries**, exactly as for books and photos.

## 5. Check that it's healthy

- **Dashboard** — iSputnik with a branch to each app: running or
  not, its version, its address, whether it accepts iSputnik's secret and how
  long it takes to answer. Anything wrong is listed at the top.
- **Infrastructure → Logs**, with the app chosen under **Source** — **Events** is what
  the app recorded about itself (refused callers, matches, scans, errors);
  **Server log** is the newest lines of its own log, what `docker logs` would
  show, without a shell on the host.

Starting, stopping and updating an app's container stays where you manage
containers (Unraid's Docker page, or compose). iSputnik only watches.

## Video libraries

Once Video is paired, **Libraries & Scanning → Libraries → Add library** offers **Video**.
Choose whether the library holds **Shows** or **Movies**, then pick its folder:
the picker shows the folders mounted into the video engine, not iSputnik's own.
The engine scans the library straight away; its counts and scan state appear on
the Libraries page. A file still being copied is left for the next scan, so a
half-copied season is never catalogued as something else.

After that, **Scan video libraries** under **Infrastructure → Scheduled jobs**
asks the engine to scan every video library once a night, so films and episodes
copied in during the day turn up by the morning, with their posters and details
and any episodes **Keep ready** should prepare. **Rescan** on a library's page
does the same for one library at once. The same page holds **Tidy the video
app**, at 04:15 to start with: the engine forgets old events, libraries detached
for over 30 days and records of files that are gone, removes kept video past its
**Retention**, and works out film sets and cast & crew again. A Video engine older
than 0.43.0 can't be told when, and tidies itself once a day at the hour it
started; the job says so until the engine is updated.

Deleting a video library removes its catalog from the engine; your video files
are never touched. If the engine is down when you delete it, it lets the library
go on its next sync.

## Converting video

A film a browser can't play as it is (an `.mkv`, sound in AC3 or DTS, an HEVC
picture) is converted while someone watches: the sound alone when the picture
is fine, both when it isn't. The engine keeps a few minutes ready ahead of the
player. **Applications → Videos → Video Streaming** sets how, all on the one page — the
**Hardware & transcoding** card for how it is converted, **Disk & memory** for where it is kept:

- **Viewers at once** (3 to start with): how many people may watch converted
  video at the same time. Once the hardware test has run, the row says what it
  found, with a button to use that number. Each film
  being converted takes a place, and re-encoding a picture keeps a processor core
  busy. One more sees *Too many people are watching right now* with **Try
  again**, rather than everyone stuttering. Films that play as they are don't
  count, and neither does joining a film someone is already watching at the same
  quality (see *Watched together* below).
- **Where converted video is kept** and **Memory for conversion** — see the next
  section.
- **Quality away from home** (*up to 720p* to start with), under **Limits** on
  the same card. Someone watching from
  outside your network gets at most this picture, made smaller while they watch,
  and starts at it; **Quality** under the player's **Settings** lets them pick less. A film
  already under it is sent as it is. At home everyone gets the file as it is,
  and the same menu offers 1080p, 720p and 480p for a weak Wi-Fi corner or a
  phone; the choice is remembered in that browser, one for home and one for
  away. One viewer at 720p needs about 5 Mbit/s of your upload link; a
  Blu-ray rip sent as it is needs 30 or more, which is why the cap exists.

**Watching now**, the first card across the top, opens the list of who is watching
what right now, and how much of it sits in memory and on the disk. A Blu-ray rip whose sound is converted carries its
picture unchanged, so it is the one that fills memory fastest. Changes apply at
once; anyone already watching carries on.

### Where converted video is kept

The few minutes kept ready ahead of each viewer go into memory first: it is the
fastest place, and needs nothing set up. The **Disk & memory**
card on Videos → Video Streaming says what the video container has:

- **Fast disk** with its folder and free space, when the container's
  `/transcode` folder is mapped to a disk of its own. Map it to a cache pool or
  an SSD folder, not the array.
- **No disk for video** when it isn't. On Unraid that is the template's
  *Video Cache (Fast Disk)* field left empty (*Transcode*, under the advanced settings, in an install made before it was renamed): `/transcode` would then be a folder inside the
  container (in `docker.img`), so the engine keeps everything in memory instead
  and prepares no copies for download there. Fill in the field, restart the
  container, and the disk choices below appear.

With a video container new enough to take it, the folder is chosen right there:
**Change** (or **Choose folder**) on that row lists the disks the container can
already see — a folder mapped into it beside your libraries or on the cache
drive — and takes one of them, or a folder on one that you type. Nothing is
chosen for you, and the container's *Config & Data* folder is refused: what is
kept there is backed up, and kept video has no place in a backup. The container makes a folder of its own,
`video-cache`, inside the one you choose and touches nothing else there. The
choice is used from the container's next start, so restart it afterwards; the row
says so until you have. What was kept in the old folder stays there. **As the
container's own settings say** goes back to the template's *Video Cache* field.

Then:

- **Keep converted video** — *On disk (cache)* (the default with a disk): memory
  first, and the disk once memory is full; what is converted all the way through
  is kept and played from the cache next time. *In memory only*: never the disk;
  once memory is full each viewer is kept just a few pieces ahead, and nothing is
  kept. Without a disk, only *In memory only* is offered.
- **Memory for conversion** — shared by everyone watching converted video (a
  tenth of the server's memory, at most 1 GB, to start with). About 300 MB keeps
  a few minutes ready for one viewer. Drag the slider, or type the number beside it.
- **Disk space for kept video (cache)** — the most the kept films and the copies
  for download may take together. Past it, what was used longest ago goes first.
- **Retention** — *Never* to start with: kept video stays until the room runs
  out. Set to a number of days, kept video nobody has used for that long is
  removed, once a day, by the **Tidy the video app** scheduled job.

Everything saves as you change it; a slider when you let go. Two changes delete
kept video at once — less room than is in use, and a shorter retention — so those
ask first and say what goes. **Current usage** under them says what the room holds:
cached videos, downloads, and what is left.

![Videos › Video Streaming: how video plays, then Hardware & transcoding with the GPU, CPU, memory and disk cache in one row, the hardware and limits settings, and Disk & memory](images/125-video-storage.png)

### Watched together, and kept after watching

- **Watched together.** Two people watching the same film at the same quality,
  sound track and subtitles share one conversion: what the first one has made,
  the second gets at once. The list of who is watching says *watched together*.
- **Kept after watching.** With a disk, a film whose picture had to be
  re-encoded is kept once someone has watched it to the end. Next time it plays
  with nothing converted (*kept, nothing converted* in the list), also after the
  container restarts. A film left mostly watched (70% or more) is finished off in
  the background so it is kept too. Films that only needed their sound or their
  container changed are not kept: that is quick to do again.
- Kept films share one room with the copies for download; see
  [Copies for download](#copies-for-download).

### Converting on the GPU

An Intel CPU's graphics (Quick Sync) convert several films at once for little
CPU. To use them, fill in the video container's optional **Intel GPU** field
with `/dev/dri` on Unraid (or pass `/dev/dri` to the container elsewhere). The
engine tries the GPU when it starts, and the **Hardware & transcoding** card says what
it found: the graphics and driver, and which kinds of video they decode. Videos
they can't decode are decoded on the CPU and still converted on the GPU.

- **Where to convert**: *On the GPU where it can (automatic)* is the default; it
  moves a film to the CPU if the GPU fails it, and after three failures in an
  hour sets the GPU aside until you press **Check again**. *On the CPU only*
  never tries the GPU; *On the GPU only* fails rather than falling back, to test
  it.
- **HDR films** (HDR10, HLG) are converted to normal colours, so they don't play
  grey and washed out on an ordinary screen: on the GPU where it can, else on
  the CPU. Picture subtitles (Blu-ray, DVD) are drawn on the GPU where it can,
  too. The page says which.
- The list of who is watching says **GPU** or **CPU** beside each conversion,
  and **HDR** for an HDR film.
- Without the field, or without Intel graphics, everything is converted on the
  CPU as before, and the page says so.

### How fast is it? The hardware test

**Applications → Videos → Video Streaming → Hardware test** (under **Hardware** on the
**Hardware & transcoding** card) answers what the GPU check above can't: whether this server
converts fast enough to watch, and for how many people at once. **Run test** is
at the top of the **Hardware & transcoding** card, with **Test results** beside it
once one has run. The card then lists, under **Converts fast enough**, only the
kinds of film that came out fast enough (before a test it asks you to run one),
and under **Recommended settings** what the test advises — GPU or CPU, and how
many viewers at once — with a tick where your settings already match.

**Run test** converts short clips of six kinds of film, exactly as a player would
get them, on the GPU when there is one and on the CPU:

- 4K HDR to 1080p
- 4K to 1080p
- 1080p HEVC
- 1080p to 720p, for watching away from home
- DivX
- AV1

Each gets a speed in **× real time**: 2× means a two-hour film converts in an hour.
From **1.5×** it is *smooth*; from **1×** it is *tight* (it plays, but a second viewer
or a busy disk can make it buffer); below 1× it is *too slow* and will buffer.

It then runs 4K HDR and 1080p several at a time to find **how many at once** keep
up, and suggests a viewer limit. **Use** sets it; nothing changes until you press it.

A test takes 3 to 5 minutes, a few more the first time while the clips are made.
It won't start while someone is watching converted video, and stops if someone
starts. Downloads being prepared and the search for intros wait while it runs.

The clips are generated, about as heavy as real films (4K at 30 Mbit/s). A 4K
remux of 50–80 Mbit/s converts somewhat slower than the 4K row says.

**Disks**, on the same page, checks each video library's storage: how long its
disks take to answer, and how fast its largest film reads, against what its
heaviest film needs. A first answer of several seconds means a disk was asleep;
on an Unraid user share that is the wait before a film starts, or a page of
posters appears. **Plenty** is at least twice what the heaviest film needs,
**Enough** is at least that, and **Too slow** means that film will buffer when
played as it is. The check only reads and takes a few seconds per library. A
film played recently may read from the server's memory and look faster.

**Earlier tests** keeps the last 20. **Hardware changes** notes when the video
container starts with a different GPU, driver or ffmpeg; after one, the page
suggests running the test again. The last test is also in the diagnostics
report (**Infrastructure → Diagnostics**).

## Posters and descriptions

Pictures saved beside the video files are always shown: `poster.jpg` and
`fanart.jpg` in a show's or film's folder, `Film (Year)-poster.jpg` beside a
film, `<episode file name>-thumb.jpg` beside an episode.

For the rest, give the engine a key from a free TMDB account (themoviedb.org →
Settings → API) on **Applications → Videos → Video Streaming → Posters and descriptions**. It is checked
with TMDB before it is kept and never shown again. After every scan the engine
then fetches posters, backdrops and episode pictures, and fills in descriptions
and episode names where the `.nfo` files have none — an `.nfo`'s own words
always stay.

### Editing a title

Admins have **Edit** on every film's and show's page. Its tabs:

- **Details**: the title, original title, year, the name it sorts by, and the
  description. Each field shows what the `.nfo` file, the folder name or TMDB
  gave it; type over it to change it, or leave it empty to keep what was found.
  Edits stay through every rescan; **Use what was found** hands a field back.
- **Genres**: pick the title's genres from the list kept on **Control panel →
  Applications → Videos → Video genres**. With none picked it keeps the genres that were found.
- **Set** (films): which set the film is in. **As found** keeps the `.nfo`
  file's set, else TMDB's collection; **In this set** puts it into one by name
  (pick one that is there, or type a new name to make a set) at the place you
  give it; **Not in any set** keeps it out, even of TMDB's collection.
- **Lookup**: a title matched to the wrong film or show (or to none) is put
  right here. Search TMDB by name and year and pick the right one; TMDB's words
  are shown beside the title's, and the ones you tick go into Details and
  Genres. **Save** keeps them, with the match: rescans keep that match until
  **Match automatically again**. A film in several parts that TMDB has as a TV
  show (a Soviet miniseries) shows that show's episodes on its parts: their
  names, pictures and descriptions.
- **Pictures**: the **poster** is a `poster.jpg` beside the files first, then
  TMDB's. **Choose from TMDB** shows the rest of TMDB's posters, and **Upload a
  poster** puts your own over both. The **backdrop**, the picture behind a title
  at the top of the overview and on its page, is TMDB's best-voted one with no
  words on it; **Choose another** shows the rest (those with words on them marked
  with their language), or **Pick automatically again**. A picture saved beside
  the files (`fanart.jpg`) wins over TMDB's. Pictures change as soon as you
  choose them.

### Video genres

Films and shows arrive with genres from their `.nfo` files and from TMDB, often
in two languages and several spellings ("Comedy", "Комедия", "Sci-Fi & Fantasy").
**Control panel → Applications → Videos → Video genres** keeps one list of your own, the way
Categories does for books, and decides what each genre a film arrives with
becomes. There are four cases:

| A film arrives with | Because | The film shows |
|---|---|---|
| Comedy | it is a **keyword** of your genre Комедия | Комедия |
| Драма | it is the **name** of one of your genres | Драма |
| Biography | it is not in your list yet | Biography, as it came |
| TV Movie | it is **hidden** | nothing |

- **Add TMDB's genres** starts the list from TMDB's own, named in English or
  Russian, with the other language's names and common spellings as keywords.
- A genre's **keywords** are its other names. One keyword can belong to two
  genres: "Sci-Fi & Fantasy" leads to both Фантастика and Фэнтези.
- **Found genres not in your list** still show on films as they came, so nothing
  disappears before you look. For each: **Add to genre…**, **Make it a genre**,
  or **Hide**.
- **Hidden genres** show nowhere: not on films, not in the filters, not on the
  TV. Nothing is removed from your files, and **×** shows one again.
- **Rename**, **Merge** and **Delete** a genre in its Edit dialog. A renamed or
  merged genre's old name stays as a keyword, so rows on Video that asked for it
  keep finding the same films. A deleted genre's name and keywords become hidden.

Nothing here changes your files, and changes show at once on every screen, the
TV app's too, with no rescan.

## Sets of films

Films that belong together — a trilogy, a series of films, a family's own
"Summer at the dacha 2019–2024" — are grouped into a **set** without anyone
building it:

- **From the `.nfo` files.** A `<set>` in a film's `.nfo` (Kodi and Jellyfin
  write `<set>The Matrix Collection</set>` or `<set><name>…</name><overview>…</overview></set>`)
  puts it in that set. Films whose `.nfo` names the same set — capital letters
  and spaces aside — are one set, even in different libraries.
- **From TMDB.** With a key, a film TMDB knows as part of a collection joins that
  collection, with its description, poster and order. A set named in an `.nfo`
  always wins over TMDB's.

On the **Video** page, a **Sets** row shows every set you can see two or more films of, and
**View → Sets** lists them on their own.
A set's page shows its films in order — by release date, else by year — and one
**Play** that starts the first film you haven't watched yet. A film's own page
says which set it is part of, with the others beside it, and when a film of a
set ends the player offers the next one.

Each person only sees the films of a set that are in libraries they may watch:
someone who sees only *Kids* sees only that part of a set. Films you don't have
are never listed. Films matched before sets came in are asked about their set
on the next metadata pass, which follows every scan.

## Skipping intros and credits

While a show's "Previously on" recap plays, the player offers **Skip recap**, and
while its intro plays, **Skip intro** (**S** does either). When
the credits start, the card for the next episode, or the next film of a set, comes
up with its countdown; **Cancel** lets the credits play on, and pausing stops the
countdown too. A film with nothing after it shows no card, and counts as watched
from where its credits start.

The player knows where they are from, in this order:

- **A mark an admin set** in the player. **Mark intro** in the player's **More**
  (⋯) menu opens a panel under the picture: play or scrub the film to where the intro starts
  and press **Here**, then where it ends, then **Save intro**; the credits the same
  way. A mark is for the **whole season** by default, since intros usually sit at
  the same time in every episode; choose **This episode only** for one with a cold
  open that moves it. An episode's own mark wins over its season's. The coloured
  bar shows the marks as they stand, and **Clear mark** puts back what the files
  say, or what the video app found. Mark only where what it found is wrong.
  A **Recap** is marked the same way, but always for that episode alone: every
  recap is its own length.
- **Chapters inside the file**, by name: *Intro, Opening, OP, Opening Credits,
  Вступление, Заставка, Начальные титры*; *Credits, End Credits, Ending, ED,
  Outro, Титры, Финальные титры*; and *Recap, Previously on, Ранее, В предыдущих
  сериях*. Unnamed chapters say nothing.
- **An `.edl` file beside the video**, named like it (`Episode.edl`), which Kodi
  reads too and intro-skipper tools can write. Each line is `start end action`, in
  seconds or `h:mm:ss`, with action `0` or `3`. A stretch starting in the first
  third of the file is the intro; one from the second half that reaches the end is
  the credits. For a two-minute intro after a one-minute cold open and credits from
  42:00 of a 44-minute episode:

  ```
  60 180 3
  2520 2640 3
  ```

- **What the video app finds by itself**, for everything else, in the background
  after each scan. A show's **intro** is the stretch of sound its season's episodes
  share, wherever each episode puts it after its cold open; it needs three or more
  episodes, and an episode whose opening differs from the rest is left unmarked
  rather than marked wrong. The **credits** are where the picture turns to text on
  black near the end (films too), or a closing tune the episodes share. A
  **recap** is found by picture: its clips are the earlier episodes' own frames,
  so the start of each episode is compared with every episode before it that
  season (a premiere with the end of the season before). The panel says **Found
  automatically** for these; **Find again** looks at the season (or film) afresh.
  A season takes about 15 minutes the first time, most of it reading each
  episode's picture once, so a large library is a while being covered; it is
  looked at once, and again only when its files change. **Control panel →
  Applications → Videos → Video Streaming → Intros, recaps and credits** turns this off for a server
  that would rather not spend the time; what was found before still counts.

An `.edl` wins over chapters and counts as soon as it is there, no rescan needed.
Files where nothing is known play as before.

## The player's controls

While a film plays there is nothing on screen but the film. Move the mouse, tap the
picture or press a key and the title comes up over the top and the controls over
the bottom; about three seconds after the last movement they go again. Paused,
they stay.

- **Play / Pause** — the button, a click on the picture, **Space** or **K**.
- **Back and forward 10 seconds** — the two round arrows, or **←** and **→**. The
  line above them shows where the film is; drag it, or point at it to see the time
  under the pointer.
- **Next** (in a show or a set) starts the next episode or film.
- **Volume** — the speaker mutes (**M**); its line opens beside it under the mouse
  (**↑** and **↓**). How loud is remembered in this browser.
- **Subtitles** — see below.
- **Settings** — **Quality** and **Sound** (where the film has a choice) and
  **Speed**, 0.5× to 2×.
- **More** (⋯) — **Start over**, **Playback information** (what is being sent and
  why — as it is or converted, the picture's size, the sound track), and for admins
  **Mark intro**.
- **Full screen** — the button, **F**, or a double click. Skip intro and the next
  episode's card stay on screen, and it stays full screen into the next episode. On
  iPhones only the phone's own full screen exists, and they don't show there.

## What you have watched

Every poster says where you are in it, and says nothing for a title you never
started:

- **A bar** along the foot of a film or episode you left part-way.
- **A check** in the top corner of one you finished.
- **"8 unwatched"** in the top corner of a show you have started, with a bar of
  how much of it you have seen. A new episode of a show you had finished brings
  the count back.
- On a show's page the season row says **6 of 10 watched**, with a bar.
- **Continue watching** says how long is left of each: *47 min left*.

**Filter → Watched** narrows the video page to *Unwatched*, *In progress* or
*Watched*; pick more than one for any of them.

iSputnik marks a film or episode watched by itself once you reach its credits
(or 92% of it). When it has it wrong — you saw the film at the cinema, the first
four seasons somewhere else, or you want to watch a series again — set it by
hand. The menu offers only what applies:

- **On a poster:** the **⋮** beside its name: *Play*, *Mark as watched* or
  *Mark as unwatched*, *Reset progress* on a film left part-way, *Add to My
  list*, and *Download* for a film.
- **A film's page:** the **⋮** after Play, My list and Download. A film in
  several files is marked as one. *Add to collection* and an admin's *Edit* are
  in the same menu.
- **A show's page:** the **⋮** after Play and My list marks all of it; the
  **⋮** at the end of the season row marks that season (and downloads it); the
  **⋮** beside an episode's name plays, marks or downloads that one.

A whole show or season is asked about first. Marking watched forgets the places
you stopped; marking unwatched puts the episodes back to never seen. Play and
Continue watching follow at once: mark seasons 1–3 watched and season 4's first
episode is next.

The marks are yours alone: each account, and each viewing profile, has its own.
Bars, counts, the filter and marking a whole show or season need video container
0.32 or newer; with an older one a film, an episode or a part can still be
marked on its own page.

## Watching with no connection

**Download**, on a film's page, keeps it on the phone, tablet or computer you
are holding, to watch on a flight or anywhere the server can't be reached. A
show has **Download season** in the **⋮** at the end of its season row, and
**Download episode** in the **⋮** beside each episode's name; an episode kept
on the device says *On this device*. The dialog offers two copies:

- **Optimized for this device.** A smaller picture that takes less room: *480p*
  is suggested on a phone (about 0.7 GB for a two-hour film) and *720p* on a
  tablet (about 1.4 GB); pick another if you like. The server prepares this copy
  first, which takes a while — the dialog says about how long. **You don't have
  to wait for it:** close iSputnik and come back later. The copy will be waiting
  in **Downloads**, and comes down by itself as soon as the app is open on that
  device. Tick **Email me when it is ready** to be told (when email is set up
  and your account has an address).
- **Full copy.** The file as it is, however large. Nothing to prepare, so it
  starts at once.

Good to know:

- **A copy prepared once is kept on the server**, so the next person who wants
  that film at that quality gets it at once. See *Copies for download* below.
  A film an admin keeps ready, or one someone has watched to the end, is
  usually ready at once too.
- **It may wait for the night.** An admin can have downloads prepared only at
  night, or only when the server is quiet; *Downloads* then says *Waiting for
  the night to be prepared* or *Waiting for a quiet moment on the server*.
- **There is a limit to how many you can have waiting** (10 to start with). Ask
  for the next one when one is ready.
- **No disk on the server:** when the video container has no disk for copies,
  an optimized download is converted while it comes down instead, which needs
  the app open from start to finish.
- **The download itself needs the app open**, and carries on where it stopped if
  the screen locks or the connection drops. One film downloads at a time.
- **Downloads wait while you watch** something from the server.
- **Play it** from the film's page as usual, or from **Downloads**. A downloaded
  film plays from the device even at home, so it starts at once. With no
  connection, open **Downloads**: the video pages themselves need the server.
  Where you stopped is remembered on the device and sent to the server when it
  is next reachable.
- **What is kept:** the picture at the quality chosen, the sound track in the
  language you last picked in the player, and the text subtitles. Subtitles that
  are pictures (Blu-ray and DVD ones) are not.
- **Remove it** with the *Downloaded* button on its page or the bin on
  **Downloads**. Only the copy on that device goes.
- Away from home the choices stop at the admin's **Quality away from home**,
  which may leave no full copy on offer.

Downloads belong to the browser or installed app they were made in, and to the
person signed in there: another device, or another account on the same device,
has its own.

### Copies for download

**Applications → Videos → Video Streaming** is where an admin sets how much room the video
app's kept video may take — **Room for kept video** on the **Disk & memory** card,
with a bar under it for what that room holds — and **Kept films and copies**, on
**Video Downloads**, opens the list of what is kept:

- **Copies** prepared for download, and **Kept after watching** — the films kept
  once someone watched them to the end, with *watching now* beside one in use.
- **Kept ready** — the titles an admin keeps ready (see below), how many of
  their episodes are ready, and what they take. Each opens its page.
- **Room for kept video, GB** — one room for copies and kept films together (50
  GB on a new install; an existing one keeps the size it had). Past it, whatever
  was used longest ago is removed first; never a film being watched, nor a title
  kept ready. A copy of a file that has since changed is made again.
- **Remove copies and kept films** empties it, but leaves films someone is
  watching. Your video files and what people have already downloaded are not
  affected.

![Video Downloads › Copies for download: the copies kept, Kept after watching and Kept ready](images/126-video-kept.png)

A copy whose picture is re-encoded is made the same way as watching it, a stretch
at a time, into the same kept film, then put together into one file in seconds.
So a copy and the kept film come from one piece of work, and a copy stopped by a
restart carries on where it was. Copies are made on the GPU when the video
container has one (*Converting on the GPU* above), otherwise on the CPU at low
priority and with half its cores; a job stands still while anyone watches
converted video, and carries on after.

This needs the video container's `/transcode` folder mapped to a disk (see
*Where converted video is kept*), and video container 0.35 or newer.

### Keep ready

An admin can have a film or show converted ahead of time and kept, so it plays
with nothing converted and downloads at once. On a film's or show's page open
the **⋮** after Play and choose **Keep ready…**; for one season, choose **Keep this
season ready…** in the **⋮** of its season row. Then:

- **Qualities** — 1080p, 720p and 480p; 720p is ticked to start with, which suits
  phones and watching away from home. A quality the film already fits plays as
  it is, so nothing needs keeping for it.
- **New episodes too** (shows and seasons) — episodes added later are kept
  ready as they arrive.
- The dialog says how far it has got (*4 of 10 kept*, the one being made), and
  **Stop keeping ready** ends it. What was made stays until the room needs it.

![The Keep ready dialog on a film's page: 1080p, 720p and 480p switches with 720p on, Cancel and Keep ready](images/128-video-keep-ready.png)

The work is done in the background by the same queue as copies for download
(see the next section). Titles kept ready are never removed to make room; a
choice that wouldn't fit says so, with what it would take and what the room
allows. Only admins see **Keep ready**.

### When downloads are prepared

**Applications → Videos → Video Downloads** sets when the
video app does its background work — copies for download, titles kept ready and
films finished off after watching — and its **Queue** row opens what runs and waits.

- **Prepare** — *Right away* (the default), *When the server is idle* (nobody
  watching converted video and the server not busy for two minutes), or *Only
  at night* between a **From** and **Until** time (which may pass midnight). Work
  under way when the window closes or the server gets busy stops and carries on
  later where it was.
- **Jobs at once** — 1 to start with; 2 suits a server with a GPU.
- **Downloads waiting per member** — how many prepared copies one member may
  have waiting at a time (10 to start with). Admins aren't held to it.
- **Download speed away from home (Mbit/s)** — a limit for all copies going
  outside your network together, so streaming keeps its share of your upload
  link. 0 for no limit. Watching is never slowed by it.
- **Queue** — what runs and what waits. The **⋮** beside each has **Run now**
  (whatever the time or load), **Move to the top** and **Take off the queue**.

![Videos › Video Downloads: how downloads work, the queue and kept copies, and the download rules — when copies are prepared, jobs at once, downloads waiting per member and download speed away from home](images/127-video-downloads-prepared.png)

## Subtitles

Subtitles inside a film and subtitle files beside it — `Film (Year).srt`,
`Film (Year).ru.srt`, `Film (Year).en.forced.srt` (SRT, ASS or VTT) — appear in
the player's **Subtitles** (CC) menu, named by language. Text subtitles show over the
film as it plays. Blu-ray and DVD subtitles are pictures no browser can show, so
the engine draws them onto the film, which then counts as converted video. The
language chosen last is picked again for the next episode.

## Backups

**Full** and **minimal** backups (Control panel → System Settings → Backup) also ask
each paired app for a copy of its database and keep it inside the same zip — the
games' matches and scores, the video catalog and watch progress. Media files and
an app's caches are never included. If an app can't hand its database over, the
backup still finishes and its log line says which app was left out and why.

## Turning an app off

- **For the menu only:** Control panel → Applications → **Games** or **Videos** → Setup,
  and switch **In the menu** off. The app disappears for everyone; nothing is deleted.
- **For good:** on Infrastructure → Services, clear the app's address and press **Forget
  secret** (or remove `GAMES_URL` / `VIDEO_URL` from the iSputnik container if
  you set it there), then remove the app's container.

## When something goes wrong

| What you see | What it means |
|---|---|
| Dashboard: **Not answering** | iSputnik can't reach the address. Check the container is running, the address and port, and that both are on the same network (not Docker's default `bridge`). |
| Dashboard: **Secret refused**, or members see "Not signed in" in the games | The two secrets differ. Generate a new one on Infrastructure → Services, paste it into the app's `GATEWAY_SECRET` and restart the app. |
| Infrastructure → Services: **Set in this container's environment** | The address (`GAMES_URL` / `VIDEO_URL`) or the secret (`GAMES_GATEWAY_SECRET` / `VIDEO_GATEWAY_SECRET`) is set on iSputnik and wins. Keep it, or remove it and restart iSputnik to set it on Infrastructure → Services. |
| Video settings: **No disk for video** | The video container's `/transcode` is not mapped to a disk, so video is converted in memory only and nothing is kept. Map it to a cache-pool or SSD folder and restart the container. |
| A rule refuses everyone from outside | Behind a reverse proxy whose trust isn't set up, every visitor counts as outside. Set `TRUST_PROXY` — see [Exposing your library to the internet](exposing-to-the-internet.md). |

## Checklist

```
[ ] App container where iSputnik can reach it: its published port, a shared network or a fixed IP
[ ] Infrastructure → Services: address saved, and the Container line says it answers
[ ] Infrastructure → Services: secret generated, pasted into the app's GATEWAY_SECRET, app restarted
[ ] Infrastructure → Services: Test connection says Paired
[ ] Security & Members → User Management → App access: who may use it, and from where
[ ] Video: media folder mounted read-only, libraries added on Libraries & Scanning → Libraries
[ ] Video: /transcode mapped to a fast disk, and Videos → Video Streaming shows the Fast disk under Disk & memory
```
