# The control panel

Everything an administrator runs the server with. **Control panel** sits at the
right of the top bar, beside the menu with your name on it, and only administrators
see it. Inside the panel that link steps aside; **Home** at the top of the panel's
own nav is the way back out.

It opens on the **Dashboard**, which **Dashboard** at the top of the nav always
brings you back to; a row across its top also opens **Sign-ins** and **Sign-in
locations**. Under it are five groups:

| Group | What it holds |
|---|---|
| **Infrastructure** | Services (the containers beside this server), Video streaming, Tasks, Scheduled jobs, Logs, Diagnostics, Activity |
| **Libraries & Scanning** | Libraries — their folders, scanning rules and schedules — and Library statistics |
| **Applications** | Gallery, Videos, Ebooks, Audiobooks, Stories, Family Tree, Games and Shared tools, each with everything about it in one place |
| **Security & Members** | Two sections: **User Management** (Users, Groups, Invite links, App access, Photo sharing) and **Security Policies** (Overview, Policies, Trusted networks, Blocked IPs) |
| **System Settings** | Appearance, Email, Notifications, Storage, Maps, Backup, Recycle Bin, Quotes, About |

The group you are in opens in the nav and lists its pages underneath; under
**Applications** it lists the applications, and under **Security & Members** its two
sections, each with a short row of tabs across the page. Every page has its own address, so any
page here can be bookmarked, linked to, or opened in a new tab.

> **Rearranged.** The panel used to sort pages by kind, so Gallery's duplicate
> cleanup was under Maintenance, its maps under Settings and its phone backup under
> Library. Now each application keeps everything about it in one place, and the
> system-wide pages are grouped by what they are about. Old bookmarks still land on
> the right page.

## Finding things

**Search…** under the nav — or **Ctrl+K** (**⌘K** on a Mac) from anywhere in
the control panel — searches every page *and* the settings on them. Typing `smtp`
goes to System Settings → Email; `lockout` goes to Security & Members → Policies and scrolls to the
lockout card, which flashes so you can see which one it means; `duplicate` goes to
Applications → Gallery → Duplicate cleanup. Arrow keys move through the results, Enter opens one.

Use it rather than hunting through tabs. It's usually faster even when you know
where a setting lives.

**One page usually leads to the next.** Where a task carries on somewhere else, the
page links there, already narrowed to what you were looking at: a library's scan
to its tasks, a failed task to its library and the schedule, a finished cleanup to
what it put in the Recycle Bin, a sign-in you're looking into to that address's
(or that person's) logs and the Block dialog. These are ordinary links, so Back and "open in new tab"
work.

**On a phone** the left-hand nav becomes one row: **Home**, a button naming the
group and page you're on, and search. The button opens a menu of every group and
its pages, scrolled to where you are.

---

## Dashboard

Is the server well, and is anything waiting on you? The panel opens here.

![The Dashboard](images/60-dashboard.png)

Five sections, from the top, each leading to the page that acts on it:

1. **Needs attention** — what wants you, worst first: a container down, a drive
   running low, no recent backup, failed tasks, errors in a container's log, a run of
   failed sign-ins. Each row says how urgent it is, what is wrong with a line of detail
   under it, and the button that deals with it (**Open connection**, **Inspect
   storage**, **Open backups**…) — with a second where there is one (a container's
   **Logs**, the **Recycle bin** for a full drive, **Blocked IPs** after failed
   sign-ins). When nothing needs you, one line says so.
2. **Running services** — a tile for iSputnik and one for each container. iSputnik's
   shows its addresses on your network with the port, its public address, version,
   uptime, how many are signed in, memory and database size; a container's shows the
   address iSputnik reaches it on, the path members use (`/video`), its version and
   how fast it answered. A tile opens that service's card on [Services](#services).
3. **Storage** — one bar per drive. Folders on the same drive, even in different
   containers, share its bar and are named on it, so a drive never appears twice. The
   bar is split by what uses it: library media, app data, thumbnails and cache,
   backups, the Recycle Bin, and **Other files** — space on the drive this server does
   not manage, since a disk may hold anything. Choose a drive to see each of those with
   its size (each leads to its page), the folders and libraries on it, and **Growth**:
   how much it filled over 30 days or 12 months, from a measurement the server takes
   once a day, shown once two days have been measured. A library's size comes from its
   scans; other folders are counted in the background, so right after a start the page
   may say some are still being measured. Low space turns a drive's numbers amber, then
   red, and adds it to Needs attention. Below the drives, **Last backup** has a row for
   Home and one for each container, each a door to its backups. Where files live, and
   the rules for them, are set on [Storage](#storage).
4. **Usage** — what was opened and uploaded over 7 days, 30 days or 12 months, for
   everything or one application, and the most active members; a member opens their
   own log, for that application if one is chosen. **Usage by member and application**
   opens [Activity](#activity).
5. **Current work** — scans, syncs, imports and backups running or queued, with their
   progress. **Progress and logs** opens them on Tasks; **Cancel** stops one.

---

### Alerts

The Dashboard's second tab: what needed an administrator lately, kept in the app
whether or not email is set up. A count on the **Control panel** link (in the top
bar, the sidebar and, on a phone, the Profile menu) says how many are open; it is
red while any is critical. The Dashboard itself opens with the worst three.

- **What raises one:** addresses blocked for attacking the server (critical when
  they tried to sign in, information while only scanners probe), an account
  locked, repeated wrong two-factor codes, a new administrator, two-factor sign-in
  turned off (critical for an administrator), a device linked from outside the
  home network, a library folder that can't be found or is slow, a failed scan,
  a failed or week-old backup, a drive under 5% or 10 GB free, a container
  that stops answering or refuses this server's pairing, and a scheduled job that
  failed three runs in a row. The server checks its health every ten minutes.
- **Documents locked:** while document encryption is set up and nobody has
  unlocked, no one can open any document. After a restart (or when the server
  could not read its remembered key) that is a warning; when an administrator
  pressed **Lock**, it is information naming who. **Unlock documents** opens the
  encryption card, and the alert clears the moment someone unlocks.
- **A new release:** once a day the server asks GitHub which version is the
  latest and says so when it is newer than yours; **See what's new** opens its
  release notes. Nothing about your server is sent.
- **Once a day,** an information alert counts the papers and photos that look
  sensitive and are kept as plain files, by kind, and says how many are new since
  the day before; it opens again only when new ones turn up. Each administrator
  sees only the libraries they may open, and never which papers: **Show the
  papers** opens Documents filtered to them.
- **One alert per thing:** a repeat counts on it ("3 times, since … last …")
  instead of adding another.
- **They clear themselves** when the problem goes — the folder is back, a backup
  is made, the space is freed, an hour passes without a new block — and stay a
  month, greyed, under *Cleared or dismissed lately*.
- **Dismiss** the rest. One administrator's dismiss is everyone's, Activity says
  who, and an alert comes back if its thing happens again.
- **Alert settings** (the button beside Refresh, or System Settings › Alerts):
  - **Daily summary**: one email a day, at the time you choose, to each
    administrator with anything open in their list. It is off until you turn it
    on, and needs Email set up. Critical alerts are emailed as they happen either way.
  - **Tell me about new releases**: the daily check above, on by default.
  - **Alerts to raise**: turn off any kind nobody needs to hear about. A kind
    turned off is never raised, and what is open of it is cleared.

### Sign-ins and Sign-in locations

Two more tabs at the top of the Dashboard, after Alerts (they were under
Security & Members until the Dashboard took them in).

![Dashboard › Sign-ins: attempts, successes and failures for the chosen window, and the devices still signed in, by person and kind](images/130-sign-ins.png)

- **Sign-ins** — who got in, from where, and what is
  still signed in. Pick a window (1h, 7h, 24h, 7d, 30d, or a custom start and
  end) and everything below follows it: cards for attempts, successes (with the
  methods behind them) and failures (with any addresses blocked in that window),
  and how many people signed in from how many addresses.

  Under the cards, the two halves of "who is at the door" share one card, with a
  count on each so you can see what is in the half you are not looking at:

  **Devices still signed in** — every live session, a display, phone, tablet or
  computer, who it belongs to, its address, when it was last seen and when it
  expires, with a revoke button on every row but your own. That is where you go
  when a laptop is lost, or when a sign-in alert names a device you don't
  recognise. Above the table, a bar per person split by device kind — who is
  holding the sessions, which fifty rows only answer by scrolling — and the
  counter chips, which both count each kind and narrow the panel to it.

  **Sign-ins in this range** — the chart of successful against failed sign-ins
  over the window, and under it every attempt in it, 10, 20, 50 or 100 rows to a
  page, and it remembers which you picked. A row shows the address with the
  person under it (for a failed attempt, the account whose name was typed), the
  device it came from, the method as an icon (hover for its name), the result
  (**Locked out** when the lockout refused the attempt before checking anything),
  and — with an AbuseIPDB key set under Security & Members → Policies — a
  coloured reputation light: one shield whose colour is the signal: green for a
  clean address, amber for one with some history, red for one the community calls
  abusive, an outlined shield for an address nobody has checked, and a muted
  house for your own network. Hover it for the score and where the address sits.
  The arrow at the start of a row opens the full record underneath it: user,
  address, device, method, result, time, the event name, the logged detail, and the
  reputation in words with a **Check with AbuseIPDB** button when that address has
  never been looked up. Nothing is sent to AbuseIPDB until you press it, and local
  addresses are never sent at all. Click IP address, User, Method or Time in the
  heading to sort by it, and again to reverse it. Only the newest few hundred
  attempts are kept in the panel; the count beside the tab is the true total for
  the window, and Logs holds the rest.

  Three tables follow the card. **Addresses** is one row per address with its
  location, how many connections and failures came from it, whether it is
  blocked, and any scanner traffic counted against it. **People** is the same by
  person, with the methods they used. A failed attempt counts against the account
  whose name was typed, so the person someone is guessing at shows up with their
  failures beside them; a name that matches no account gathers under "Not signed
  in" rather than being hidden. When the lockout has shut an account, its row says
  **Locked out now** and offers an unlock button, the same rescue as Security & Members → Users.
  **Names tried** appears when a stranger has been guessing: the sign-in names
  they tried that belong to no account here.

  **Narrowing it.** Everything above answers one scope at a time, shown as a chip
  at the top: everything by default, or one country, town, address or person.
  **Filter** sets it by hand, and the arrow at the end of any row on this page —
  or on the Sign-in locations tables, the Logs page, or Security & Members → Blocked IPs — dives
  into that address or person. The scope lives in the address bar, so a dive can
  be sent to somebody, and Back walks up out of it. The ✕ on the chip returns to
  everything.

  Narrowed to one address, a line under the chip offers the usual next steps:
  **Everything this address did, in Logs**; **Block this address**, which opens
  Blocked IPs with the Block dialog filled in (not offered for your own network or
  an address already blocked); and the lockout and auto-block settings. Narrowed
  to one person, it offers **Everything they did, in Logs** — Logs filtered to
  that person's account, so two people with the same name stay apart.

![Dashboard › Sign-in locations: countries, home and outside counts for the chosen window, and the map with the Home marker](images/131-sign-in-locations.png)

- **Sign-in locations** — where sign-ins came from, over the window you pick: a world map
  shaded by how many connections each country sent, and a table of countries with
  connections, failures and how many distinct addresses were behind them. Sign-ins
  from inside your own house are counted separately as "Home network" rather than
  being dropped, so the numbers always add up to what Sign-ins shows — the
  line under the map spells that out: how many sign-ins the range holds, how many
  the map could place, how many came from your own network, and how many no
  database could place.

  Countries are worked out on your server from a database file, so no address is
  ever sent anywhere to draw this. Nothing is fetched until you ask: turn on
  **Sign-in locations** on System Settings → Maps (see [Maps](#maps)) and it fetches DB-IP's Country
  Lite database (about 8 MB, free, no account) into your data folder. Until then
  the map still draws, with a notice whose button opens it. That download is the
  only outbound call; lookups after it never leave the machine. Worth fetching
  again every few months, since addresses move between networks. The databases
  themselves are on the **Sign-in locations** card on the Maps page, which
  **Location database** opens.

  **Want town-level detail?** That database is yours to choose. Download any
  city-level database you like — DB-IP City Lite or MaxMind's GeoLite2-City,
  whichever licence suits you — and give it to the server from the **Towns** part of
  the **Sign-in locations** card on the Maps page: **Link** to paste its download
  link and let the server fetch it, or **Upload** to pick the file from your
  computer. Dropping the `.mmdb` straight into the `Locations` folder of Map data
  works too. A `.mmdb.gz` from the vendor
  is fine either way — it is unpacked here — and a file that turns out not to be a
  database is refused rather than kept. It is picked up on the next lookup with no
  restart and nothing to configure, a city database always wins over the country
  one, and
  each town appears as a gold dot on the map (named in your own language, like
  photos are, once **Photo place names** is on under [Maps](#maps)) — placed from its coordinates and
  sized by how many connections came from it — with a **Towns and cities** table
  under it. The app never fetches these
  itself: they run from 70 MB to 400 MB and their terms are yours to accept.
  **Where is home?** Your own network never leaves the house, so no database can
  place it — but you can. Use **Set home location**, the second button under the
  map, click the spot, and give it a name ("The house", "Nan's flat"). Your own
  connections then get a ringed dot of their own, and the count card and table row
  take that name. It is stored on your server for that one purpose, never sent
  anywhere, and **Take it off the map** removes it again.

## Infrastructure

What runs, whether it is connected, and what it has been doing — one page each for
the whole server. Every application links to Tasks, Scheduled jobs, Logs and
Activity already narrowed to itself.

### Services

It opens with how the pieces connect — iSputnik, the gateway that signs every
request, and a branch to each container with its address and how it answers — then
a card for this server and one for each container beside it — Video, Faces, Games:
whether it is up, its version, how fast it answers and what uses it, with **Test
connection** and its **Logs**. **Pairing** on a card opens that container's own page:
its address, its pairing secret, and **Forget**. Setting them up has
[its own guide](apps.md).

### Video streaming


Videos that are slower to start than they need to be.

An MP4 keeps a small index of itself — where every frame is — and most phones and
video editors write that index at the *end* of the file, after the picture. Nothing
can start playing until a player has it, so before the first frame appears the
player has to reach all the way to the end of the file and fetch it. At home you
may not notice. Over the internet, or on a phone, it is a pause before anything
happens, on every video, every time.

This page lists the videos in that state, the ones that can be fixed first and the
biggest of those at the top, and **Optimise** rewrites one with its index at the
front. The picture and the sound are copied across
exactly as they are — nothing is re-encoded, nothing loses quality, and the file
stays the same size. It takes a minute or two for a large video and runs in the
background, yielding to any scan already going; follow it on **Tasks**.

This is the one thing in the app that changes an original file, so it only ever
happens when you ask for it — there is no schedule. The new file is checked against
the old one first (same tracks, same running time, index in front) and only then
replaces it; if any check fails, the original is kept exactly as it was. A video in
a [locked folder](libraries.md) or in a library the app only reads is listed with
the reason, and left alone.

A rewrite can also fail. Some cameras write a track an optimised copy cannot keep,
and the app won't drop a track to make a file fit. Such a video is marked **Couldn't
be rewritten** with the reason beneath its name, and **Optimise all** passes over
it from then on; **Try again** asks for that one video. Choose **Can't be optimised**
in the menu above the list to see them all together.

Videos already written this way never appear here, and nothing new needs doing
after a video is optimised once.

### Tasks

Scans and other background work. Four cards say what is running,
what is queued, how many tasks failed this week, and when the last one
finished; a row under them says when the next scheduled run is due and opens
Infrastructure → Scheduled jobs. Running and queued tasks sit in their own tables
with live progress and a cancel button. The finished history can be narrowed
to failures only, to one kind of task, or to one library — so "which scans
failed, and where?" is a filter, not a scroll. A failed row's error opens
underneath it, with links to where a failure is usually put right: the library
the task was working on, and Scheduled jobs.

The filters live in the page's address, which is how **Follow on Tasks** — on the
Libraries page while a scan runs — opens straight onto that library's tasks, and
how a filtered view can be bookmarked.

**Application** narrows the page to one application — its running tasks too — the
way an application's Overview opens it.

### Scheduled jobs

The recurring work, one row each: scanning each library type for new files, scanning
new photos for faces, looking for duplicate photos, purging missing photos, cleaning
task history, purging expired recycle bin items, converting unplayable videos,
tidying the thumbnail store, scanning the video libraries and tidying the video
app (both are asked of the Video engine, which does the work), and the two
backups — full and minimal — that the Backup page shows as well.
Sensible defaults ship enabled, except the two backups, which are off until you
choose one; the face scan runs after the nightly library scans so the day's new
photos are already cataloged.

None of them ever removes something ahead of its time. **Purge expired recycle bin
items** takes only what has outlived the window it was given when it was deleted —
emptying the bin outright stays a button on the Recycle Bin page, where you can see
what you're about to lose.

Jobs are grouped by what they look after — the system chores, then the gallery,
videos, ebooks, audiobooks and documents — one row each, saying how often and when it runs (*Weekly on
Sunday, 03:30*) and flagging a last run that failed. The switch at the end of a row
turns that job on or off right there. **Application** narrows the list to one
application's jobs, the way **Scheduled jobs** on an application's Overview opens
it; the system chores belong to none, so they are left out while it is set.

The rest of the row opens the job: what it does, its switch, **Repeat**, **Day** and
**Time**, when it last ran and what it reported, when it runs next, and **Run now**.
There's no Save button: a change to the cadence, the day, the time or the switch is
saved as you make it, and "next run" updates to match.

**Run now** starts a job immediately, whatever its schedule says — and keeps
reporting until the work is genuinely finished. That matters because most of these
jobs don't do the work themselves; they queue it. A photo library scan hands off to
the scanner and returns in milliseconds, while the scan itself may run for an hour.
So the button says *Running…*, and the message at the top of the job's page says what was queued
with a link straight to **Infrastructure → Tasks**, where you can watch the progress bars.
When the last queued task finishes, the message says so. Jobs that do their work on
the spot — purging expired recycle bin items, purging missing photos — simply report their
result and are done. Only one job can be started by hand at a time; several of them
skip themselves anyway when another heavy task is already running.

### Logs

The activity history: who signed in, what was scanned, what was deleted, what an
administrator changed. This is where you look after a security alert, to see
what actually happened.

The picker at the top chooses whose: **Home** (this server) or a container (Games,
Video, Faces). Each has the same two tabs: **Events**, what it recorded someone
doing, and **Server log**, the newest lines the program printed, as `docker logs`
would show them. Everything below is about this server's Events.

Pick a window first — **All** for the whole archive, or the same 1h … 30d and
custom presets the dashboard uses — then search, filter by event (each event by
its full name, so "auth.login_failed" is a filter of its own), by user, or by
address, and click a column heading to sort by it. The arrow at the start of a
row opens the whole record underneath. A person's name or an outside address in
a row is a link into their Sign-ins dive. The download button exports exactly
what is on screen — every row matching the window, filters and sort, not just
the page — as a CSV, and the bin button clears records older than an age you
choose at the moment of deleting; the Dashboard tells you when they've grown
large enough to be worth it.

**What the app records about visitors.** Most entries here carry the address the
request came from, and that includes people without an account: a guest who opens
or downloads from a share link, or sends photos through a drop link, is logged
with their address like everyone else. Sign-in attempts (what Dashboard → Sign-ins
reads) and signed-in devices keep their addresses too. Two things to know if you
share links outside the house:

- **Nothing here expires on its own unless you ask.** Log entries stay until you
  clear them with the bin button above (it offers 365 days, and you can pick any
  age); the bin clears this page only. For a standing limit, turn on **Prune the
  activity log** under Scheduled jobs: once a month it deletes log entries *and*
  sign-in attempts older than 365 days (the `ACTIVITY_LOG_RETENTION_DAYS` setting
  changes the window). It ships off because the Dashboard's all-time figures read
  the same history. The device list is never pruned — revoke devices under Profile.
- **The server's own output logs every request** with the visitor's address, and
  how long that is kept is up to Docker, not the app. The stock `docker-compose.yml`
  keeps five files of 10 MB each; setting `LOG_LEVEL=warn` stops the per-request
  lines altogether — see the
  [configuration reference](https://github.com/isputnikdotnet/isputnik.home/blob/main/docs/configuration.md).

Addresses are placed on the map from a database on your own server. With an
AbuseIPDB key set under Security & Members → Policies, an address is also sent to AbuseIPDB
when it gets blocked automatically or when you ask for a check; without a key,
none is.

**Application**, in the filter, narrows the log to one application's events; an
application's Overview opens it that way.

### Diagnostics

One card for each part of iSputnik — this server, then each container (Games, Video,
Faces): what it is and its version, one line of how it is, and its state (**Healthy**,
**Attention**, **Not answering**, **Not set up**). Under that:

- **Diagnostic mode** — **Normal**, **Detailed** or **Full**: how much that part
  writes to its log. Detailed and Full last an hour and then go back to Normal by
  themselves; while one is on, a **⏱ timer** beside the switch sets 15 minutes, 1 hour
  or 4 hours (starting again from now) and says until when. Normal ends it at once.
  The modes and their timing are explained at the foot of the page. Greyed out for a
  part that isn't set up.
- **Open details** — that part's own page: its checks, tests and logs. A container
  that isn't set up shows **Pair now** instead, which opens its pairing.

**iSputnik's page** (this server) has tabs, laid out the same way as Video's:

- **Overview** — **At a glance**: eight cards, looked at again every 30 seconds:
  how busy the CPU is, the server's free memory, how much memory iSputnik itself
  uses, how long it has been running (and its version), how many libraries there
  are and whether any needs attention, the last backup, how many of the containers
  set up are answering, and the system it runs on. Under the cards, **Other
  containers**: how fast each answers and how many requests went to it today.
  Beside the cards: **Diagnostic mode** and **the newest saved reports**.
- **Tests** — **Check folders** (how fast each library's folder answers, and
  whether a sleeping disk had to wake), **Verify backup** (opens the newest backup
  and checks it is whole) and the **speed to this device**. Beside them, the recent
  runs.
- **Server log** — the newest 200 lines this server printed, as `docker logs`
  would show them, with **Diagnostic mode** beside it.
- **Reports** — the saved reports.

Beside every tab of iSputnik's and Video's pages (except Video's **GPU tests**
and **Live sessions**, which need the width), **Events and tasks** links to:

- **Events:** what was recorded someone doing (sign-ins, scans, changes), on
  Infrastructure › Logs.
- **Activity:** plays, scans and uploads over time.
- **Tasks:** what is running, waiting or failed.

Each opens filtered to that part: from Video's page, Video's events, activity and
tasks only; from iSputnik's, this server's, for every application. The **Server
log** is different: it is what the program itself printed, the first place to look
when something fails.

**Games' and Faces' pages** have the same shape while the container answers:
**Overview** (four cards: its state, version, how fast it answers, and the
requests this server passed to it today, with how many failed and when the last
one did, then its **Pairing**), **Server log** and **Reports**, with the same side
column. A container that isn't set up, or isn't answering, shows only its
connection and how to pair it.

**Video's page** has tabs:

- **Overview** — the long cards first:
  - **At a glance:** eight cards showing how things stand, looked at again every
    30 seconds:
    - how busy the CPU is;
    - how many are watching, and how many of those are converting;
    - how much is being sent;
    - the server's free memory;
    - the conversion settings (GPU or CPU, how many at once, the quality away
      from home);
    - the memory set aside for conversions, and how much of it is in use;
    - the disk for conversions;
    - how many films are kept ready, and their size.
  - **Hardware:** three tiles, each with a picture.
    - **CPU:** its model and how many threads it has.
    - **Memory:** how much there is and how much is free.
    - **GPU:** which one it is (an Intel Arc card, Intel's older or newer built-in
      graphics, AMD or NVIDIA), and whether it is passed to the video container.

    Under the tiles, the formats are labels in four groups:
    - **Hardware decoding:** H.264, HEVC (and its 10- and 12-bit kinds), VP9
      (likewise), AV1 (and AV1 10-bit), MPEG-2, VC-1 and MJPEG.
    - **Hardware encoding:** what the GPU could encode. Conversions always make
      H.264.
    - **Software fallback:** what only the CPU plays: DivX/Xvid, VP8, H.264 10-bit,
      and VVC where the video engine's ffmpeg has it.
    - **Additional capabilities:** HDR → SDR tone mapping, hardware scaling,
      subtitles drawn in on the GPU, and 4K.

    A label lights up green where the GPU does it; the rest the CPU does, more
    slowly. The labels come from the GPU check the video engine runs when it
    starts, so no test has to run first. **Check again** runs the GPU check now.

  Beside the cards, in a narrow column: **Diagnostic mode** and **the newest saved
  reports**.
- **GPU tests** — the hardware test: how fast each kind of film converts on the
  GPU and the CPU, and how many can watch at once.
- **Live sessions:**
  - **Right now**, on top: four tiles, two to a row, each with a graph of the last
    ten minutes. They show how fast each conversion is going (under 1× real time
    is **Falling behind**), how busy the CPU is, how much memory is in use and how
    much is being sent. They are read only while the page is open, every 5
    seconds, and nothing is kept: the graphs start when you open it.
  - Under it, everything being watched or downloaded, a card each: the poster,
    how far through, who and on what, at home or away. Its **Video**, **Audio**,
    **Subtitles** and **Container** rows say what the file has and what the player
    gets (after the ↳), with each step as a chip — green with a tick where the GPU
    decodes, turns HDR into SDR, scales, burns in subtitles or encodes, grey where
    the CPU does, and **Copied** where it goes as it is. This is also where the
    Video page's **Now playing** button and the Dashboard's link lead.
- **Server log** — what the video container printed, with its diagnostic mode.
- **Reports** — the saved reports that include Video.

**Download report** at the top makes a report to attach to a bug report, so
whoever reads it doesn't have to ask what you are running. It has five parts:

- **This server:** iSputnik's version, Node.js, the operating system, CPU and
  memory, uptime, timezone, free space on the data disk, the database size, whether
  it sits behind a proxy, and how many accounts and libraries there are.
- **Containers:** for each add-on container (games, video, faces), whether it is
  set up, whether it answers and how fast, its version, and whether it takes this
  server's secret. The secret itself is never included.
- **Libraries:** each library's type, name, folder and scan state.
- **Recent failures:** up to 40 failures from the activity log in the last 14 days.
- **A part for each container that reports on itself.** The video engine reports
  its machine, ffmpeg, what the GPU check found and the GPU's recent failures, its
  conversion settings, its libraries, and the warnings and errors in its own log.

**Nothing is sent anywhere.** The window has three tabs: **What goes in** (how far
back, and which parts), **Privacy** (the private details below) and **Report**, the
text itself. You read it, then **Copy report** or **Download .txt**, and paste it
into the issue yourself. **Save** keeps it on this server (see below). **Open a bug
report** opens GitHub's form with your version filled in.

**Your family's details are hidden unless you ask.** People's names and emails,
library names, folders and file names, IP addresses and web addresses are replaced
with `<person>`, `<name>`, `<path>`, `<ip>` (or `<lan-ip>` for an address on
your own network) and `<host>`. On **Privacy**, turn one on only when it matters to
the problem: bug reports on GitHub are public. Under **What goes in**, switch off any
part you'd rather not share; the **Report** tab changes as you choose.

**Saved reports**, at the foot of the page, lists the reports you saved: when, how
far back, which parts and whether private details are in it. Save one before a fix
and one after to compare them, or to attach a report later. **View** shows the text
with **Copy report**, **Download .txt** and **Delete**. The newest 10 are kept, and
saving one more drops the oldest. They stay on this server, in its database, so they
go into full backups with it. A part's own page lists only the reports that include
that part.

### Activity

What the household has been doing with the library, over the
window you pick with the same date toolbar as Dashboard → Sign-ins: cards for uploads,
downloads and deletes (each compared with the stretch before) and storage used;
two charts (uploads, downloads and deletes; and what was played, read or
viewed); the content events themselves; and what's currently in progress for
every member — a snapshot that doesn't follow the range, since a book's reading
position is overwritten as you go rather than logged session by session.

**Application**, beside the dates, narrows the cards, the charts and the list to one
application.

---

## Libraries & Scanning

Which folders supply content, how they are scanned, and when. Everything else about an
application — its phone backup, its tags, its cleanup — is in its workspace under
[Applications](#applications).

### Libraries

Adding libraries and pointing them at folders has [its own guide](libraries.md).

Each row shows the library's name and type, who can open it, how many files it holds
and how big it is, and its **Status**: up to date (and when it was last checked),
scanning — with a link to follow it in Tasks — a failed last scan, or, for a video
library, that the video engine isn't answering. A click on the row opens the library's
own page; its **⋯**, or a right-click on the row, has **Edit…** (the same page),
**Rescan** and **Delete library…**. Someone else's personal library shows only whose
it is and its size.

A button per type over the table — **All**, **Gallery**, **Video**, **Ebooks**,
**Audiobooks** and **Personal**, each with its count — filters it, with the search
beside them; the table shows twenty libraries a page. To its right: **Rescan all**
(every library you manage, with the sources it already uses), **Scan schedules**,
**Scan tasks** and the **Storage containers** libraries are made in.

A library's page has four sections, each listing what can be set there — one row per
setting, saying what it is set to now, with **Edit** — and under the rows the facts that
go with them. **General**: its name, its folder (and language, for a Video library) and
the shared sets it is organized with; then its type, files, size and dates.
**Access**: its owner and visibility, and its members and groups; then your own role
and what you can do. **Scanning**: scan sources; the scanning rules of a book library; tag
text encoding for an audiobook library; back sides and face recognition for a Gallery
library; then its status and when it was last scanned. **Advanced**: files and
uploads; progress tracking for an audiobook library; phone backups for a Gallery
library. At the
foot is **Delete library**. Back to the list is the **Libraries** link at the top.

### Library statistics

What's *in* the catalogue, every media type on one page: a card
each for audiobooks, ebooks and photos & videos, and one for the total on disk;
every library in one table, biggest first, with its share of the storage drawn
beside it; and four short lists, paired two by two. People first — top authors
across both book types, top narrators by hours — then what is on the disk: the
biggest gallery files, and the folders holding the most photos. That last one
counts the folder each photo actually sits in, not its subfolders rolled up, so
it names the place to go rather than the library it is somewhere inside.

---

## Applications

Choose an application to see everything about it together. The directory lists each
one in a grouped row with a short description and status: **Ready**, **No libraries**,
**Not connected**, **Service unavailable**, or **Hidden from menu**. A failed status
check says **Status unavailable** and offers Retry. Shared tools — Tags and
Categories — sit below the application list.

Choosing an application opens its workspace, with a row of tabs from **Overview · Device Sync ·
Settings** — only the ones it needs, so an application with a single page
has no row.

Every **Overview** is laid out the same way. Cards across the top say what the
application holds (its libraries, how much, how big, and what is special to it:
films being watched, top authors, stories and recipes, people in the tree), and the
cards that count something you can list (Libraries, On disk, Phones…) open that
list. Under them: **Visibility & access** — whether it is in the menu, and who may
use it (**Manage libraries** where each library decides); **Features**, each with
whether it is on; and **Organize** or **Tools**, its own pages and the shared lists
it is sorted by. Beside them, **Activity & troubleshooting** opens Activity, Tasks,
Scheduled jobs, Logs and Diagnostics showing that application only. An application has no Organize
tab: those pages open from its Overview and keep it selected. Backups are not an
application's: each server and container has its own, on Infrastructure → Services.

An application shows the libraries, connection, access and storage it uses, and
links to where each is managed rather than keeping copies. Changing a library's
folders or scan schedule is a Libraries task; backing up phone photos is a Gallery task.

### Application overview

Every application opens on Overview:

- **Whether it is ready** — or the first thing it is missing: its container not
  connected, or no library yet.
- **In the menu** — whether the household sees the application at all. Switched off,
  it leaves the menu, the home feed and Tags for everyone; nothing is deleted, and this
  panel still shows its libraries. One application always stays on.
- **Libraries** — a count and a link to Libraries & Scanning for folders and scan rules.
  It opens with only this application’s library type selected. Choose All types to
  see everything; the filter survives refresh and returning from a library’s Manage page.
- **Connection** — for Videos, Games and Gallery's face recognition: whether its
  container answers, leading to [Services](#services).
- **Access** — leading to where that is decided: each library's own page, App
  access, or each member's page.
- **Disk usage** — measured library media and app files, with links to their details.
  Story recordings and family-tree files are attributed separately from Gallery.
  Shared database, thumbnails, caches and backups are excluded. Incomplete totals
  say “At least”; unavailable measurements never appear as zero. Games does not yet
  report its usage.
- **Manage** — access and Backup. Videos and Games open their own
  backup details; other applications open Home backups. Original media files need
  their own backup.
- **Activity & troubleshooting** — Infrastructure's Activity, Tasks, Scheduled jobs
  and Logs, opened already narrowed to this application.

On its other tabs, a line at the top says whether the application is ready, with the
way back to Overview. Switching tabs keeps one workspace visit in history. Back
returns to where you came from, including the selected tab after visiting a shared
editor or Backup. A direct link falls back to its natural parent.

### Gallery

**Overview**, **Device Sync** and **Settings**, which is Maps. Gallery has no
Organize tab: the Overview lists its Organize tools — Duplicate cleanup, Missing
photos, Video streaming and Tags.

#### Device Sync

Everything about members backing up their phones, laid out like a phone's Settings:
one column of rows, each showing its value, and a tap opens it. Setting it up step by
step has [its own guide](phone-sync-setup.md).

- **How phone backup works** (on a computer's screen; tablets and phones leave it out) is
  a picture of the path of one photo: from the phone, through four checks — *Allowed
  network? Signed in? Room left? New photo?* — into the member's personal library. Under
  each check is where a "No" leads. A check turns amber when it is stopping a phone now,
  with how many, and its way out becomes a button to that phone or to adding a network.
  It never counts what a phone sent.
- **While phone backup is off**, a **Phone backup is off** card with **Set up phone
  backup** takes the place of that picture: a window of five steps that asks where photos
  go, which networks may send them and what phones are told, saves at the end, and opens
  Add a phone on your Profile ([details](phone-sync-setup.md)).
- **Under it**, one line says whether phone backup is on — how many phones, and when
  the last backup came in. While it is off, that line is the steps that turn it on: a
  network, then a phone.
- **Phones** — every member's phones, whose they are, and one word for each: backed up
  when, waiting for first contact, not seen for some days, a library nearly full, or
  *Needs attention*. A phone opens its own page: its member, last contact, the network
  and address it came from, what is wrong now and what went wrong before, the libraries
  it is linked to (set on each library's page, **Advanced › Phone backups**, so photos already
  there aren't backed up twice), its history in the logs, and **Remove this phone**. A
  phone refused from an address on no list offers **Allow 192.168.12.0/24 for phone
  backup** — the /24 it came from.
- **Allowed networks** — the phone-backup networks. It is a list of its
  own: it relaxes nothing about signing in, so a VPN range can go here without skipping
  two-factor sign-in or lockout for it. **Add network** opens a short page for the range
  (with its size, `192.168.12.0/24` — a bare address would mean that one address) and a
  name, or **Copy trusted networks** in one go; after that the two lists are kept apart.
  A network opens its range, name and **Remove network**.
- **Server address** — the one address every phone is told, shown on the row
  (`http://192.168.2.10:4000`), or *Not set*. **Change** offers the address you opened
  iSputnik at (recommended) or another you type. The row warns if it is outside the
  networks on the list.
- **Personal libraries** — whether members may have a private photo library, which
  library location holds them and how big each may grow, and each one with its size.
  Who has one isn't set here: you turn a member's library on, pause it, or make an
  existing library theirs on their page under **Users**, and each library's row leads there.
- **All phone backup history** opens Infrastructure › Logs on the *photo_sync* event.

What a phone sent — files, counts, types — stays with its owner.

#### Duplicate cleanup


A folder imported twice, a phone backup copied in beside the originals, a whole
library copied into a subfolder of itself — all of it leaves the same pictures in the
library more than once. A cleanup finds them, holds what it found, and lets you work
through it whenever you like.

It has [its own guide](duplicate-cleanup.md), which is worth reading before the first
one: what it looks for, how sure it is of each answer, and what happens when you
confirm.

Once a cleanup has removed anything, its card links to **the copies it removed in
the Recycle Bin** — the bin opened on cleanup removals only, and on the one library
when the cleanup covered one. While it scans, **Follow it on Tasks** opens the scan
among the other background work.

> **Experimental.** Duplicate detection is still being proven. Look at what a set
> contains before removing anything, and start with a few rather than the bulk action.
> Everything removed goes to the Recycle Bin, so it can be undone until you empty it —
> but check, test, and check again first.

Two earlier pages, **Duplicate photos** and **Duplicate folders**, did some of this
and are gone as of 3.0.0. They were two views of a single install-wide scan that was
rebuilt every time anyone opened either one, so the list renumbered itself underneath
you and nothing you decided survived the next rebuild. The cleanup answers everything
they answered, and remembers. Old links to them land here.

#### Missing photos


Files the catalog knows about that are no longer on disk. Usually a drive that
didn't mount, which is why they aren't removed automatically.

Each row shows the photo's last known thumbnail, where it was, and when it went
missing. Restore the drive and the next library scan clears the row on its own.
Photos missing longer than the window at the top are purged automatically — catalog
entry, thumbnail and all — and **Purge eligible now** does it immediately.

#### Maps


The maps across the app — the gallery map, a photo's location, a story's route,
Security & Members → Sign-in locations — and what this server keeps for them. Four
features, all set on one page, **System Settings → Maps**: **Offline maps**, **Photo
place names**, **Sign-in locations** and **Road routes**. Most of them serve several
applications, so none belongs to one. Each is a card: a switch with the feature's
name and what it does, then **Used by** (the pages that draw on it), where its data
comes from, how that gets here and how much space it takes, and whatever else it
needs. The pages that use a feature — Gallery → Settings, Stories → Settings, Family
Tree's Overview and Security & Members → Sign-in locations — show under **Maps**
whether it is on, and each row opens the Maps page at that card. Turning one on says what
will be downloaded, how big it is and where it goes before it does anything; turning
one off says what it frees. The ⓘ beside each name says more about the source, with a
link to it. Maps work with every feature off.

![The Maps page: offline maps, photo place names, sign-in locations and road routes](images/108-maps-setup.png)

- **Offline maps** — maps come through this server and are kept, so places you've
  viewed draw without internet, and OpenFreeMap (the map provider) no longer sees
  where you look. An area nobody has viewed still needs the internet the first time.
  **Size limit** sets how much is kept, from 100 MB to 2 GB (200 MB to start); when
  it is full, what was viewed longest ago goes first, and lowering it trims the cache
  there and then. Turning it off deletes what was kept; maps carry on, straight
  from OpenFreeMap.
  There is nothing to upload or update: what is kept refreshes itself — a map
  piece is fetched again once it is 30 days old, the map's style daily. **Clear** on
  **Kept maps** deletes what is kept and leaves offline maps on, so each place is
  fetched again the next time someone views it.
- **Photo place names** — the town each photo was taken in, worked out from its
  location on this server and shown in each person's own language: "Verona,
  Veneto, Italy" in the photo viewer, and a **Places** view and filter in the
  gallery. Turning it on downloads about 220 MB from [GeoNames](https://www.geonames.org)
  once and builds a 27 MB database in the background, which takes a few minutes;
  its rows, and **Infrastructure → Tasks**, show how far it has got. **Update** builds it
  again from GeoNames' latest, and the names already shown stay until the new one is
  ready. No photo's location is ever sent out. Turn it off and the names go with
  it — the photos' locations, and anything people typed as the place, stay.

  The place list holds towns of 500 or more people. **Every village in…** in the
  same group adds every village of the countries you choose (Belarus, Ukraine…),
  so a small village of the family's past can be found when typing a place in the
  family tree. Villages are only for that search: photos keep being named after
  towns. **Save and rebuild** builds the list again with them, downloading the
  usual GeoNames files plus one file per country.
- **Sign-in locations** — where each sign-in came from, on the map at Dashboard →
  Sign-in locations. It is used for nothing else. Two parts:
  - **Countries** — DB-IP's free Country Lite database, about 8 MB, downloaded when
    you turn the card on. **Update** fetches the latest; addresses move between
    networks, so every few months is worth it.
  - **Towns** (optional) — a city-level database you download yourself: the ⓘ
    links to DB-IP City Lite (free, no account) and MaxMind GeoLite2 City (free
    account). **Upload** the file, or **Link** to paste its download address and
    let the server fetch it; a `.mmdb` or `.mmdb.gz` both work. Once added, each
    sign-in also gets its region, town and a dot on the map. The app cannot fetch
    this file for you, so removing it cannot be undone from here.

  Turning it off deletes both. None of these databases are in backups: the
  country one can be fetched again, a towns one has to come from your own copy.
- **Road routes** — whether a route in a [story](stories.md) follows real roads.
  Turn it on and paste a free **OpenRouteService** key (the ⓘ links to the sign-up;
  the service is run by a research institute at Heidelberg University, not the
  similarly named delivery-planning company a search may turn up), then **Save and
  test**. Legs travelled on foot, by bike, by car or by bus are then drawn along the
  roads they actually took; without a key they stay straight lines between the
  stops. The service is asked only when a route is **saved**, and only the two
  coordinates of each leg go to it — never the story, the place names, or who is
  asking. What comes back is stored with the story, so reading one never calls out,
  a shared link works for a guest, and the map still draws if the key later lapses.
  Under **Use your own routing server** you can point it at your own
  OpenRouteService container instead, if you would rather nothing left the house.
  Turning it off removes the key; routes already saved keep their roads.

Everything these keep is in the **Map data** part of App storage
([Storage](#storage)), named under the cards on the Maps page and on Gallery → Settings. Offline maps and place names
wait while App storage is off: their switches are disabled, with a link to Storage.

### Videos

**Video genres** — one list of your own that films and shows are filed under — opens
from the Overview's **Organize**, beside **Live sessions**. Videos has two tabs beside its Overview. **Video Streaming** opens on **How video plays** (as it is where the
device supports the format, converted where it does not) and **Hardware &
transcoding** (the GPU and whether it is in use, the CPU, the server's memory, what
the disk holds for video, and the formats), then every setting changed where it is shown — **Disk & memory**
(the folder, where converted video is kept, the memory for it and the room for kept
video), with where to convert, how many at once and **Quality away from home** on the hardware card itself,
and the catalogue (**Posters and descriptions**, **Intros, recaps and credits**).
**Video Downloads** has the same shape: **How downloads work** (the original file,
a copy already kept, or one prepared in the queue), **Queue and kept copies** (what
is being prepared, what is ready, the next few jobs, with **Open queue** and **Kept
copies** at the top), and **Download rules** (when copies are prepared and how many
at once). On a tablet or a phone the two diagrams are left out. Only lists open a page of their own — who is watching,
the queue, what is kept — and everything saves as it changes. [Apps](apps.md) covers both.

### Ebooks and Audiobooks

The Overview's **Organize** has **Book categories** — the shelves the scanner sorts books onto, by
keyword rules — and **Tags**. Categories are one set shared by both, so Audiobooks
opens the same editor, which then stays in Audiobooks: its tab, title and back link
follow where you came from. **Re-match all books**, in the categories editor, sorts every book again.
A **Books · Documents** switch under the title moves to the documents' own categories
and back, still in the same workspace.

### Stories, Family Tree and Games

- **Stories** — Overview: stories, drafts, recipes, collections and narrations, and
  which of its features are on. **Settings**: whether members may start a recipe from
  a link, whether **Road routes** are on (set on [Maps](#maps)), and which library narration goes to (App files, shown here,
  not chosen). Narration recorded
  before recordings lived in the gallery moves into App files by itself once App
  storage is on; the page says how many recordings are still waiting.
- **Family Tree** — Overview: people, couples, photos, places and sources. Importing,
  exporting and the tree's own settings are in Family Tree itself.
- **Games** — Overview: whether the games container answers, its requests today, who
  may play, and guest links.

### Shared tools

**Tags** for the whole install: books, Gallery photos (and video clips), albums,
slideshows, documents, stories, quotes and family-tree people. Each row says where the
tag is used (*Gallery 3 · Stories 1*); **Used in** narrows the list to one
application, and search works inside it. Documents are counted only in the document
libraries you may open, and not at all while documents are locked — the page says so.
Rename, merge and delete there; **Remove unused** clears tags nothing carries. An
application's Overview opens the same editor already narrowed to that application, but
a tag is still one tag: renaming or merging it changes it everywhere it is used.

**Categories** are two lists on one page, switched with **Books · Documents**: the
shelves books are sorted onto, and the kinds of paper a document is filed under. They
stay separate, so a novel is never offered *Taxes*.

---

## Security & Members

Who the people are, and the rules that decide who may get in. Choosing the group opens
a page listing its two sections: **User Management** — Users, Groups, Invite links, App
access and Photo sharing — and **Security Policies** — Overview, Policies, Trusted networks and
Blocked IPs. Each section has its own row of tabs, and the nav lists the two sections
under the group. Who signed in, and from where, is on the Dashboard's **Sign-ins** and
**Sign-in locations** tabs.

![Security & Members: User Management with Users, Groups, Invite links, App access and Photo sharing, and Security Policies with Overview, Policies, Trusted networks and Blocked IPs](images/129-security-members.png)

### Members, groups and invites


Three tabs: the people, the groups you gather them into, and the invite links
you have sent.

![User Management › Users: Add person at the top, a search and a status filter, and the first administrator carrying its Protected badge](images/65-members.png)

- **Users** — one row per person, with a search above the list: their initials,
  name, any marks (**Current**, **Protected**, **Locked**), address and role.
  **Add person** is at the top, beside a search and a filter (all, active, locked,
  inactive). It sends an **invite link** by default: you get a link to
  send, they choose their own name and password, and they arrive in the groups you
  tick. Pick **Create the account myself** instead to type their name, address, a first
  password and their role.

  A row opens the person's page, on four tabs:
  - **Overview** — rows, each opening a window: their **Profile** (name, address,
    role — **Edit**); who they are in the family tree and their face in the Gallery;
    **Personal library & phones** (**View**), with the switch that turns their library
    on or pauses it and **Use an existing library**; their groups and access; and
    **Deactivate account**. Pausing keeps the library and every photo in it, but they
    can't open it and their phones' backups are refused until you turn it on again.
  - **Access** — where their access comes from (Everyone, their groups), then each
    area they can reach: libraries, photos of people, the family tree, stories, the
    Photo Inbox and what was sent to them. Each opens a window, and each library,
    branch or collection in it opens the same access window used everywhere else.
  - **Sign-in & security** — a new password, resetting two-step verification (when
    they've lost both their phone and their backup codes), removing passkeys,
    clearing a lockout, and an hour to link a device from outside home; and where
    they are signed in.
  - **Activity** — what they did and what was done to their account.

  **"Delete user" doesn't delete anything but the sign-in.** It deactivates the
  account and signs that person out everywhere; their libraries, groups, activity
  history and files all stay.

  The **first administrator** — the account created at first run — carries a
  **Protected** badge: its role can't be changed and it can't be removed here, so
  an install can never be left with no way in. You also can't change your own role
  or remove your own account, for the same reason.
- **Groups** — named sets of people you give access to as a unit. Worth it the
  moment you're giving the same three libraries to the same four people, and the
  usual way to set up a relative: make a group ("Petrov family"), give it what it
  should see, and add people to it. Each group is a row with how many people and
  libraries it covers, and **New group** ends the list; a group opens its page, where
  its members are managed and the group can be deleted. What a group is given is set where the thing
  lives — a library's **Members**, a person's **Share photos of**, a collection's
  **Access** — and each member's page says what they get from it under **Where
  their access comes from**.
- **Invite links** — the sign-up links made with **Add person**. Each link is a row
  saying who made it, the groups it joins and whether it is active, used or expired,
  and opens a page of its own with **Delete link** for when it's been used or you've
  changed your mind.

![The Groups tab, each group listing how many people and libraries it covers](images/66-groups.png)

![The Invite links tab: one active link, unused, with its expiry](images/67-invites.png)

Signed-in devices are on Dashboard → Sign-ins, which lists every
session with the ability to revoke any of them — where you go when a laptop is
lost, or when a sign-in alert names a device you don't recognise.

#### Everything one person can reach

Tap a person in the Users list to open their page: who they are at the top, with
**Preview as …**, then the four tabs described above (Overview, Access, Sign-in &
security, Activity), each with its own address. Older addresses of the earlier tabs
below still open the matching area of **Access**:

| Earlier tab | What it showed |
| --- | --- |
| **Account** | Their profile (name, email, role, whether the account is active), the groups they're in as chips you can remove or add to, **Who they are** — their person in the family tree and their face in the Gallery — and an **Access summary**. Beside them: their recent activity from the log, **Personal library and phones** (the size of their personal library and the phones that back up into it — when each last made contact, a problem such as a refusal from an unlisted network or a full disk, and **Revoke**; never what is in it — see [Setting up phone backups](phone-sync-setup.md#watching-the-phones)), **Where their access comes from** (each group and what it gives, the people whose photos they see, what was sent to them, what was given to them by name) and, apart from the rest, **Delete account** |
| **Libraries** | A table of every library: the access they have and where it comes from ("from the household", a group, or given by name), then the choice made for them by name; **Same as their groups** gives them nothing extra. The Photo Inbox reviewer level is its own card |
| **Photos of people** | Whether they see photos of themselves, then the people and tree branches whose photos are shared with them, each with **Review** and **Remove**, and what it adds up to in their Gallery (see below) |
| **Family tree** | Whether they see the tree and living relatives' details, and the branches they may edit |
| **Stories** | The story collections they can open, in the same shape as Libraries |
| **Shared with them** | Albums, books and photos someone sent them, with who sent it and when, each with **Remove** |

The profile saves with **Save changes** at the top of the page; everything
else — groups, who they are, every access choice — saves the moment you change it,
as the page says.

**Preview as …**, at the top of a member's page, shows you the whole app as
they see it — their Home, their Gallery, their family tree — until you press
**Stop preview** on the banner, or close the browser. It is read-only: nothing
you do while previewing is saved, and nothing is logged in their name.

Only what was given *directly* changes here; what comes from a group names the
group, so changing it is a choice you make on the group, for everyone in it. The
same settings still live where they always did — a library's Members, a
collection's Access, the tree's branch editors — and both places show the same.

#### Sharing photos by person

Instead of a whole library, a relative can be given **the people in the photos**.
On their page, **Access › Photos of people › Photos of other people** opens the
usual access window, holding only the people they already see — each with how many
photos it shares and how many wait for review. Type a name in **Add people** to find
someone in People and press **Add**; **Remove** on a row, or tick several rows and
remove them together, takes them away. Someone they see through a group, or
themselves, is listed too, but is changed on the group or with **Show them photos of
themselves**. Only a person with a family name can be shared. From then on they see every
photo where that person is *confirmed*, in their own Gallery like any other
photo — the timeline, the map, memories, the family tree's photo walls — and new
ones appear as they're confirmed. They can download them and leave notes or voice
recordings on them. They don't see folder names, the library's name, or the names
and faces of anyone else in the picture, and they only see where a photo was taken
if you tick **Show where photos were taken**.

Faces the gallery matched on its own don't count until someone confirms them:
**Review N** shows those photos with every one ticked — untick the ones that aren't
that person, and **Confirm**. From the other side, a person's page in the Gallery has
**Access to photos of …**, and the photo viewer's ⋯ menu has **Don't share this
photo** for a picture that should never go out this way.

**Photos of themselves.** On **Account**, under **Who they are**, choose who the
person *is* in the Gallery — their own face in People (picking their family-tree
person fills it in when that person has a face). That link on its own shows them
nothing; on **Photos of people**, tick **Show them photos of themselves** and every confirmed photo of them appears in
their Gallery, the same way as a person shared with them (and new ones reach their
**For you**). **Access to photos of …** on their Gallery page says whose account
it is. Each face in People can belong to one account.

**Whole branches.** If you tag people in the family tree by branch (a *Posse*
branch, say), **Share photos of a branch** on the same tab shares everyone in that
branch who is linked to a face in People, and relatives added to the branch later,
in one step, for a person or a group. A person blocked for someone stays blocked,
and **Access to photos of …** lists who gets that person through a branch.

**Who sees whom, for everyone.** **User Management › Photo sharing** answers it
without opening each member, 25 rows at a time:

- **By person** — every named person in People, with who sees their photos (members,
  groups, a branch, or themselves), how many photos that is and how many wait for
  review. A row opens the person's **Access to photos of …** window.
- **By member** — every member and group, with how many people and photos they see,
  groups and branches included. A row opens their page (a group, its page).

Search finds people by their name or by who sees them; the filters show people who
are shared, not shared, waiting for review or linked to a member (and members who see
someone or no one), each with its count. **Most photos** sorts the busiest people
first. Administrators aren't listed: they see every photo anyway.

**What they can do with them.** A relative can put the photos shared with them in
their own albums and slideshows, and send them to other members with **Send to** —
but a member only ever sees the ones they could already see themselves. Guest links
(for people without an account) are never made for these photos: a link shows only
photos from libraries its maker looks after.

### Security


This is the section that matters if your library is reachable from the internet —
pair it with [Exposing your library to the
internet](exposing-to-the-internet.md).

- **Overview** — opens with a **Protection level**: a ring around a shield, a
  word (Strong, Good, Fair, Weak or Critical), and a score out of 100, with
  counters for how many policies are active, optional, off, or have an issue
  (on, but unable to work — an alert with no email set up, say). The score
  depends on one thing only you can tell it: whether the server is **home
  network only** or **reachable from the internet**, chosen with the two
  buttons on the card and saved on the spot. Both sit the same exam, but a
  home-only server has the questions that only matter against strangers
  waived — proxy trust, a second factor from outside, deletion protection and
  IP reputation are credited in full whatever they are set to, and sign-in
  alerts and device linking count half. So the same settings never score lower
  at home than on the internet; at home they can only score higher. An
  internet-facing server is held to all nine, with proxy trust, the second
  factor and sign-in alerts counting most — alerts are how you hear about a
  problem at all. If requests are arriving through a proxy while the card says
  home-only, it says so and asks you to check.

  Above the card (on a computer's screen; tablets and phones leave it out), **How this
  server is protected** draws the four layers that count most, from the internet in:
  **Proxy**, **IP auto-block**, **Two-factor** and **Alerts**. Each shows what it is set
  to and its grade, in the grade's colour, and under it what it stops: direct exposure,
  password guessing, a stolen password, unnoticed sign-ins. On a home-only server the
  layers it is not held to say *Not needed at home*. The line under a layer opens its
  policy (the proxy's opens the guide).

  Under the card, the **Policies** table: one row per protection — including
  the password policy, which grades Strong only when passwords must be at least
  eight characters *and* mix three of lowercase, uppercase, numbers and symbols;
  eight characters alone is Medium — each with its current value, its grade
  (**Strong**, **Medium** or **Weak**) and an arrow to the policy that owns it. Proxy trust is the one to read first: if the
  server isn't reading visitor addresses correctly through your reverse proxy,
  every address looks the same and lockouts hit the wrong people.
- **Policies** — the settings themselves, in order of how much they matter:
  lockout and auto-block thresholds, two-factor outside the house, sign-in
  alerts, deletion protection, device linking, the password policy, and the
  AbuseIPDB key. Every switch and choice is saved the moment it changes, and a
  number when you leave its field; there is no Save button. A number left blank, or
  out of range, goes back to what was saved.
- **Trusted networks** — address ranges (your home LAN, typically) that are exempt
  from rate limits, lockout and the new-network alerts. Add your own network so
  household devices don't trip the protection meant for strangers. Each network's
  row counts the live sessions inside its range — a range with none is either a spare
  or a typo — and opens its page with the range, its name, when it was added and
  **Remove trusted network**. **Add network** ends the list. The networks phones may back up from are a separate
  list, on **Applications › Gallery › Device Sync**.
- **Blocked IPs** — what's been blocked, one row per address saying whether it was
  blocked automatically or by hand, why, and when the block ends. **Block IP** at
  the end of the list adds one by hand. The chips above the list count and filter
  running, permanent and lapsed blocks; **Clear … lapsed** removes the automatic
  blocks that have already run out in one go. An address opens its page: how and
  when it was blocked and until when, the reason, its reputation (with an AbuseIPDB
  key set under Policies: the public abuse score, reports, country, network
  operator and when it was checked, with **Check with AbuseIPDB** or **Check
  again**), **Sign-ins from this address** — the Sign-ins dive, where the attempts
  behind the block are — **Make permanent** for a block that would otherwise
  expire, and **Unblock**.
- Under **Policies** you can also connect **AbuseIPDB** (free API key) so blocked
  addresses are checked against a community abuse database — and, if you keep the
  escalation switch on, known-abusive addresses stay blocked permanently instead
  of expiring. **Deletion protection** is there too: switch it on and deleting
  anything only works from a trusted network, for every account including admins.
- **Backup download** is on from the start: a backup file is handed out only on
  the home network or over VPN, because it holds the whole database. From anywhere
  else the Backup page says so instead of offering the link. Turn it off only if
  you really do manage the server from outside.

The alerts these produce only reach you if email is set up.

---

## System Settings

What is set once for the whole server: how it looks and sends mail, where its files
live and how much room they take, and backups and recovery.

- **Appearance** — the default theme for new accounts. Everyone can override it in
  their own profile. Which applications the household uses is set on each
  application's [Overview](#application-overview).
- **Email** — outgoing mail, needed for two-factor codes, security alerts and Send
  to e-reader. It has [its own guide](email.md).
- **Notifications** — whether members are emailed when something is shared with
  them or sent to them by a family member: two switches, saved as they move. Off
  until you turn them on, and they need Email set up first.
- **Alerts** — the daily email summary of open alerts, the check for new
  releases, and which alerts are raised at all; see [Alerts](#alerts).
- **Quotes** — the house's quotes for the home page's Quote of the day: each
  imported pack is a row with how many of its quotes are left, opening a page with
  **Delete these quotes**; **Import a pack** ends the list. It has
  [its own guide](quotes.md).
- **About** — **Run the setup guide**, then the version, credits, and what changed
  in each release.

**Reader access** — OPDS tokens that let a reading app (KOReader, Moon+ Reader,
Thorium) browse your ebooks — is under **Profile → Security**. Each person
makes tokens for their own devices: one per device, read-only, removable at any time.

### Storage

Which folders libraries may use, and where the app keeps its own files. Has [its own
guide](storage.md).

**Library locations** are the folders on this server that libraries are allowed to
use, each with how many libraries use it and the free space on its disk. **System
data** is the folder the app needs to run: thumbnails, backups and metadata, the
first two of which can each have a folder of their own. **App storage** is one
optional switch for the Photo Inbox, the App files library, renders and map data,
kept together in one folder. Each is a group of rows: its folder, with the free
space on its disk — tap it to change it — then what lives in it, one row each, with a
move in progress or a problem shown under the row it belongs to. A library location
opens its own page, with **Remove** waiting until no library uses it. Every change is
confirmed with the exact folder before it happens. The **Recycle Bin location** is set on the Recycle Bin page;
changing it moves what is in the bin in the background.

### App storage contents

What is using App storage, whose it is, and files nothing uses any more —
[Storage](storage.md#what-it-holds-the-contents-page) explains it.

### Backup

Worth setting up on the day you install, not the day you need it.

The summary shows the latest available Home backup (including uploaded files), the
next scheduled run, and the space used by Home backups. Open **Backup storage** for
the server folder and storage settings. **Back** returns to the page you came from,
including an application or Dashboard; a direct bookmark falls back to System Settings.

![The Backup page: three ways to make one, the two schedules, and the list of existing backups](images/63-backup.png)

There are three kinds, and the file name says which is which:

| Kind | What it holds | File |
|---|---|---|
| **Full backup** | The database, the two-factor key and every cover image | `isputnik-<date>-<time>.zip` |
| **Minimal backup** | The database, the two-factor key and the pictures a rescan could not put back | `isputnik-<date>-<time>-minimal.zip` |
| **Quick database copy** | A plain copy of the database file, taken in seconds — no archive, no key | `isputnik-<date>-<time>.sqlite` |

The database is the catalogue, who has access, what everyone has read and
listened to, and every setting. The key is what unlocks the two-factor secrets
inside it.

Pictures divide in two. A photo's preview, a video's poster and every face the app
has cut out are made from your own files, and a scan makes them again — so a
**minimal** backup leaves them out. A cover you uploaded or had the app fetch, a
series cover, an author's portrait, a category tile, a family-tree portrait: those
exist nowhere but the thumbnail store, and no amount of re-scanning brings them
back. A minimal backup takes those, which is why it is no longer database-and-key
alone. A **full** backup takes the thumbnail store whole, previews included, so a
restore has nothing left to re-render — and that is what makes it so much larger.

Media files are never in a backup, and never touched.

- The three **Back up now** rows make one now, of the kind you name. A backup runs in
  the background, and the page reports when the file is ready.
- **Scheduled backups** are two rows, one for full and one for minimal, and each is
  a scheduled job like any other: every day, every week on a weekday, or every
  month on a day, at a time you pick, with an on/off switch and the next run beside
  it. Both start off. A change is saved as you make it, and the same two rows sit on
  the Scheduled jobs page, where **Run now** works for them too. A daily minimal
  backup with a weekly full one is a sensible pair.
- **Retention** opens the counts for all three kinds. Each schedule's detail page
  also offers its own count. Every kind is
  counted and pruned on its own, so a nightly minimal backup never pushes the weekly
  full ones out: when a new one is made, older ones *of that same kind* beyond the
  number are removed. The count covers the ones you make by hand too, not only the
  scheduled runs. Keeping a fortnight of the small nightly ones and two of the big
  weekly ones is a sensible pair of numbers.
- **Database copies** get a count of their own under Retention, with no schedule —
  nothing ever makes one on a timer. You take one before trying something, a restore
  leaves one behind of the database it replaced, and an uploaded `.sqlite` joins
  them; they pile up like anything else, so they are capped like anything else. The
  automatic pre-upgrade copies below are not counted here at all.
- You can **upload** a backup from your computer; it joins the list ready to
  restore, filed by what it holds.
- **Recent backups** shows the newest three, labeled by date, type, and size.
  **All backups** opens the longer list when there are more. Open a backup to see
  its file name and to download, restore, or delete it. A file still being written
  cannot be opened or restored. Back returns to the list you opened it from.

**A copy before every upgrade, made for you.** The first time a new version of the
app starts, it saves the database as it was before that version changes anything,
and files it here as `isputnik-<date>-<time>-pre-upgrade.sqlite` — a database copy
like the quick kind above, which downloads and restores the same way. The newest two
are kept, and they are counted apart from yours: an upgrade never pushes out one of
your backups, and **Keep newest** never deletes one of these. The activity log notes
each one. It is the database only, no covers and no key, which is all it needs to
put this server back the way it was if an upgrade goes wrong — see
[Upgrading and rolling back](https://github.com/isputnikdotnet/isputnik.home/blob/main/docs/rollback.md).

**Where they land.** Open **Backup storage** for the folder the server writes to. In Docker that's
a path *inside the container* — `/config/backups` — which on the host is the `backups`
folder inside whatever you mapped to `/config`. On Unraid with the stock template that
means `/mnt/user/appdata/isputnik/backups`.

> Before 2.15.1 the container wrote backups to `/app/data/backups` instead, which is
> inside the image rather than your mapped folder: invisible from the host, and thrown
> away whenever the container was recreated. Updating fixes it — but updating *is* a
> recreation, so backups still sitting there go with it. To keep them, copy them out
> **before** you update:
>
> ```
> docker cp isputnik:/app/data/backups/. /mnt/user/appdata/isputnik/backups/
> ```
>
> (Substitute your container name and mapped folder.) The server also moves any it
> finds on startup, which covers installs that aren't containers.

**Restoring is a two-step operation.** Choosing Restore *stages* the backup; it
takes effect when you **restart the server**. That's deliberate — swapping the
database out from under a running server is how databases get corrupted.

> **The one thing covers aren't.** The thumbnail folder is mostly a cache and
> regenerates. The exception is family-tree portraits uploaded before 2.3.0, which
> exist nowhere else. If you have any, take full backups.

**Two-factor keeps working.** Two-factor secrets are stored encrypted, and the key
that unlocks them is a small file next to the database rather than something inside
it. Backups carry that key and a restore puts it back with the database, so anyone
using an authenticator app can still sign in afterwards. The key you were using
before is kept alongside it as `mfa.key.previous`, in case you restore something
older later and need to go back.

> Backups taken before 3.57.3 don't contain the key. Restoring one of those onto the
> same server is fine — the key never left. Restoring it onto a *fresh* server means
> everyone using two-factor has to set it up again, so either copy `mfa.key` across
> by hand or take a new backup first.

#### Containers

Games and Video each have a row under **Application backups**. Open one to manage
its settings and backups on a separate page, so one can
be backed up and put back without touching Home or the other. A container's backup
is its database: matches, chat and scores for Games; the catalog, watch progress and
settings for Video. Video files are never included, and neither are Video's poster
images, which are fetched again.

- **Back up now** saves the database as one `.sqlite` file in the backups folder.
  **Keep newest** says how many of these to keep.
- **Include in Full and Minimal backups** takes the database along in those backups,
  on by default. Those copies are listed on the application's backup page too,
  and restore the same way. Open a dated row for download and restore actions.
- **Download** gives you that one database, and **Upload** adds a downloaded file back
  to the list. Treat a download with care: the file is not encrypted, and the Games
  one holds chat messages.
- **Restore** puts it back straight away, with no restart. Anything changed since
  that backup is lost from that container, and nothing else is affected. Restoring
  Video leaves your video files alone, and libraries you added since are scanned again.
- **Undo restore** brings back what the last restore replaced. It works once, and
  only until the next restore.

The container must be running to restore, and must be up to date: an older one says
so on its backup page, and a backup from a newer version than the container is refused. Video
also refuses a restore while a scan is running.

If you ever rebuild everything, restore Home first, then each container.

### Recycle Bin

Deleting from the app moves things here rather than erasing them. They keep their
files for a while, then go for good — and you can restore or empty by hand before
then.

![The Recycle Bin: each item with where it came from, who deleted it, and when it goes](images/62-recycle-bin.png)

Each card names the folder the item came from, its library, its size, who deleted
it and the date it will be removed — so a deletion is legible weeks later, when
you have forgotten making it.

**How long** is set at the top of the page, and there are two answers. The first is
for anything you delete yourself: 30 days to start with, and `0` means nothing is
ever removed automatically. The second is for items a **duplicate cleanup** removed;
leave it blank and cleanups follow the first setting. It exists because the two are
not the same kind of delete — deleting a book by hand is a mistake you might only
notice weeks later, while a cleanup can put thousands of photos in here at once, and
holding all of them for a month is a lot of disk.

Each item is given its date **when it is deleted**, and keeps it. Shortening either
setting therefore applies to what you delete from then on — it never brings forward
the date on something already in the bin, which would delete files you were promised
a month to think about.

Nothing on this page removes an item when its date comes: the **Purge expired
recycle bin items** job under [Scheduled jobs](#scheduled-jobs) does, once a day
while it is switched on. The settings dialog links there.

Above the tiles is what the bin holds: how many items, how much space they take, and
how many files that is. It follows the library picker, so it counts what you're
looking at — with a library chosen it also says what the whole bin holds, since
"what would emptying this free?" is usually the reason you came.

**Replaced originals** sit under the tiles, for administrators. When a photo's file
is replaced from the viewer, the version that was there is set aside in a
`replaced` folder beside the bin rather than overwritten, so a wrong file can be
put back by hand. Those files are not bin items: they have no retention date and
nothing removes them for you, so the list is where you see what has piled up —
which photo each one belonged to, its library, when it was set aside and its size
— and where you delete one, or all of them, once you are sure the replacement was
right. Moving the bin carries them along.

Under that is **where those files actually are** — a `.trash` folder inside each
library's own folder, so there is one per library rather than one for the install.
That's deliberate: deleting is then a rename within one filesystem, instant even for
a 4 GB video, instead of a copy across shares. It also means the space a deleted item
is still using is on that library's disk, which is the thing the path tells you.

Don't clear those folders by hand while the server is running: the bin's list would
still name files that are gone, and restoring one would fail rather than doing
anything graceful. Empty from this page instead.

Items show as tiles, each led by the cover it had when you deleted it, so you can
recognise a photo or a book without reading filenames. Underneath: the name, the
folder it came out of, its library, its size, when it was deleted and by whom, and
the date it disappears on — its own date, not the page's. A **cleanup** tag marks
anything a duplicate cleanup removed. Anything with no cover — audiobooks without
art, or anything binned before covers were kept — shows an icon for its media type
instead.

The bar above filters to one library and sorts the tiles (most recently deleted
first by default, or by size, name, or what's about to be removed), and sets how
many appear per page. Once the bin holds both kinds, it also filters by how the item
was removed — which is how you find the one book you deleted by hand under a
cleanup's thousands of photos. The two buttons on each tile restore that item or
delete it for good.

**Restore all**, beside Empty in the header, puts back everything in the chosen
library — so with a library picked it restores that library's items and leaves the
rest alone. Each item is put back on its own, so one that can't be doesn't stop the
others: an item whose library has since been removed, or whose old place on disk is
now occupied, stays in the bin and is named afterwards. Nothing is deleted either
way, which is why it asks in ordinary terms rather than the red warning Empty gets.

**Empty** follows the same library picker: with a library chosen it empties only
that one, and says so. With **All libraries** chosen it reaches every library,
including any the page is not showing — so that one asks you to type the number of
items back before it will go ahead. Both dialogs open by stating exactly what is
about to be lost: how many items, how much disk, how many files, and how many of
them were still inside the retention window they were given and would not have gone
on their own.

Note that the search box and the source/retention filters narrow the *tiles*, not
the action. Empty and Restore all always work on the whole library you have picked,
which is why their dialogs count that rather than what is on screen.

---

## A sensible first pass

On a new install, in this order:

1. **System Settings → Storage**, then **Libraries & Scanning → Libraries** — nothing
   works before these ([storage](storage.md), [libraries](libraries.md)).
2. **System Settings → Backup** — schedule it now.
3. **System Settings → Email** ([guide](email.md)) — so alerts can reach you.
4. **Security & Members → Trusted networks** — add your home network.
5. **Security & Members → Invite links** — bring in the household.
6. Your own [two-factor](two-factor-authentication.md), especially as an admin.
