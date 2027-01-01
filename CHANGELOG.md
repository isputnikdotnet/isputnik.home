# Changelog

Every release, newest first. Generated from `apps/server/src/changelog.json` (the same
text the app shows on its About page) by `npm run changelog` — edit that file, not this one.

## 4.122.2 — Security update

- **Libraries with known security flaws updated.** Three small libraries that match file names (glob, minimatch and nonrecursive-glob-match) move to fixed versions. Their flaws could use up memory or hold up a server that accepts search patterns from strangers. This app only ever gives them its own fixed patterns, so nothing here was open to attack.
- **The library behind live connections updated too.** ws, which comes with the part that passes requests to the games, video and faces add-ons, moves to 8.23.4, which fixes four ways to overload it. The app does not turn live connections on, so that code was never running.

## 4.122.1 — Security update

- **A strange file name can no longer hold up the server.** An upload whose name was mostly spaces, tens of thousands of them, kept the server busy for seconds while the name was tidied, and everyone else waited. Only someone signed in, or a guest with a drop link, could have sent one. Such a name now takes no noticeable time, and ordinary names come out exactly as before.
- **Test tools updated.** A library the app's own tests use to read web pages (parse5) moves to 8.1.1 to fix a flaw that could tie it up. It is not part of the installed app, so servers were never exposed to it.

## 4.122.0 — Big videos upload from outside the house

- **Videos from a phone now upload from anywhere.** When the server is reached through a Cloudflare tunnel, a single upload could not be bigger than 100 MB, so a phone's videos failed while its photos went through — on the home network everything worked, which made it hard to see why. A batch bigger than 64 MB now goes up in pieces of 32 MB each, with the progress bar counting across the whole batch, and is added to the library once every piece has arrived. Small batches go up in one piece, as before.
- **A dropped connection no longer loses the upload.** A piece that fails on the way is sent again, and a piece the server already has is skipped, so a weak phone signal costs a few seconds rather than the whole video. Uploads nobody finishes are cleared away after a day.
- **The same for guests.** Someone sending photos and videos through an Inbox's drop link gets the same piece-by-piece upload, still within everything the link allows: the file types, the largest file, and how much the link may still receive, all checked before anything is sent.

## 4.121.1 — Security update

- **Security update.** A library the server uses to compare version numbers (semver) is updated to fix a flaw that let a crafted version range tie the server up (CVE-2026-137201). Nothing changes in how the app looks or works.
- **Build tools updated.** Vite, which builds the web app, moves to 8.3.8 to fix a flaw in its development server (CVE-2026-140097). The development server is not part of the installed app, so servers were never exposed to it.
- **My stats in Games** comes with isputnik.games 0.39.0: a My stats button on the Games page opens your games played, won and lost, streaks, ratings, the days you played and every finished game, ready to step through.

## 4.121.0 — Game invitations on Home

- **An invitation to a game now shows at the top of Home.** It used to wait only on For you, where it was easy to miss. Home now says who invites you to which game, with Accept, which opens the match, and Decline. Two show at a time; a link leads to For you for the rest. On a phone the name stays whole and the buttons sit under it.
- **Take back a move in online chess** comes with isputnik.games 0.29.0: ask to undo your last move, and the other player allows or declines it.

## 4.120.3 — Top bar clear of the iPad status bar

- **Fix: on an iPad home-screen app the top bar no longer sits under the status bar.** The home-screen app draws the page beneath the clock and battery, and the top bar started at the very top of the screen, so its links were half hidden behind them. The bar now grows by the status bar's height and its links sit just below it; the sidebar of the control panel and story editor does the same. In a browser tab nothing changes.

## 4.120.2 — Linking a TV or display by typing the address

- **Fix: the address on a device's sign-in screen now works when typed.** A TV, monitor or kiosk signing in with a code said to open an address on your phone and enter the code there, but that address was the sign-in screen itself, so typing it only showed a second code and there was nowhere to enter the first. The screen now shows the address with the code already in it: open it on your phone, check the code matches, and approve. Scanning the QR code works as before.

## 4.120.1 — Games offline

- **The games show up where offline things are listed.** The games keep themselves on your device the first time you open them after an update, but with no connection nothing in iSputnik said so: a phone's Home listed only books, and the Games card disappeared from Media. Now Games appears on the offline Home and on the Offline page, beside your books, papers and films, and the Media card stays and says the games are ready offline. Games against the computer and alone play with no connection; online matches come back with it. Needs isputnik.games 0.28.3, which also fixes the games opening blank offline.

## 4.120.0 — A category for many papers, PDFs on tablets

- **Put many papers in one category at once.** On Documents, select papers and choose **Category**: the category you pick (or No category) goes on every selected paper you may edit.
- **Cards read library, category, tags.** Each paper's card shows where it is kept, then its category, then its tags, a line each with its own icon.
- **PDFs open on Android tablets.** A tablet that showed a blank page now gets the first page and **Open**, as a phone does, and so does any browser without a PDF viewer of its own.

## 4.119.0 — Photos go straight into a document library

- **Gallery files photos of paper into a document library.** Select the photos, choose **Documents** and pick the library: no scanner's folder is needed any more, so the button is there for anyone with a document library they may add to. Several photos become one PDF with a page per photo or a document each; a name and a category are optional. The papers are stored as an upload is (sealed in an encrypted library, read for their text), and the photos move to Gallery's Recycle Bin.
- **To file is one more choice**, offered where a scanner's folder is set up, for papers you would rather sort later.
- **A photo that looks like a sensitive paper** offers the same window from its panel, starting on an encrypted library when there is one.

## 4.118.0 — Lock badge, photos matched by numbers

- **Encrypted papers stand out.** On Documents, an encrypted paper wears a lock badge in the corner of its picture, and a lock in place of the folder beside its library's name.
- **Possible duplicates find photographed copies.** Two phone photos of one paper, such as a driver's license or a check, are read with different misspellings, so their words rarely line up. When nearly all their numbers agree (the ID number, the amount, the dates) and most of their words do, they are now shown as **may be the same paper**. Short papers like a check are matched this way too. A yearly form or a monthly statement shares its words but not its numbers, so it is still not taken for a copy. Papers already read are looked at again on their own after the update.

## 4.117.0 — Ask before sharing sensitive photos

- **Before sharing.** Sharing a photo that looks like a sensitive paper (a passport, a bank card, a tax number…) now asks first: by link or with people, a selection, a whole album, or adding photos to an album that is already shared. It names the photo and what it looks like, or how many and of what kinds, and who will see them.
- **It never blocks.** **Share anyway** always works, and Cancel leaves the share window as it was. It asks only when the check is sure (a number whose check digits agree), not for a guess, and never about a photo someone marked **Not sensitive**, one in a library you can't open, or an album nobody else sees.

## 4.116.0 — Papers kept twice

- **Possible duplicates.** Documents now notices a paper kept more than once and says so at the top of the page: **Show them** opens **Possible duplicates**, where each group's papers are side by side with what differs marked. Copies are found as **the same file** (byte for byte, an encrypted library included), **the same text** (two scans of one paper: the words and the numbers match) or **may be the same paper** (a rougher scan, or a photo of it). A bank's monthly statements are not taken for copies: their figures differ.
- **Keep this one.** The other copies go to the recycle bin, and first whatever they have that the kept one has not moves to it: tags, category, who it is from, the dates, the note, the expiry reminder, a name a person gave it, a "Not sensitive" mark. The confirmation lists what moves and asks which date to keep when both differ. **Not duplicates** is remembered until a file changes, and **Keep one of each** cleans up every paper kept as the same file in one go.
- **Everywhere it matters.** A filter for possible duplicates, "Also kept as …" on a paper's own page, **Already filed** beside a paper in To file that is already in a library, and a daily admin alert counting papers kept twice. A group shows only to someone who can open every paper in it.
- **Alert: documents locked.** A warning while documents are locked after a restart (or when the server could not read its remembered key), and a notice naming who pressed Lock; it clears the moment someone unlocks, and links to the encryption card.
- **Fix:** on a busy device, a document's details form could reset itself just after opening and lose the first thing typed into it.

## 4.115.0 — Sensitive papers by name

- **The paper, by name.** A sensitive paper whose title says what it is is now named: "Looks like a W-2", "a passport", "a birth certificate", "a driver's license", and likewise an ID card, a Social Security card, a 1099, a tax return, a 2-НДФЛ, a СНИЛС and an ИНН certificate. A title needs one more word such papers carry, so a letter that only mentions a birth certificate is not one; passports and ID cards are also named from their machine-readable lines. The paper's kind now comes first, so a birth certificate that mentions a hospital no longer reads as a medical paper.
- **Found where they were missed.** A driver's license (its apostrophe made it unreadable to the check), a certificate of birth, a "Wage & Tax Statement", and a W-2 whose social security number is masked are recognised now. Every document is checked again.
- **Your own phrases.** On Control panel › Applications › Documents › Overview, **Phrases that name a paper** takes the words your own papers carry, each with the paper it means, for example "Payroll summary" for a W-2. A phrase you add is enough by itself, like a category keyword, and every document is checked again when the list changes. The list shows each paper's built-in titles beside yours.
- **Fix:** on a slow connection, a document's page could reload itself just after opening, when its translations finished arriving, and lose what had just been typed into its details.

## 4.114.1 — Alerts, finished (published)

- The same as 4.114.0, whose image was never published: a test that waits for a page timed out on the build server. Everything listed under 4.114.0 arrives with this version.

## 4.114.0 — Alerts, finished

- **A scheduled job that keeps failing.** When a scheduled job fails three runs in a row, an alert says which one and opens **Scheduled jobs**. A run that works clears it.
- **Papers that look sensitive.** Once a day an information alert counts the papers kept as plain files and the photos that look like a passport, a bank card or a tax number, by kind, and says how many are new since the day before. It opens again only when new ones turn up, so a dismissal holds, and it clears once none are left. Each administrator sees only the libraries they may open, and never which papers: **Show the papers** opens Documents filtered to them.
- **A container that refuses its pairing.** When Games, Video or Faces answers but no longer accepts this server's secret, so members can't open it, an alert says so and links to its pairing.
- **A new release.** Once a day the server asks GitHub which version is the latest and says so when it is newer than yours; **See what's new** opens its release notes. Nothing about your server is sent, and it can be turned off.
- **Alert settings.** A new page, System Settings › **Alerts** (also a button on the Alerts tab): a **daily email summary** of what is open, at the time you choose, to each administrator with anything open (off until you turn it on; critical alerts are emailed as they happen either way), the release check, and **which alerts to raise**: a kind turned off is never raised, and what is open of it clears.

## 4.113.0 — Alerts for administrators

- **Alerts.** What needs an administrator is now kept in the app, whether or not email is set up: addresses blocked for attacking the server, a locked account, repeated wrong two-factor codes, a new administrator, two-factor sign-in turned off, a device linked from outside the home network, a library folder gone or slow, a failed scan, a failed or week-old backup, a drive nearly full, and a container that stops answering. The server checks its own health every ten minutes.
- **One place to see them.** The Control panel Dashboard opens with the worst three and has an **Alerts** tab with the whole list. A count on the Control panel icon says how many are open, red while any is critical; on a phone, the Profile tab wears a dot. A repeat counts on its alert instead of adding another, an alert clears itself when the problem goes, and **Dismiss** handles the rest, for every administrator, with Activity saying who.
- **The OCR badge opens the text.** On a document's page, clicking **OCR** shows what was read in place of the page, for everyone; click it again for the page. Reading the text again is its own button, **Read the text again**, for people who may edit, above the text and on the File tab.
- **Fewer false bank cards.** An account number from a website, or a tax return whose numbers run together, no longer looks like a bank card: a card number now needs a real card network's prefix, must stand on its own, and a number written in one piece counts only right after words about a card. Every document is checked again.
- **Social security numbers as tax forms print them.** `123 45 6789`, long dashes, and nine digits right after *Your social security number* are found now, and ITINs count too. The Documents guide lists what each kind of sensitive paper is recognised by.
- **Fix:** the notice on Documents counted a paper that looks like two kinds of sensitive paper twice, so it promised more papers than **Show them** showed.

## 4.112.0 — Keep a whole category on your phone

- **Keep a whole category or tag for a trip.** Filter Documents to one category or one tag and **Keep offline** appears in the toolbar: everything in it is saved on the phone, until a date or until you remove it. It stays up to date: each time the phone is home again, papers added to it at home are saved, edited ones are saved again, and ones taken out of it leave the phone. Away from home nothing is let go by mistake: the phone simply keeps what it has.
- **Several documents at once.** **Select** documents and choose **Keep offline** to keep them all, each with the same date.
- **Encrypted libraries wait for the PIN.** A kept category's papers from an encrypted library are saved, sealed, once the PIN is given; until then the list says how many are waiting, and **Unlock** on On this device saves them.
- **Home says what is on the phone.** The Documents card reads *2 on this device, until 26 December*, and stays there away from home, where it opens what is kept.

## 4.111.0 — Keep documents on your phone for a trip

- **Documents can now go with you.** A document library opens only at home, so travel papers were out of reach exactly when they were needed. In a document's **⋯** menu, **Keep offline** saves a copy on the phone (or laptop) — the file and a picture of each page — and it opens there with no network, away from home. It stays until a date you choose (the paper's own *Valid until* is offered when it is within a year) or until you remove it.
- **Found where you look for them.** **Documents › On this device** and **Downloads** list what is kept, with Remove and Remove all; opened with no network or away from home, Documents shows the way to them. **Open in…** hands the file to another app on the phone.
- **Encrypted libraries too, behind a PIN.** A copy from an encrypted library is sealed on the phone with a PIN you choose: its title is hidden until the PIN is given, the PIN is remembered for 15 minutes, and five wrong PINs in a row delete the sealed copies. It needs the app's HTTPS address.
- **Copies do not outlive their welcome.** Keeping one needs permission to download it and the home network, and each copy is recorded in **Activity**. Copies go by themselves after their date, when you sign out, and — next time the phone is home — when the document was deleted or you may no longer download it; a document changed since is marked so it can be kept again.
- **On by default.** Administrators find **Keep documents on devices** under **Applications › Documents › Overview**; turning it off makes no new copies and leaves existing ones to their date. Pictures of PDF pages need **isputnik.faces 0.4.0**; with an older engine a PDF copy keeps only the file.

## 4.110.0 — Gallery notices photos of sensitive papers

- **Gallery points out photos of papers that belong somewhere safer.** A passport photographed for a form, a bank card snapped to read its number or a medical letter sits among your photos where everyone who sees them can read it. Such a photo now has a small shield on its tile, the lightbox's Details say what it looks like ("This looks like an identity document") with **Send to Documents** and **Not sensitive**, and the Filter has **Looks sensitive**, by kind.
- **Only likely photos are read.** Search by what a photo shows already tells papers from people, food and landscapes; only photos that look like paper have their text read by isputnik.faces, and the same check as Documents decides what kind of paper it is. Only the kind is noted, never what was read, and nothing leaves the server. It is shown only to people who open the photo's library, never to someone who sees the photo because a person in it was shared with them.
- **It only suggests.** Nothing is moved or hidden by itself; anyone who may edit the photo's library can say **Not sensitive**, and it then stays quiet.
- **On by default, and yours to turn off.** Administrators find **Notice photos of sensitive papers** under **Applications › Gallery › Overview**; it needs search by what a photo shows. **Check photos for sensitive papers** on **Infrastructure › Scheduled jobs** runs each night after new photos are described.
- **Bank statements and vaccination records are now recognised**, in Documents too. The check knew only one of their words each and wants two; it now knows statement words (statement period, opening and closing balance, выписка по счёту) and vaccination, clinic and hospital words. Documents looks at every paper once more to catch the ones it passed over.

## 4.109.0 — Documents notices sensitive papers

- **Documents points out papers that belong somewhere safer.** A passport, a bank card, bank details, a tax or social number, a medical paper or a list of passwords kept in a **Standard** library is kept as a plain file that anyone with the disk can read. Once a document's text is read, its card now says what it looks like ("Looks like a bank card"), the Documents page counts such papers with **Show them**, and the Filter has **Looks sensitive**, by kind. Papers already in an encrypted library are left alone.
- **It only suggests.** An open document that looks sensitive offers **Move to an encrypted library** and **Not sensitive**; nothing is moved, hidden or locked by itself. Anyone who may edit a document can say it is not sensitive, and it then stays quiet.
- **Numbers count only when they add up.** A card number, an IBAN, a passport's machine-readable lines, an ИНН, a СНИЛС or a Russian account number is taken as certain only when its check digits agree, so a receipt full of figures is not mistaken for a card; words alone make a guess. Only the kind of paper is noted, never the number or words that were found, and nothing leaves the server.
- **On by default, and yours to turn off.** Administrators find **Notice sensitive papers** under **Applications › Documents › Overview**. New documents are checked as they are read; **Check documents for sensitive papers** on **Infrastructure › Scheduled jobs** looks at the ones already there, weekly.

## 4.108.0 — Videos on Scheduled jobs

- **New films and episodes turn up by themselves.** Until now the video app read a library's folder only when the library was added or someone pressed **Rescan**, so whatever was copied in later stayed out of sight. **Infrastructure › Scheduled jobs** now has **Scan video libraries**, on and nightly to start with, at a quiet hour of its own. Posters and details, and the episodes **Keep ready** should prepare, follow each scan.
- **The video app's daily tidy runs at a time you choose.** **Tidy the video app** (04:15 to start with) forgets old events, libraries detached for over 30 days and records of files that are gone, and removes kept video past its **Retention**. Before, it ran at whatever hour the container started. It needs Video engine 0.43.0; an older engine keeps tidying on its own, and the job says to update it.
- **Scheduled jobs can show one application's jobs.** An **Application** menu narrows the list, and every application's Overview now opens Scheduled jobs that way, beside Activity, Tasks and Logs.

## 4.107.0 — Photos of paper go from Gallery to Documents

- Receipts, letters and passports photographed with the phone no longer have to stay among your photos. Select them in Gallery and choose **Documents**: they arrive in Documents › **To file**, where you give them a library, a title and a category as you would a scan.
- With several photos selected, the window asks what they become: **one document** with a page per photo, in the order you selected them (a contract's pages), or **a document for each photo** (a pile of receipts). One PDF can be given a name; otherwise it takes the first photo's. Pages are turned upright, including any turn made in Gallery, and iPhone HEIC photos work too.
- The photos then move to Gallery's **Recycle Bin**, so they leave the timeline but can be restored, and phone backup does not send them again. A photo the app may not delete, in an external library or a locked folder, stays in Gallery and To file gets a copy; the message afterwards says how many. Nothing leaves Gallery until every paper is in To file.
- The button is offered to the people who sort scans, on the home network, once an administrator has set up the scanner's folder. The window says that everyone who sorts scans sees what waits in To file.

## 4.106.1 — An on-page console for checking the app on an iPhone or iPad

- Open any page with **?debug** at the end of its address and a small console appears in the corner, showing the page's messages, its requests to the server and what it keeps in the browser. It is for tracking down a problem on an iPhone or iPad, which have no developer tools of their own. The choice is remembered in that browser, so the app added to the Home Screen keeps it; **?debug=0** turns it off. Nobody else downloads anything for it.

## 4.106.0 — A tidier document page, and Documents that say why they are away

- A document's panel is now a row of tabs: **Details**, **Access**, **Keep**, **File** and, for administrators, **Activity**. Before, security, retention, file information and the extracted text were folded under the details, where on a tablet you had to scroll to find them. Unsaved changes keep **Save** in reach on whichever tab you are on.
- On a tablet the panel now stays beside the document instead of dropping below it. Phones still show the page first and the details under it.
- The **OCR** badge on a document is now the **Read again** button for whoever may edit it, and Read again has left the ⋯ menu. After reading again, the page shows the new text by itself when it is ready. Before, it stayed on Waiting until you reloaded it.
- Opened from outside the home network, **Documents** now says documents open only at home, to whoever has some there. Before, it said "No documents yet".
- The classic sidebar now has a **Documents** entry wherever there is a document library to open. Before, documents could only be reached by their address in that layout.
- The **Owners may use face recognition** setting under Gallery › Device Sync › Personal libraries has an icon, like its neighbours.

## 4.105.1 — The guide covers Photo sharing

- The **Control panel** guide in Help now explains the **Photo sharing** page (who sees photos of whom, by person or by member) and the new **Photos of other people** window on a member's page: adding people by searching, removing several at once, and why people seen through a group are changed on the group.

## 4.105.0 — Photo sharing at a glance, and a clearer list of whom each member sees

- **Photo sharing** is a new page under Security & Members › User Management: who sees photos of whom, for everyone at once, 25 at a time. Look **by person** (who sees them, how many photos, how many wait for review) or **by member** (how many people and photos each member or group sees), search by name or by who sees them, and filter to people shared, not shared, waiting for review or linked to a member. A person opens the usual Access window; a member opens their own page.
- A member's **Photos of other people** now lists only the people they already see, in the same Access window used everywhere else: search to add someone, tick rows to remove several at once, and see each person's photos and what waits for review. Before, it listed everyone in People. People a member sees through a group, or their own photos, are shown but changed where they come from.

## 4.104.0 — Face recognition in your own library, your own names for people, and text files in Documents

- **Face recognition in My library.** Once an administrator allows it (Applications › Gallery › Device Sync › Personal libraries › **Owners may use face recognition**), each member can turn it on for their own library on **Profile › My library**. Faces are matched with the family's one **People** list, so Grandma is one person whether she is in your photos or the family's, but only you see your photos under her: nobody else, administrators included, sees them or the faces in them, and a person shared with someone never brings them along. Before, a personal library had no face recognition at all. Turning it off, or the administrator withdrawing it, removes the faces found and keeps what you tagged by hand.
- **Your own name for someone.** On a person's page, the name now has a choice: **My name**, which only you ever see ("Mom" for the person the family calls Anna), or **Family name**, what everyone sees, for those who may edit People. You see your own name everywhere you meet them (People, photos, the filter, search, Memories), and search finds them by either. Naming someone in a photo of your own library always gives them your name, so a person known only from your photos stays unnamed for everyone else.
- **Plain text in Documents.** A documents library now takes `.txt` and `.md` files beside PDFs and page images. They are shown as text, and searchable straight away without the text-reading engine. Before, adding `.txt` to a documents library's extensions did nothing: the library only ever took its fixed kinds. The edit window now lists those kinds instead of offering an editor, and a file is still taken only if it is what its name says.
- **Fixed:** switching face recognition off in a library while it was scanning let the running batch keep adding faces after they had been cleared.

## 4.103.1 — Clearer wording for the libraries a phone checks

- **Skip libraries…** on a phone’s card is now **Check libraries…**. The old name read as if a ticked library were skipped, when the phone does the opposite: before saving a photo it checks the ticked libraries, and saves nothing again that is already in one of them. The card now says *Checks … before saving*.

## 4.103.0 — Duplicate cleanup for everyone who manages a photo library

- **Duplicate cleanup is no longer only an administrator’s tool.** Anyone who manages a photo library can now run it over the libraries they manage, including their own personal library: compare the copies side by side and decide what goes. Members who aren’t administrators open it from **Gallery › Find duplicates**. Until now a personal library was never compared at all, so an old phone history that became one couldn’t be cleaned up.
- **What a cleanup finds is yours.** Everyone has their own cleanup, and only they see its results. An administrator sees that others are running and can cancel one, but can open it only when every library in it is one they could have chosen themselves — never a cleanup over someone’s personal library. Each Photo Inbox check now runs on its own instead of waiting for someone’s cleanup to finish.
- **Turn your personal library into a Public or Private library.** **Profile › My library › Convert library…** makes it an ordinary library — for an old phone history you’d like to share or have an administrator clean up. Only you can do it. Your phones keep backing up, into a new, empty personal library, and skip every photo already in the converted one.
- **Choose what each phone skips.** **Skip libraries…** on a phone’s card lets you tick the Public and Private libraries you can open; a photo already in one of them isn’t stored again in My library. Until now only an administrator could link a phone this way.
- The **Copies in family libraries** page from 4.102.0 is gone: Duplicate cleanup does the same, with a side-by-side look before anything is deleted.

## 4.102.0 — Find your photos that are already in a family library

- **Profile › My library › Copies in family libraries** finds the photos and videos in your personal library that are, byte for byte, already in a family library you can open — common after an old phone backup or an Immich library became your personal library. Until now nothing could: the duplicate cleanup is an administrator's tool whose results every administrator sees, so it never looks inside a personal library.
- **Check now** reads only the files that could match, and later checks only what is new or changed. Each copy shows where else it is. Delete the ones you tick, or all of them: only your copies go, to the Recycle Bin where you can restore them; the family copies are never touched, and each file is compared again just before it is deleted.
- **It stays private.** Only you see the list. Tags, albums and people marked on your copies are not carried over to the family copy, so nothing of your library becomes visible to others.

## 4.101.2 — More reliable image builds

- **Nothing changes in the app.** Two of the web tests could time out when the whole suite ran at once on a busy machine, which can stop a release's image from being published. They now get time to finish.

## 4.101.1 — Home tiles highlight on every side

- **A highlighted cover on Home is outlined all the way round.** In the **In progress** and **Recently added** rows, pointing at a cover or reaching it with the keyboard drew its outline on the sides and bottom only — the top edge was cut off by the row. It now shows on all four sides.

## 4.101.0 — Phones are no longer sent through your proxy

- **Phones are no longer handed an address they can't back up through.** If phone backup was set up before 4.100 and no server address was saved, a member adding a phone was given the address they had iSputnik open at — for anyone who opens it by a domain name through a reverse proxy, that name. Behind the proxy the server can't see that a phone is at home, so the phone was refused. Now that fallback is only used for a home-network address (an IP, or a name like `tower.local`); at a domain, the **Add a phone** screen asks for the administrator to set the address instead.
- **Device Sync says when phones have no usable address.** While no server address is saved and you have iSputnik open at a domain, the **Server address** row says members are given none until you set one. A saved domain that goes through a proxy the server doesn't trust is flagged too, since phones using it are refused.
- **A warning when you type a domain as the server address.** Under **Another address**, a domain behind a proxy the server doesn't trust is warned about — use the server's own address, which Unraid's **Docker** tab shows, or set `TRUST_PROXY` on the container. Otherwise you're reminded that the address must not be reachable from the internet. Neither stops you from saving it.

## 4.100.1 — Tidying after the new member page

- **The help guide shows the new Users list** — **Add person** at the top, the search and the status filter — instead of the list as it was before the member page was redone.
- Behind the scenes, the old member tabs that the new page replaced are gone, and the tool that retakes the guide's screenshots finds its database driver again.

## 4.100.0 — A new member page, one place for personal libraries, and which phone sent a photo

- **A member's page, redone.** **Overview** is now a short list of rows — their profile, who they are in the family tree and the Gallery, their personal library and phones, their access, and deactivating the account — each opening a window of its own instead of a long page of cards. **Access** starts with where their access comes from (everyone, their groups) and then lists each area they can reach — libraries, photos of people, the family tree, stories, the Photo Inbox and what was sent to them — and each library, branch or collection opens the same access window used everywhere else. **Activity** groups what they did by day. The **Users** list gets a search, a filter by status (active, locked, inactive) and **Add person** at the top.
- **Personal libraries are set up in one place: the member's page.** Turning a member's personal library on or pausing it, and giving them an existing library (photos imported from their phone, or a removed member's library), now happen only under **Security & Members → Users → the member → Personal library & phones**. Device Sync no longer offers a second way to do it.
- **An empty personal library can be swapped for an existing one.** Before, a member who already had a personal library could not be given another, even an empty one, so the library you wanted to hand them had no way in. While theirs is still empty, **Use an existing library instead** replaces it: the empty one is removed and their phones carry on backing up into the new one without being set up again. A library with photos in it stays theirs. You learn only whether it is empty, never what is in it. This also closes a gap where a member whose library was paused could be given a second one.
- **One saved server address for phones.** Setting up phone backup and **Device Sync → Change** now offer the address you are using as **Recommended**, shown in full, or **Another address** — and whichever you choose is the one address phones are given.
- **See which phone backed a photo up.** Open a photo, then its info, and on **File** a new line, **Backed up from**, names your phone and when it arrived — even after the photo was moved out of that phone's folder, and with "(removed)" if you have since removed the phone. **Camera** above it still says what took the picture: a photo sent to you on WhatsApp was taken by someone else's camera but backed up by your phone. Only you see this line, never someone you share the photo with.

## 4.99.0 — A Christmas theme, and tidier phone networks

- **A new theme, Christmas:** deep evergreen with candlelight-gold accents, serif headings and a snowy lakeside cabin behind Home and the sign-in page. Pick it in **Profile → Appearance**. The games and the TV app show their usual colours with it for now.
- **The same network can no longer be added twice for phone backup.** Setting up phone backup offered your home network and, again, a trusted network that was the same range written another way, and a network that sat inside one already chosen could be ticked as well; each made a second row letting in the same phones. Now a network already covered by one you ticked, or one already on the list, shows as included and is not added again, and the server refuses a range a listed network already covers. A wider range is still taken.
- **Other networks, with names.** The single “Another range” field in the setup becomes a small list: type a range and a name you will recognise, **Add** it, and remove any you change your mind about. A range that is already covered is refused with the network that covers it.
- **Phone backup setup fits tablets and phones.** On a tablet the network fields were too narrow for a longer range, and on a phone the **Continue** button ran past the edge of the window. The fields now stack when there is little room, and the step’s main button takes a full-width row of its own.

## 4.98.0 — See what your phone backed up

- **Backup activity, on your Profile.** **Profile › My library › Backup activity** shows what your phones actually sent: when the last transfer succeeded (apart from when a phone last made contact), how many files were stored and how many were already there in the last 24 hours, your library’s space, a daily chart for 7, 30 or 90 days, and a list of every attempt that can be narrowed to one phone or one result. Failed attempts are flagged with what went wrong. Only you see it: it never names a file, and an administrator previewing your account cannot open it. Activity is kept for 90 days and starts with this version.
- **Backup health, for administrators.** **Applications › Gallery › Device Sync › Backup health** lists every member with the state of their phone backup — working, waiting for a first transfer, needing attention, off — with their last successful transfer, last contact and library space, and opens on one member from their page. It shows when backups work, never what was sent: counts, sizes and files stay private to the owner. Device Sync’s **Last backup** is now called **Last contact**, which is what it always measured.
- **No second copy of a photo the library could not take in at once.** When a phone’s photo was stored but could not be added to the library straight away, the phone was asked for it again and each new send left another copy on disk. Now the stored file is recognised, and the photo joins the library on the next send or scan.

## 4.97.1 — Lost photos come back from the phone

- **A photo whose file went missing can be backed up again.** If a phone’s backed-up photo disappeared from the server outside iSputnik — a folder moved or deleted by hand — and a rescan marked it missing, sending it again from PhotoSync was answered “already backed up” and nothing was stored. Now it is stored again. PhotoSync normally sends only new photos, so you may need to choose the photo for transfer by hand.
- **A photo you deleted on purpose still stays deleted.** Deleting a photo in iSputnik, by hand or through Duplicate cleanup, is remembered: the phone sending it again does not bring it back, even after the Recycle Bin is emptied. An edited version of it is still backed up as new.

## 4.97.0 — Phone backup, set up step by step

- **Set up phone backup in five steps.** While phone backup is off, **Applications › Gallery › Device Sync** now opens with **Phone backup is off** and a **Set up phone backup** button. A window walks you through how it works, where members’ photos go (the storage location already holding your libraries is picked for you, with a size limit for each member), which networks may send photos (the one your browser is on now is already ticked, and your trusted networks are offered), and what phones are told. Nothing is saved until the last step, **Turn on and add my phone**, which turns it all on and opens **Add a phone** on your Profile so you can try it on your own phone first. Every setting stays on Device Sync afterwards.
- **The server address is optional now.** A member’s setup card shows the address they opened iSputnik at, when they open it from home, so most homes don’t need to type one. **Address phones use** on Device Sync is now an override, for when phones should use another address — the server’s own IP rather than a domain name, say. Phone backup counts as on as soon as a network is listed.

## 4.96.1 — A security update

- **Security update.** The library the server uses to match file patterns (minimatch) is updated past a published weakness, in which options built from untrusted input could change how a pattern matches for other callers. isputnik.home never builds those options from anything a visitor sends, so it could not be reached here; the update closes it anyway.

## 4.96.0 — Relatives who wrote books

- **Link a relative in the family tree to the books they wrote.** A person’s profile has a new **Books** tab. An administrator chooses **Link an author** and picks the name their books are under — someone who wrote under two names, in two alphabets or a pen name, can be linked to both. Their books then show on the tab, each once, and only the ones in libraries the reader can open: the link opens nothing new to anyone. Readers see the tab only for a relative who has books.
- **The author’s page names the relative.** An author linked to someone in the tree now says **In the family tree:** with a link to their profile, to everyone the tree is shared with. Administrators can also make the link from the author’s page with the new tree button, **Link to family tree**. Merging two authors keeps the link.

## 4.95.0 — A clearer document page, and phone backup set up in one click

- **A document's page is easier to read and to work with.** Its name now sits under a short path (Documents › the library), beside a tile saying what kind of file it is and small badges: whether it is encrypted or archived, whether its text has been read, and its size and pages. **Download** is beside the name, and the rest — Move, Read again, Archive, Delete — wait in a **⋯** menu, instead of two rows of buttons above the form. The form has **Details** and, for administrators, **Activity** (what used to open as History in a window of its own); **Save changes** and **Cancel** sit at its foot, always in reach. The date on the paper and the date it is valid until share a line.
- **Phone backup's server address in one click.** Device Sync needs the address phones use to reach this server at home. The server cannot see it from inside its container, but your browser can — it is the address you have the control panel open at. While none is set, Device Sync now offers it with **Use it**, and the address window offers it beside the field. It is only offered when it is plainly a home-network address (like 192.168.1.20:4000 or tower.local), never a public one, and nothing is saved until you click.
- **Fixed: a filter you could not untick.** The Filters box listed only what something was in, so a filter still applied — say Expiring soon, once nothing was expiring — vanished from the box while the page kept using it, and only its chip could clear it. Anything ticked now always stays in the box, on every page that has one.

## 4.94.0 — Document reminders you set on each paper

- **Choose who is reminded when a document expires.** When you give a paper a **Valid until** date, you can now have an email reminder sent: 1 week, 1 month, 3 months or 1 year before, and again on the day if you like. You choose who gets it — people or groups who can open that library. It starts on for you, a month before and on the day, the first time you set a date. Until now the only reminder was one email to everyone who could open the library, 60 days ahead, whether the paper was theirs or not; that has been replaced.
- **The email stays private.** It names the library and the date, never the document itself, so nothing sensitive sits in an inbox. Each reminder is sent once; a new date starts it afresh, and clearing the date removes it. Archived papers are left alone.
- **Document reminders are on unless an administrator turns them off.** The switch under Notifications is now called **Send document reminders** and is on by default, since nobody is emailed until they are picked on a paper. If the server has no email set up, or the switch is off, the paper's form says so and links to the place to fix it. Papers that already had a date get no email until someone sets a reminder on them.
- **Fixed:** with no email server, saving the Notifications page could be refused even when you were turning something off.

## 4.93.2 — The video page's row editor says what Recently added shows

- **A Recently added row on the video page says it keeps to the last 30 days.** Such a row shows only what arrived in the last 30 days, and the page leaves out a row with nothing in it — so a row saved for a library with nothing new seemed not to have been saved at all. The Customize window now describes the order as **Added in the last 30 days**, and when you choose it, says that an empty row is not shown and that its View all still lists everything. To have a row that always shows, choose Title or Year order.

## 4.93.1 — Documents says why papers aren't read, and security updates

- **Documents says why papers aren't being read, and offers the fix.** When the engine that reads papers is reached over plain HTTP — the usual way on Unraid — Documents waits until an administrator allows that exact address, because the papers would cross the network unencrypted. Until now it waited in silence, with a message that named a settings page to go and find. Now the Documents page asks, with **Trust this connection** right there (from the home network; elsewhere it links to the setting). The Dashboard's Finish setting up lists it, the faces container's pairing page mentions it when its address is HTTP, and the Documents overview says what it is waiting for and links to the switch instead of to Services, where nothing looked wrong.
- **Papers are read as soon as the connection is allowed.** Allowing it used to leave the papers that had waited unread until the library's next scan; now they are read straight away.
- **Security updates.** The library that makes a story's text and the help guides safe to show (DOMPurify) is updated past two published weaknesses, one of them high. The file-matching libraries used when making backups and when building the app (minimatch, glob and readdir-glob) move to their fixed versions. Nothing changes in how the app looks or works.

## 4.93.0 — Documents, photo search by what a picture shows, and a first run in three screens

- **Documents: a library for the family's papers.** A new application beside Gallery and the book libraries keeps letters, bills, contracts and certificates. Add papers from a folder, by upload, by photographing a paper page by page into one PDF, or through the household's scanner folder, whose scans wait in a **To file** tray until someone files them. Each document has a category, tags, who it is from, and dates it is valid from and until. Document libraries answer on the home network only. Documents is marked experimental until its encryption has had an outside review — keep your own copy of anything you cannot afford to lose.
- **Find a paper by what it says.** Documents reads the text of every PDF and photo of a page, in English and Russian, and search finds a paper by any word in it, with the passage shown. Reading needs the faces container at **0.3.0 or newer**; without it papers are still kept, filed and searched by title.
- **Encrypted document libraries.** A library can keep its papers, their pictures and their text encrypted on disk, locked with a passphrase and a recovery key that also works without the app. While locked, Documents says so instead of looking empty.
- **Papers that file themselves, and that expire.** Category keywords and correspondents' match words file a paper as it arrives, and the date and the sender are read off the letter. A paper can expire or be archived, and retention rules delete papers after a time, with an email two weeks before. Deleted papers wait in their own recycle bin, and a paper can be protected from deletion.
- **Search photos by what they show.** Type "mountains" or "a birthday cake" into Gallery search and the photos that look like it come first, with nobody having tagged them. Off by default; switch it on under Applications › Gallery › Recognition, which now holds face recognition too. Needs the faces container at 0.2.0 or newer.
- **A first run in three screens.** After the first account, setup asks only what it cannot guess: which applications you use and where their files are, with the folders the server can see offered first; whether to back up (on, nightly, keeping the last 7); and then opens your first library. Everything else is asked where it starts to matter — email where members are invited, encryption when Documents first opens — and a **Finish setting up** card on the Dashboard lists what is left, each item one click from its page.
- **Tags and categories, one page per application.** The control panel's Tags page is split by application, and book and document categories share one page.
- **Home's Media cards follow the theme**, drawn in one flat style.
- **Missing photos: Remove all now.** The Missing photos page removes every listed photo at once, after a confirmation that counts them, instead of waiting out the 30 days.
- **HEIC photos get thumbnails and faces again.** They are decoded by libheif, which also gives encrypted document libraries their previews.
- Security updates to three libraries the server uses (ws, cross-spawn, terser). No manual steps: the new tables are created on start.

## 4.92.2 — Maps draw again

- **Maps show the map again, not a black square.** Photo, story and family-tree maps showed their dots over a black background. The map service changed the name of the tile set its styles point at, and this server did not recognise the new name, so it left out everything drawn from it — roads, water, land and labels. It now accepts both names; they serve the same map.
- **Private libraries say who can open them.** The visibility option read "owner and admins only", but an administrator who is neither the owner nor added cannot open a private library until they take ownership. The option and the access dialog now say who can open it and where an administrator takes ownership.

## 4.92.1 — The setup guide's backup count, and page titles on one line

- **The setup guide says how many backups it keeps.** Switching the nightly backup on in the guide's Backups step said "keeping the last [object Object]" and left **Keep the last** empty, because the guide still read one number where the server has kept a count for each kind of backup. It now shows and saves the count for the full backup, the one the guide switches on.
- **A browse page's title stays on one line.** On windows between about 1500 and 1700 pixels wide, where the title, the search box and the tools share a line, a title such as **Authors** was squeezed until it broke across two lines. The title keeps its width and the search box gives way instead.

## 4.92.0 — Video settings on two pages, and pictures of how things work

- **Videos has two tabs: Video Streaming and Video Downloads.** Everything about watching is on one page and everything about downloading on the other, in place of one Settings tab with pages behind it. Each opens with a small diagram of what the server does — play the film as it is, use a kept copy, or convert it — so the settings under it make sense. The diagrams are left out on tablets and phones.
- **Hardware & transcoding, led by the hardware test.** One row shows the GPU, the CPU, memory and the disk cache; under it, the kinds of film this server converts fast enough to watch, lit only once the test has run; and beside it the settings the test recommends. **Viewers at once** says what the test measured.
- **Choose where video is kept, in the app.** Disk & memory has a **Change** button that picks the folder for converted video and download copies — beside your libraries, on the cache disk or on another disk — with the same folder picker as Add library. It no longer has to be set on the container. Room for kept video and memory for converting are sliders with a number you can type, and unused video can be removed after 7, 30, 90 or 365 days. Needs the video add-on 0.42.
- **Video Downloads says what is happening.** The queue, download copies, titles kept ready and the room they share in one row, with what is next; then the rules — when copies are prepared, how many at once, how many each member may have waiting, and the speed away from home. A member's own download now says its place in the queue and about how long is left.
- **One Maps page.** Offline maps, photo place names, sign-in locations and road routes are set on System Settings › Maps, with what each adds and which pages use it. Gallery, Stories and Family Tree link to it and show how each feature stands.
- **How phone backup works, on Device Sync.** A diagram of the four checks a photo passes — allowed network, signed in, room left, not already stored — and what happens when one says no. A check turns amber while it is stopping a phone, with a button to that phone or to adding a network.
- **How this server is protected, on the Security overview.** The four layers that matter most — proxy, IP auto-block, two-factor and sign-in alerts — each with how it is set, its grade and what it stops, above the Protection level.
- **Security & Members in two sections.** The group opens on a page listing **User Management** (Users, Groups, Invite links, App access) and **Security Policies** (Overview, Policies, Trusted networks, Blocked IPs); each section has its own row of tabs. **Sign-ins** and **Sign-in locations** are tabs on the Dashboard now. Old bookmarks still land on the right page, except that the Security group's own address opens the new list.
- **Russian.** Converting video is called «преобразование» everywhere in the control panel, and the new pages were read through in Russian.

## 4.91.0 — Libraries page by page, one shape for every application

- **Libraries, easier to find and to set up.** Libraries & Scanning › Libraries has a button per type — All, Gallery, Video, Ebooks, Audiobooks, Personal — each with its count, in place of the type dropdown; the list shows twenty at a time, and a right-click anywhere on a row opens its menu. Scanning and where the files live sit beside the list. A library's own page is four sections — General, Access, Scanning and Advanced — with one row per setting that says what it is set to now and an Edit that opens that one setting, so nothing hides inside another dialog any more. The way a book library reads its folders is called **Scanning rules** everywhere, and the Add library step is **Folder structure**.
- **One access window, as a table.** Who can see a library, album or collection is a table of people and groups with their role beside each. The role menu lists every role with what it allows, then Deny access and Remove access; tick several rows to change them together. Changes are saved as you make them.
- **Every application's Overview in the same shape.** Gallery, Videos, Ebooks, Audiobooks, Stories, Family Tree and Games each open on cards for what they hold, then Visibility & access, Features with their switches, their tools, and Activity & troubleshooting. The Organize tabs are gone — an application's tools are on its Overview, and Video genres, Book categories, Duplicate cleanup, Missing photos and Video streaming are pages under it; old addresses still lead to the right place. Backups are on Infrastructure › Services, where each server and container has its own. Sign-in locations moved under its map on Security, and Road routes to Stories › Settings. Offline maps gained a **Kept maps** row with Clear, which empties the kept maps and leaves keeping them on.
- **Diagnostics and Logs, the same for every part.** This server's Diagnostics page has the video container's shape — Overview, Tests, Server log and Reports — and so do Games and Faces while they answer. Infrastructure › Logs shows this server's own log lines beside its events, as it already did for a container, and the two are named apart: **Events** is what someone was recorded doing, **Server log** is what the program printed.
- **Live sessions say what is being converted, and why.** Each stream on Diagnostics › Video shows Video, Audio and Subtitles rows: what the file has, what the player is sent, and which steps the graphics card does. This needs a current video container; an older one shows the cards as before. Now playing was the same list on a second page, so it joined Live sessions — its button, the Dashboard's link and the old address all open it.
- **Personal libraries: the location and the switch are separate.** Storage's Personal libraries row used to lead to the top of Device Sync with nothing open. It now opens the window that says where personal libraries are made; the location is a row of its own, and the switch stays off until one is chosen. Device Sync looks the same whether phone backup is set up or not — the Phone backup tile says Off and what it is waiting for.
- **Under the hood.** Seven places that tidied a folder path, an address or a category name now do it in a single pass. Each input was already limited in length, so nothing was exposed, but the old way could be made slow by a long run of one character.

## 4.90.1 — Security updates for bundled libraries

- **Security updates for bundled libraries.** The part of the server that hands out the app's own files now uses patched versions of two file-matching libraries that had published denial-of-service advisories. Nothing here ever passed them input from outside the app, so no one was exposed, but the fixed versions are in. The tools that check the code before each build were updated for the same reason.

## 4.90.0 — A clearer control panel, Diagnostics for every part

- **The control panel, redrawn as cards.** Each application's Overview opens on a status banner over cards for what it uses — its libraries, connection, access and storage — and its Settings and Organize tabs are cards too. Device Sync is one page with its statistics; Storage is grouped by what the files are to the family, with library locations by drive and personal libraries as rows; and one access window, with switches, now grants access everywhere. Pairing a container walks you through setup steps until it is paired, then shows a summary. Every page starts with the same back line — Back, then where the page sits — and buttons follow one standard.
- **Diagnostics for every part.** Infrastructure › Diagnostics has a page for this server and for each container beside it, with a report you can save (the last ten are kept) and private details left out unless you switch them on. This server can test its folders, its last backup and its disks; logging can be raised for a while and goes back on its own. The video container's page shows its hardware and formats, what is being watched right now with live graphs, and its GPU tests.
- **Now playing and the hardware test for video.** Videos has a Now playing page, showing each stream as it plays. The video container's hardware test measures conversion speed, how many conversions run at once and how fast its disks are (video container 0.41.0). A library's metadata pass shows while it waits or runs, the film grid fills the page, and a film has a way back to its list.
- **An album shared with you shows all of it, wherever you open it.** Someone who sees only the photos of the people shared with them opened an album sent to them from Gallery and saw just the photos with those people in it; only For you showed the whole album. Gallery › Albums, the album's page, its download, Review mode, an album block in a story, the home feed and the TV now all show what the album share opens — never more than its sender may share — and Review mode and story album blocks also show the photos you see by person when the album was not sent to you.
- **Thumbnails of what was shared with you.** A photo, an audiobook or an ebook shared with you from a library you can't open opened fine but its tile was a broken image, in the album, in For you and in the lightbox. Its cover, preview and the faces on it now show, and stop showing soon after the share is withdrawn.
- **A slideshow's movie plays only for someone who may see every photo in it.** The rendered movie has every photo in it and can't leave one out, but anyone who could see one of the slideshow's photos could play or download it. Now only its creator, an admin, or someone who may see all its photos gets the movie, as it already was on a TV; everyone else plays the slideshow live with the photos they may see.
- **The app opens much lighter.** Its scripts and styles were sent uncompressed, and a browser asked for them again on every visit: a first visit downloaded about 1.9 MB. They are now sent compressed and kept by the browser until a release changes them, the control panel's text loads only when the control panel opens, and Home fetches the ebook reader and the photo viewer once it has appeared rather than before. A first visit is now about 300 KB, and later ones download almost nothing until the next release. Reading downloaded books offline works as before.
- **Fixes.** Home asks once for what to continue, shows a poster per title, and says so when a row could not load. Dialogs no longer scroll the page sideways, values on a phone no longer break mid-word, arrow keys move through every row of tabs, and Security's policy names no longer break in a narrow table. No database changes need anything from you: one new table, for saved reports, is created on start.

## 4.89.1 — A damaged ebook no longer stops the scan

- **One damaged EPUB no longer stops the whole ebook library scan.** A book whose zip was broken ("Invalid CEN header") opened without complaint and failed only when the scanner read the first file inside it, where nothing caught the error: the scan stopped, every retry hit the same book, and the library ended on **scan error**. A book that can't be read is now added with its title taken from its file name and no cover, and any other error in a single book is logged and skipped, so one book can never stop the scan again. Thanks to Stefan Knol for tracking it down.

## 4.89.0 — Diagnostics for bug reports

- **A diagnostics report to attach to a bug report.** Control panel › Infrastructure › Diagnostics puts together what a bug report needs, so nobody has to ask what you are running: this server's version and machine, the containers beside it and whether they answer, the libraries and their scan state, the failures in the activity log over the last two weeks, and what each container says about itself. The video container (0.38.0 or later) adds its ffmpeg, what its GPU check found and the GPU's recent failures, its conversion settings and the warnings and errors in its log. **Copy report** and **Download .txt** take it, and **Open a bug report** opens the form with your version filled in.
- **It keeps your family's details out unless you ask.** People's names and emails, library names, folders, file names, IP addresses and web addresses are replaced with `<person>`, `<name>`, `<path>`, `<ip>` and `<host>` until you turn on **Include names, folders and addresses**, which warns that bug reports on GitHub are public. Every part can be left out, the whole report is shown before you copy it, and nothing is sent anywhere by the app. The bug report form now asks for it.
- **The video cache in the guide.** The Video guide covers the cache settings from 4.88.0 (where conversions are made, Keep ready, when downloads are prepared), with screenshots, and the control panel search finds them.

## 4.88.0 — Video kept ready, downloads on your terms

- **Converted video starts in memory.** Films a browser can't play as they are are converted in memory first, and on a disk only once the video container has one of its own. Settings › Video › Converting video shows the fast disk and its free space, or says there is none and how to map one, and offers memory only, memory then the disk, or the disk only, with one memory limit for everyone. Before, an empty Transcode folder on Unraid quietly wrote conversions and copies for download inside the container. Needs the video container 0.35.
- **Watched together, converted once.** Two people watching the same film at the same quality share one conversion, and the second one doesn't take a place from the household's limit. Converting video marks who is watching together.
- **Films kept after watching.** A film that had to be converted is kept once someone has watched it to the end, so it plays next time with nothing converted; one left mostly watched is finished off in the background. Kept films and copies for download share one room (Room for kept video, 50 GB to start with), listed on Settings › Copies for download.
- **Keep ready.** An admin can keep a film, a show or one season ready from its More menu: converted ahead of time at 1080p, 720p or 480p and never removed to make room, with a show's new episodes following. Titles kept ready are listed beside the copies, with how far each has got.
- **When downloads are prepared.** A new page under Settings › Video sets when the video app does its background work — right away, when the server is idle, or only at night — how many jobs at once, how many downloads one member may have waiting, and a download speed for copies going away from home. The queue is shown there, with Run now, Move to the top and Take off the queue. A download waiting to be prepared says whether it waits for the night or a quiet moment.
- **Game guest links open again on a home network.** A guest link now uses the address the inviter reached this server by, instead of a developer address that opened nothing when the server's address was never set.

## 4.87.0 — The control panel, rearranged

- **The control panel, rearranged.** Five groups instead of six — Infrastructure, Libraries & Scanning, Applications, Security & Members and System Settings — and the group you are in lists its pages down the side. Each application (Gallery, Videos, Ebooks, Audiobooks, Stories, Family Tree, Games) now keeps everything about it in one place, with a short row of tabs from **Overview**, **Device Sync**, **Organize** and **Settings**. Before, the panel sorted pages by kind, so Gallery’s duplicate cleanup sat under Maintenance, its maps under Settings and its phone backup under Library. Old bookmarks still land on the right page.
- **A Dashboard that says what needs you.** It opens on what needs attention, each item with the page that fixes it; then the services beside this server with their addresses, the room left on each disk and how it has grown, how the server is used, and what it is doing now.
- **Settings that read like a phone’s.** Nearly every settings page is now one column of grouped rows: each row says how it stands, and a row that leads somewhere opens a page of its own with Back. Switches and choices save the moment they change and numbers when you leave the field, so the Save buttons are gone — except on Email, where half-typed mail settings would break sending in between. Networks, blocked addresses, members, groups, invite links, quote packs, backups and scheduled jobs are lists you can open one by one, instead of wide tables with a row of buttons each.
- **Turn a scheduled job on or off from the list.** Each job on **Scheduled jobs** has its switch on its row; the rest of the row opens it, with its schedule, when it last ran and what it reported, when it runs next, and **Run now**.
- **Video settings, untangled.** **Applications › Videos › Settings** was one long page of four unrelated cards. It is now a short overview — converting video, the quality away from home (chosen right there), posters and descriptions, finding intros and credits (switch on the row) and copies for download — each opening a page with its explanation and settings, and every change saved as you make it.
- **App access, a person at a time.** **Add a person or group** opens a search; whoever you pick starts as a member, and their row changes their role or removes them. Each thing an app does keeps its own “allowed from” choice.
- **Phone backup in one place.** **Gallery › Device Sync** holds the phones, the networks they may back up from, the address they use and members’ personal libraries, each opening its own page.
- **Help is one click away.** A **?** beside your name opens **Help & feedback**: the help guides and About iSputnik for everyone, and for administrators **Ask the community** (GitHub Discussions), **Report a bug** — the form already knows which version you run — and **Request a feature**. Before, help sat at the bottom of the menu under your name, where nobody looks for it. In the classic layout it is the sidebar’s **Help** item, and on a phone the end of the **Profile** tab.
- **Orbit is the default theme.** Until an administrator picks a default, the sign-in screen and new accounts now start on Orbit, the iSputnik theme, instead of Minimalist. Accounts keep the theme they already have.
- **The setup guide matches the control panel.** Its storage, Recycle Bin, backup, alert and email steps use the same rows as the pages they set.

## 4.86.2 — Stop preview, stopped

- **Stop preview ends the preview.** On a server reached over HTTPS, **Stop preview** reloaded the page but left you looking at the app as the member, and even signing out and back in dropped you straight into the same preview — only clearing the browser’s site data got you out. The browser was quietly refusing the request to forget the preview. It now forgets it on Stop, on signing out, and whenever anyone signs in, so a fresh sign-in always starts as yourself. Thanks to Stefan Knol for the report and the recording (#102).
- The same slip left sign-in, two-step and passkey cookies behind after they had served their purpose on HTTPS servers. They were already useless by then; they are now removed properly too.

## 4.86.1 — Busy add-ons get a breather

- **A busy or slow add-on no longer gets hammered.** When the video engine (or another add-on container) answered a request with *busy* or *took too long*, this server quietly asked again up to ten times, milliseconds apart, instead of passing the answer on — its *try again in 2 seconds* was read as 2 milliseconds. For video, one refused request during a quality switch became a burst that restarted the conversion about twenty times in under two seconds. The answer now goes straight to the player, which waits as asked. Thanks to Stefan Knol for tracing it (#103).

## 4.86.0 — Continue watching, tidied; Recently added, kept recent

- **Take something off Continue watching.** Each card in the row now has a ⋮ menu with Resume, Details and **Remove from Continue watching**. Removing an episode takes the whole show off; removing a film takes off every part of it. It’s only for you, your place in it is kept, and playing it again brings it back. Before, a film you gave up halfway or a show you never meant to go on with stayed there for good. Needs the video engine 0.34.
- **Every card in Continue watching has its picture.** Only the first eight cards fetched one, so on a long row the last few showed the placeholder art. The same went for the In progress row on Home.
- **Recently added means the last 30 days.** On Home and on the video page, Recently added now shows only what arrived in the last 30 days, and the row is left out when nothing that new has come. Before, it always showed the newest titles, however old, so a film added a year ago still read as new. **View all** still lists everything by the date it came, and the photos card keeps its own week.
- **Books and video are in date order together.** Home’s Recently added row used to take a book, then a film, then a book, because the video app didn’t say when a title came. They are now sorted by date, newest first.
- **A new season makes a show new again.** A show moves back to the top of Recently added when an episode it didn’t have arrives. Renaming or moving a file doesn’t count. With the video engine 0.34, counting from the episodes it finds after the update.

## 4.85.1 — Back to the film, and why it won’t play

- **The player’s back arrow opens the film.** The arrow beside a film’s or show’s title in the player used to step back to whatever page you were on before, which could be anywhere. It now always opens that title’s page, and its tooltip says so: *Back to* followed by the title. Your browser’s own Back button still returns to where you were before you started watching.
- **Logs now say why a film can’t play in the browser.** When a browser can’t decode a film, the player showed *This can’t play here* and sent you to Logs, but nothing was written there: the server had sent the film without any error. The player now writes the browser’s own reason to Home’s log, once an hour per person and film. It also gives up after two retries instead of downloading the same part of the film over and over.

## 4.85.0 — Link a TV in one step

- **Link a TV from any phone in one step.** Scanning the TV's code with a phone that wasn't signed in used to open the sign-in page, then ask for your password a second time to approve the TV. Now the link page itself signs you in and links the TV: your email and password, and the two-factor code if your account uses one. The usual sign-in protections apply. A phone that is already signed in still confirms with its password.
- **"Everyone" in Watching as.** On the video page, watching without a profile is now called **Everyone**, as it is on the TV. iSputnik TV 0.14.0 links one account per TV and lets the household's profiles (Kids and the rest) tell people apart, so a TV no longer adds more people, each signing in on a phone.

## 4.84.0 — How fast is the TV's connection?

- **Test the connection speed from the TV app.** iSputnik TV 0.13.0 can measure how fast it downloads from your server and say what that is enough for, such as *42 Mbit/s: enough for 1080p*. The server sends it a few seconds of data to time. Only signed-in devices can ask, and only a few times a minute.

## 4.83.1 — Video progress, easier to see

- **Clearer watch progress.** Movie and episode cards now have thicker, rounded progress bars set slightly inside the artwork, with an opaque track and outline. Season counts, resume actions and the home banner use the same treatment.
- **Progress and watched checks follow your theme.** Both use the current theme's accent color. Contrasting tracks and outlined check badges keep them visible over artwork in every theme, including Minimalist.

## 4.83.0 — Video pages, tidied

- **A poster's menu is beside its name.** The ⋮ now sits under the poster, next to the title, on every film and show: always there, never over the picture, and the same with a finger as with a mouse. Before, it appeared over the art only when you pointed at it. The menu also has **Add to My list** and, for a film, **Download**.
- **Marks in the corner.** The watched check and a show's "8 unwatched" are in the picture's top-right corner; a film left part-way has a gold bar along its foot.
- **One row of buttons on a film's or show's page.** Play, My list, Download for a film, and a ⋮ with the rest: Mark as watched or unwatched, Reset progress, Add to collection and, for admins, Edit. Before, they ran to two rows.
- **The season row says where you are.** The season tabs now share one row with "5 of 10 watched", a bar, and the season's ⋮, which marks the whole season and holds **Download season**.
- **Episodes.** Each episode's ⋮ is beside its name: Play episode, Mark as watched, Download episode. Its line says how long it runs, and *On this device* once it is downloaded.
- Continue watching says how long is left in minutes: *47 min left*.

## 4.82.0 — Downloads you don't wait for

- **Two ways to download a film or episode.** **Optimized for this device** is a smaller picture: 480p is suggested on a phone (about 0.7 GB for a two-hour film) and 720p on a tablet or computer (about 1.4 GB), and you can pick another. **Full copy** is the file as it is, and starts at once.
- **The server prepares an optimized copy, and you don't have to wait for it.** The dialog says about how long it takes. Close iSputnik and come back later: the copy is waiting in Downloads and comes down by itself as soon as the app is open on that device, at the full speed of the connection. Before, the film was converted while the phone waited, which was slow, loaded the server throughout and needed the app open from start to finish.
- **Email me when it is ready**, a tick box in the dialog where email is set up and your account has an address. One email per request, so a whole season sends one.
- **A prepared copy is kept on the server**, so the next person who wants that film gets it at once. Control panel → Settings → Video → **Copies for download** sets how much room they may take together (20 GB to start with), shows what they take, and removes them all. Copies are made one at a time, on the GPU when the video container has one, and wait while anyone is watching.
- A prepared copy is one ordinary MP4, so it plays on any iPhone or iPad; a converted download no longer needs iOS 17.1.
- This needs the video container 0.33 or newer; update it with this release. With an older one, an optimized download is still converted while the app waits.

## 4.81.0 — What you have watched

- **Every video poster says where you are in it.** A bar along the foot of a film you left part-way, a check in the corner of one you finished, and "8 unwatched" on a show you have started; on a show's page each season says 6/10 watched. A title you never started says nothing. Before, a grid of posters could not tell you what was new, started or done.
- **Mark it by hand.** A film seen at the cinema, four seasons watched somewhere else, a series to watch again: **Mark as watched** and **Mark as unwatched** are on a film's page, on a show's page for all of it, beside each season's count, and in the **⋮** menu of every episode and every poster. **Reset progress** forgets the place you stopped in a film. The menu offers only what applies. A whole show or season is asked about first.
- **Play and Continue watching follow at once.** Mark seasons 1 to 3 watched and season 4's first episode is next; a new episode of a show you had finished brings its count back.
- **Filter → Watched** narrows the video page to Unwatched, In progress or Watched, any of them together.
- The marks are yours alone: each account, and each viewing profile, has its own. Bars, counts, the filter and marking a whole show or season need the video container 0.32 or newer; with an older one a single film, episode or part can still be marked on its page. The TV app does not show them yet.

## 4.80.0 — Films for the road

- **Download a film, a season or an episode and watch it with no connection.** A film's page has **Download**; a show has **Download season** above its episodes and a download button on each one. It is kept on the phone, tablet or computer you are holding and plays there on a flight or anywhere the server can't be reached. Before, video needed the server for every minute of it.
- **Pick the quality.** 720p is offered first, about 1.4 GB for a two-hour film; Original is the file as it is. The dialog says roughly what each takes and how much room the device has. Away from home the choices stop at the admin's **Quality away from home**.
- **Keep iSputnik open while it downloads.** One film downloads at a time and the rest wait their turn. A download that is interrupted (the screen locked, the connection dropped, the app closed) carries on where it stopped the next time iSputnik is open. Downloads wait while you watch something from the server, and a film being converted for a download takes one of the places under **People watching converted video at once**.
- **Downloads** lists them under **Movies and shows**, with Play, Pause, Resume and Remove. A downloaded film plays from the device even at home, so it starts at once; with no connection, open it from Downloads. Where you stopped is remembered on the device and sent to the server when it is next reachable.
- What is kept: the picture at the quality chosen, the sound track in the language last picked in the player, and text subtitles. Blu-ray and DVD picture subtitles are not. iPhones and iPads need iOS 17.1 or newer to play a downloaded film that had to be converted. Nothing extra is stored on the server, and the video container needs no update.

## 4.79.0 — A player that gets out of the way

- **Nothing on screen but the film.** The player for movies and shows lost its permanent bar: the picture now fills the whole window, and the title and the controls are drawn over it. Move the mouse, tap the picture or press a key and they fade in; about three seconds after the last movement they go again, the mouse pointer with them. Paused, they stay. Before, a header sat over every film and the browser's own controls sat under it, different in every browser.
- **Its own controls, the same everywhere.** Play and pause, ten seconds back and forward, the next episode, a thin amber line showing where the film is (point at it to see the time, drag it to go there), volume, subtitles, settings and full screen. A click on the picture pauses; a double click is full screen.
- **Settings, Subtitles and More.** The gear holds **Quality**, **Sound** (where a film has more than one track) and a new **Speed**, from 0.5× to 2×. **CC** chooses the subtitles. **More** (⋯) has **Start over**, a new **Playback information** (whether the film is sent as it is or converted and why, the picture's size, the sound track) and, for admins, **Mark intro**.
- **The keyboard.** Space or K plays and pauses, ← and → jump ten seconds, ↑ and ↓ change the volume, M mutes, F is full screen, S still skips the intro. The letters go by the key's place, so a Russian layout works.
- **How loud is remembered** in each browser, like the sound language, the subtitles and the quality already were.
- "Resumed at" now steps aside after a few seconds instead of staying over the picture; Start over is always under More.

## 4.78.2 — Know when a device is linked

- **The admins are emailed whenever a device is linked to any account.** The email names the account, the device (say, the TV app on Android), where it asked from and when, and how to end its session if nobody expected it. Before, only the account owner got a receipt, so a household member talked into approving a stranger’s code was the only one who knew. It is on by default; turn it off under Control panel → Security → Policies → **Linking devices**. Needs email set up in Settings → Email.
- **Fix: a device link typed in capitals now works.** The address a TV shows (`/link/` and its code) is read off the screen and typed, and a phone that capitalised it as `/LINK/…` sent you to sign in and then to the home page, with the code forgotten. Any case is accepted now.

## 4.78.1 — System data is chosen for you

- **A new install no longer stops at the Storage page before its first library.** Home now takes the folder next to its database as system data when it first starts: `/config` in Docker, the `data` folder beside the app otherwise. Before, every new install had to open Control panel → Library → Storage and confirm that same suggested folder before any library could be created, and the page did not say so until you tried.
- You can still change it on the Storage page; thumbnails, backups and metadata follow it as before. An install that already has system data or libraries is not touched, and a suggested folder the app cannot write to is still left for you to choose.

## 4.78.0 — Quality for viewers away from home

- **A Quality menu in the video player.** Beside Sound and Subtitles: **Original**, **1080p**, **720p** or **480p**. Pick a smaller one on a weak Wi-Fi corner or a phone and the engine makes that picture while you watch, from where the film is; a film already smaller than the rung plays as it is. The choice is remembered in that browser, one for home and one for away, and the next film starts in it.
- **Viewers away from home are held under a cap.** Someone watching from outside your network starts at **Quality away from home** (Settings → Video → Converting video; up to 720p to start with) and can only go lower. Before, a Blu-ray rip went out at its full 30 Mbit/s or more, which no home upload link carries, and stalled; one viewer at 720p needs about 5 Mbit/s. Set it to *The file as it is* to turn the cap off. At home everyone still gets the file as it is unless they pick less.
- **The engine now looks at a film's size, not only its codecs.** A picture taller than the rung asked, or heavier than the most the rung would make, is re-encoded down to it even when a browser could have played it as it is. The *Converting video* card marks each viewer's rung beside GPU/CPU and HDR. Needs **isputnik.video 0.31.0**; an older engine shows no menu and no setting.
- The TV app is unchanged: on the home network it plays the original as before. Automatic switching by connection speed and per-film offline copies are planned, not built (`docs/video-quality-plan.md`).

## 4.77.0 — Photos on the TV

- **Photos come to the TV, as a controlled view.** A TV may be watched by more people than the photos' owners, so it never gets the whole gallery: only the slideshows and albums an admin puts on its list. No folders, timeline, people or search.
- **On TV, on the Photos page.** Admins find it on the Albums and Slideshows views: add a slideshow or an album, put them in the order the TV shows them, and take one off again (nothing is deleted). Each line says which profiles see it: **Everyone but restricted profiles** (the default), **Everyone**, or **Only…** chosen profiles and "Without a profile". That is how *Kids* gets Grandma's birthday album and nothing else.
- **A person's own access still applies on top.** The list only ever narrows: a photo the person signed in can't open on the website never shows on the TV, even inside a picked album. A slideshow's rendered movie plays on the TV only when the viewer may see every photo in it; otherwise the TV plays the slideshow live, with just their photos.
- **A TV can't wander off the list.** A TV's session reads only its list's albums and slideshows, their photos and videos, their music and allowed movies; everything else in Photos is refused, and it can change nothing.
- The TV app's **Photos** tab arrives in **iSputnik TV 0.11**: a banner and rows of slideshows and albums, a full-screen viewer with each slideshow's own timing and transitions, music, videos playing in place, and a caption with the date, place and who is in the photo. The tab appears only when something is on the list for the profile watching.

## 4.76.0 — Who's watching

- **Viewing profiles, as on Netflix.** An admin sets up the household's ways of watching video — *Kids*, *Russian*, *Classic* — on the video page under **Customize › Profiles**. Each has a name, a colour, the video libraries it shows and rows of its own (set on its tab in Customize; until then it shows the household's rows).
- **Every TV and browser can watch as a profile.** The TV app asks **Who's watching?** when it opens, and the video page has a **Watching as** menu. A profile only ever narrows what the person signed in may see — search, title pages and sets show nothing outside its libraries — and it changes Video only: photos, books and the rest of the app stay the account's.
- **Each profile keeps its own history.** Continue watching, watched marks and My list belong to the profile, the same on every TV whoever is signed in, so the cartoons stay out of the grown-ups' Continue watching. Without a profile, everything is your own, as before.
- **Restricted profiles and a household PIN.** Getting into *Kids* is free; getting out needs the PIN, set by an admin with their password (4 to 8 digits; 5 wrong tries lock entry for 15 minutes). On a TV the PIN also guards choosing another person linked on it, linking someone new and unlinking. Without a PIN, the Profiles tab says that anyone can still switch away.
- Profiles made in the short-lived **Profile › TV profiles** tab that slipped into 4.73.1 become household profiles, and a TV wearing one keeps it.
- The video engine needs its own update for profiles to keep their own history: **isputnik.video 0.30**. An older engine keeps working, and a profile then shares the history of whoever is watching. The TV app's profiles and PIN pad come in **iSputnik TV 0.9**.

## 4.75.0 — Who was at the door

- **A failed sign-in now names the person and the device.** Security › Sign-ins used to gather every failed attempt under *Not signed in*, because a wrong password proves nothing about who typed it — but it does say whose account was tried. Each failed attempt now counts against the account whose name was typed, in the People table and in that person's own dive, and the attempts table shows the browser or phone it came from, with the account's name under the address. Names that match no account still gather under *Not signed in*. Attempts logged before this update are matched up by the name they tried; the device they came from was never recorded.
- **A locked account shows on the page.** Being refused at a locked account counted nowhere, so an account could be locked for half an hour while Sign-ins looked quiet. Those refusals now count as failures with a **Locked out** result, the Failed card says how many there were, and the person's row says **Locked out now** with an unlock button — the same rescue as Members › Users.
- **4.74.0 never reached the image registry.** Its build failed on a lint check over the Library mockup scripts in the docs folder, which are prototypes rather than the app; they are now excluded from the check, and ten database-upgrade tests that the Stremio removal had left failing are fixed. This release carries everything 4.74.0 announced, including the removal of the Stremio add-on.

## 4.74.0 — Without Stremio

- **The Stremio add-on is gone.** Stremio asks its users to pay for basics such as its own home page, and that is not a player this project should point a family at. The TV app does what the add-on did and more: your place is shared with the website, intros are skipped, profiles work, and nothing leaves the house. With this update every Stremio link stops working; the Stremio card on Profile › Security, the administrator's list of links on Security › App access › Video, its *Stremio* network rule and the guide are removed. Manage, Watch and Browse rules are unchanged.
- The video engine needs its own update for this release: **isputnik.video 0.29** drops the add-on's routes; an older engine keeps working, it only answers on addresses nothing asks for any more.

## 4.73.1 — Phone backup you can trust

- **A phone's photo is never dropped on the strength of an old record.** The server used to take its note of what a phone had sent as proof that it still held those bytes — so once a file had been edited or replaced in place on the server, another phone's untouched original, or the same phone's re-send, was acknowledged and thrown away. A match now only counts while the file on disk still has that size and content; otherwise the original is stored again. A photo you deleted at home on purpose still stays deleted.
- **Two uploads can no longer slip past the size limit together.** The limit was checked once before each upload started, so two that fit alone both got through. Each upload now holds its bytes against the limit while it is in flight, and the limit is checked again just before the file is filed.
- **Duplicate detection looks at every candidate.** It used to stop after 50 same-size photos (20 Live Photo clips), in no particular order, so a library with many photos of one size could store a copy it already had. It now starts from the indexed hashes and then checks every same-size file, remembering each digest so the work is done once.
- **The setup card tells you when it worked.** After you add a phone, the card says *Waiting for the phone*, then *Connected*, then *First photo received* — or why the phone was refused — without reloading the page, and the phone list refreshes on its own while it is open.
- **It is called phone backup everywhere now** — on Profile, on the Device Sync page and in the guides — because it deliberately goes one way only, from the phone into your library.

## 4.73.0 — Library control panel

- **Library's tabs each answer one question:** Libraries, Organization, Device Sync, Storage and App storage contents. Before, Categories, Tags and Video genres sat beside Libraries and Storage as if they were the same kind of thing, and setting up phone backup meant visiting Storage, Security and a library's settings.
- **Organization** shows Book categories, Tags and Video genres as cards that say what each applies to, with their numbers and the action you usually come for — **Re-match all books**, **Remove unused**. Their editors open from the cards, from search, or from a library's page, and their old addresses still work.
- **Device Sync** puts phone backup in one place: the networks phones may use, the address they use, every member's phones and, moved from Storage, who may have a personal library and how big it may grow. It was Security › Phone sync.
- **Each library has a Manage page.** A row now shows who can open the library, what it holds and its **Status** — up to date, scanning with a link to follow it, or what went wrong — with **Manage** and a **⋯** menu for Rescan and Delete, instead of six small icons. The Manage page lists only what that type of library can have set, the shared sets it is organized with, and everything the old details window showed.
- **Storage reads more simply.** *Digital Library containers* are now **Library locations** — "container" also meant the apps beside the server — each with its free space, and **Remove** rather than Delete, since the folder stays. System data and App storage lead with their folder, free space and **Change**; the details fold under **What's inside**, which opens by itself when a move runs or something needs attention.
- **Tags used only on stories or family-tree people no longer look unused.** The Tags page counted only books and photos, so such a tag showed 0 and was counted by **Remove unused** (which never actually removed it). The page now shows library items and everything else, and the delete dialog counts every use.

## 4.72.0 — Help handbook

- **Help is now a handbook.** The Help page opens with the newest guide worth setting up, then the **common questions** as short answer cards, then every guide on shelves grouped like the app: Photos, Books, Family, You & sign-in, On the TV and, for administrators, Running the server. The page sits in the middle of the window like Home.
- **A guide starts with how the thing works.** Guides open with a diagram drawn in your theme's colours, then cards such as **Who sees what** and **What happens when…**, before the numbered steps. All the guides are listed on the left and **On this page** on the right follows you down. Parts meant only for administrators are hidden from members and from their search; an administrator can narrow a guide to **Using it** or **Setting it up**.
- **Phone backup has three guides.** *Backing up your phone* for members, *Linking a phone to a library* for photos already on the server, and *Setting up phone backups* for administrators, with new screenshots and three new common questions: who can see your phone's photos, what deleting on the phone does, and backing up away from home.

## 4.71.1 — Phone sync table fits

- **The Phones table on Security › Phone sync fits its card again.** A phone refused from an unlisted network stretched the table past the edge, cutting off **See in Logs** and squeezing its state into a narrow column a word per line. The state now wraps as a short paragraph, **Add** for the range sits above **See in Logs**, and the table scrolls sideways inside its card only on a narrow window.

## 4.71.0 — Phone backup

- **Back up your phone's photos to the server.** Each member can now have a **personal library** of their own — only they can open it, admins see its size and never its contents. Turn it on under **Profile › My library**, add a phone there, and point the free **PhotoSync** app at the server: photos and videos arrive on their own whenever the phone is on the home Wi-Fi (or a VPN into the house), filed by date under the phone's name. Nothing is ever stored twice, a photo you delete at home is not sent again, and the phone never deletes anything on the server. The new guide *Backing up your phone* walks through Android and iPhone.
- **For the administrator, nothing happens until you set it up**: allow personal libraries (where, for whom, any size limit) under **Library › Storage**, and list the networks phones may back up from on the new **Security › Phone sync** tab — kept apart from Trusted networks, so a VPN range for phones relaxes nothing about signing in. The same tab lists every member's phones with their last contact and anything wrong (refused from an unlisted address — with a one-click **Add** for its range — no contact for a week, a library nearly full), and **Overview › Logs** keeps the history.
- **Photos already on the server aren't sent again.** If a phone's photos were backed up some other way into a shared photo library (Immich, say), tick that phone on the library's new **Edit › Phone backups** tab before switching PhotoSync on: photos already there are counted as backed up and only new ones go to the personal library.
- **Live Photos are one photo.** In every photo library, a still and its short `.mov` with the same name become one item with a *LIVE* mark; press **LIVE**, hold the photo on a phone or hover it with the mouse to play the motion. iPhone clips are converted so every browser plays them.
- **Photos and videos are no longer downloaded again when they haven't changed.** The browser now asks the server whether its copy is still current and reuses it, so galleries and videos you've opened before load faster and use less data.
- Needs no manual step: the database is upgraded on start (personal libraries, phones and Live Photo columns).

## 4.70.0 — Stories and Tags in the top bar

- **Stories and Tags have their own places in the top bar**: Home · Media · Family · Stories · Tags. Stories used to hide inside Family, and Tags in the menu under your name. **Family** is now the family tree alone, its tabs starting at Chart.

## 4.69.1 — Find a title by its IMDb link

- **Lookup finds a title by its IMDb or TMDB link.** A film or show whose name TMDB doesn't find (it calls it something else) can now be found by pasting its IMDb link (`imdb.com/title/tt…`) or just its `tt…` number, or its TMDB link, into the search on **Edit → Lookup**. The search box says so. Needs the video engine 0.27.0.
- **Episodes with no picture get one from their own video.** The video engine 0.27.0 takes a frame a few minutes into an episode (past its opening titles) when there is no picture beside its file and TMDB has none, as old series often don't. A picture saved beside the file, or TMDB's, still comes first.

## 4.69.0 — Cast and crew

- **Films and shows show who is in them.** A title's page has a **Cast** row of faces, each with the part played, and a line under the description with the director, writers and composer (a show's creators). They come from the `.nfo` file's `<actor>` and `<director>` first, as everything else does, and from TMDB's credits where it names none.
- **Every person has a page**: click a face or a name to see everything of theirs in the library that you can watch, with the part they played or what they did in each. Someone is one person across the library, so an actor in three films is on one page.
- **Search on Video finds people too**: their faces come above the titles. Titles already matched on TMDB get their cast on the video engine's next look at them, with no rescan needed. Needs the video engine 0.26.0.

## 4.68.2 — HDR films in normal colours

- **HDR films no longer play grey and washed out when converted.** The video engine 0.25.0 tone-maps HDR10 and HLG films to normal colours as it converts them, on the GPU where a test at start-up shows it can, else on the CPU. Picture subtitles (Blu-ray, DVD) are drawn on the GPU where it can, too, so such a film is converted there entirely.
- **Settings → Video → Converting video says which**: whether HDR is tone-mapped and subtitles drawn on the GPU or the CPU, and the list of who is watching marks each HDR film. Press **Check again** after updating the video container to find out what your GPU does.
- Needs the video engine 0.25.0 for the new lines; with an older one the card is as before.

## 4.68.1 — Converting video on the GPU, in Settings

- **Settings → Video → Converting video shows the GPU.** The video engine converts on an Intel CPU's graphics (Quick Sync) since its 0.20.0, but nothing here said whether it was found or used. The card now says what the engine found (the graphics, the driver and which kinds of video they decode), or why it converts on the CPU, with **Check again** after adding `/dev/dri` to the container.
- **Where to convert**: on the GPU where it can (automatic, the default), on the CPU only, or on the GPU only to test it. Automatic sets the GPU aside after three failures in an hour, and the card says so until **Check again**.
- **Who is watching** marks each conversion **GPU** or **CPU**. Needs the video engine 0.20.0 or later; with an older one the card is as before.

## 4.68.0 — Film sets by hand, and miniseries found on TMDB

- **Edit on a film now has a Set tab.** A film can be put into a set by hand (pick one that is there, or type a new name to make one) at the place you give it, or kept out of every set, even TMDB's collection. Before, sets came only from the `.nfo` files and TMDB, so a family's own series, or a film TMDB put in the wrong collection, could not be fixed. The choice stays through every rescan, and **As found** hands it back.
- **TMDB matching no longer takes the first result.** Each answer is weighed by its name (case, ё and apostrophes aside) and its year, so «Д'Артаньян и три мушкетёра» now finds the 1979 TV show rather than the 2007 French film of exactly the same Russian name, and a film whose folder year is a few years off still finds itself by name. A film in several files is looked up among TMDB's TV shows first, since it is most often a miniseries.
- **A miniseries' parts show its episodes.** When a film in parts is matched to a TV show on TMDB, by itself or by hand in Lookup, Part 1, 2 and 3 take the names, pictures, dates and descriptions of that show's episodes. A title matched by hand earlier picks them up on the next **Refresh** of its library.
- **The Video genres page explains itself.** What were *unsorted words* and *hidden words* are now **Found genres not in your list** and **Hidden genres**, a **How it works** panel shows with an example what happens to each genre a film arrives with, and the buttons say what they do (**Add to genre…**, **Make it a genre**, **Hide**).
- Needs the video engine 0.24.0.

## 4.67.0 — Video genres and editing a title

- **Video genres of your own, kept the way book categories are.** Films and shows came with whatever genres their `.nfo` files and TMDB gave them, so one genre turned up in two languages and several spellings (*Comedy*, *Комедия*), TMDB's TV genres came in pairs (*Sci-Fi & Fantasy*), and *TV Movie* sat in the filters. **Control panel → Library → Video genres** now keeps one list: each genre's **keywords** are the words that lead to it (one word can lead to two genres), **unsorted words** wait to be added to a genre, made one, or **hidden**, and genres can be renamed, merged and deleted. **Add TMDB's genres** starts the list in English or Russian with the other language's names as keywords. Changes show at once on every screen, the TV app's too, with no rescan; rows that asked for an old name keep finding the same films.
- **Edit on every film's and show's page (admins).** Its **Details** tab changes the title, original title, year, the name it sorts by and the description over what the `.nfo` file, the folder name or TMDB said; each field shows what was found, edits stay through every rescan, and **Use what was found** hands a field back. **Genres** picks the title's genres from the list.
- **Fix match is now the Edit dialog's Lookup tab, and it compares before it changes anything.** TMDB's words for the title you pick are shown beside the title's own, field by field; the ones you tick go into Details and Genres, and **Save** keeps them together with the match. Before, picking a result changed the match at once and nothing else.
- **Choose a film's poster, or upload your own.** The **Pictures** tab lists TMDB's posters (the library's language first) and takes an upload of your own, which wins over a `poster.jpg` beside the files and over TMDB's; the backdrop picker moved here too. Uploaded posters are kept with the video engine's pictures, which its backups leave out.
- Needs the video engine 0.23.0.

## 4.66.0 — Films that TMDB calls TV shows

- **Fix match now offers TMDB's TV shows for a film, and its films for a show.** TMDB files a Soviet miniseries or a concert as a TV show, so a film kept in a movies library could never be matched by hand; the search now lists the title's own kind first and the other after it, each such result marked (**A TV show on TMDB**), and the choice holds. Needs the video engine 0.22.0.
- **The video engine (0.21.0) finds such films on its own too**, and tries a name once more without its first word (*Concert Peter's Pop Show* → *Peter's Pop Show*), so most of the titles marked *not found* match on the next refresh.

## 4.65.3 — Whole heads in the video banner

- **The video banner no longer clips the tops of heads.** 4.65.2 moved its crop up, but not far enough for a face near the top of a backdrop; the banner now keeps the very top of the picture and stands a little taller, so more of it shows.

## 4.65.2 — Faces in the video banner

- **The big picture at the top of the video pages shows faces again.** The banner is much wider than a film backdrop, so it was cropped around the middle of the picture and usually showed only bodies; it now keeps the top of the picture, where the faces are.

## 4.65.1 — The face models leave this image

- **Face recognition now lives only in the isputnik.faces container.** This image no longer carries the face models and their runtime — about 450 MB that every update used to ship again. Install the Faces container beside iSputnik and pair it under **Control panel → Settings → Apps → Faces**; it is pulled once and changes about never.
- **Without a paired container there is no face recognition, and the app says so** rather than quietly failing: the Face recognition window on a photo library shows why, with a link to Settings → Apps; the switches of libraries not yet on, and **Rescan**, stay off until a container answers; turning a library on is refused with the reason; and the nightly scan skips with one line instead of a failed job per library. Everything already found — people, names, faces — is kept and keeps working.
- Nothing is scanned again once the container is paired: it runs the same recogniser, and photos that waited are taken by the next scan.

## 4.65.0 — Face recognition in its own container

- **Faces can be found by a container of their own: isputnik.faces.** Install it beside iSputnik, pair it under **Control panel → Settings → Apps → Faces**, and the next face scan sends each photo to it and keeps what comes back — the faces, how each one looks, and the small portraits. Nothing is scanned again: it runs the same recogniser, so the people you have already named stay exactly as they are.
- **Why a container.** The face models and their runtime are the heaviest part of iSputnik and the part that never changes, yet every update shipped them again. In the container they are pulled once; a later release of iSputnik will leave them out of its own image and get smaller. Until a Faces container is paired, nothing changes: iSputnik keeps finding faces itself, as it always has.
- **It keeps nothing.** The container has no database and no folder to mount: iSputnik stores every face, name and person, so there is nothing of it in a backup and no Backup card for it. The Dashboard shows it like the other apps; its events and log are under **Overview → Logs**.
- The **Face recognition** window on a photo library says which is at work — the container, with its version, or this server — and, when neither can, why, with a link to Settings → Apps. A scan started against a container that is down, or one running a different recogniser, is refused with the reason instead of failing photo by photo; one that loses the container halfway keeps what it has and continues next time.

## 4.64.0 — Your own video rows, My list, films in Collections

- **Everyone can make the video page their own.** **Customize** is no longer for admins only: under **Just me** anyone moves, hides and adds rows for themselves, and **Use the household's rows** goes back to everyone's. An admin switches to **Everyone** to change the household's rows, which everyone without rows of their own sees.
- **My list.** A film's or show's page has a **My list** button; what you put there is on the new **My list** tab next to Video, and can be a row on your video page.
- **Films and shows in Collections.** **Add to collection** on a film's or show's page, and a **Collection** row shows one of your collections on the video page in its own order. A collection an admin puts on everyone's page is seen by everyone, each person seeing only the films of libraries they may watch.
- **Save as row** adds the row to your own rows, or for an admin who has none, to everyone's.
- The TV app 0.6.0 shows these rows on its Home.

## 4.63.0 — Choose the video page's rows

- **An admin chooses the rows on everyone's video page.** **Customize** on the Video page lists the rows in order: move them, hide them, change them, remove them, or **Add row** — the newest movies or shows, a library, some genres, Continue watching or film sets. A row is named after what it shows ("Comedy · Movies") unless you give it a name. Until someone changes them, the page has the rows it had.
- **Save as row**: filter the grid the way you like and keep it as a row at the end of the page.
- A row is a question, not a list: new titles appear in it by themselves, and each person sees only what they may watch in it. The **All · Movies · Shows** switch still narrows every row, and **View all** opens the grid with the row's own filters.

## 4.62.1 — Games in the new look

- **The games wear the new top bar.** Opening Games no longer drops you into a different-looking app: the same bar as everywhere else — Home, **Games** (opening the list of libraries), Family, the control panel and your menu — sits over a row of tabs, the overview first and then every game. Needs **isputnik.games 0.23.0**.
- **Orbit and Thanksgiving reach the games.** Until now the games showed Plain Dark to anyone on those two themes; they now wear the same colours as the rest of iSputnik.

## 4.62.0 — Video on one page

- **Films and shows are on one Video page.** The separate Movies and Shows pages are gone: an **All · Movies · Shows** switch at the top narrows everything on the page instead — the banner, Continue watching and the rows of what is new. Movies and Shows were the same list with one filter fixed, and as two pages they could never show the two together.
- **Rows or Grid.** Rows is the page as it was: what you were watching and what is newest. Grid lists every title that matches, films and shows together, sorted by title, year or when it was added. **View all** on a row opens the grid for it, and film sets are a third view.
- **Filter by library and genre**, several of each. Choosing a filter or searching shows the grid on its own; Rows clears them. The address keeps the switch, view and filters, so a link opens on the same view, and old links to Movies and Shows still land on them.
- **Recently added means when it arrived**, for films and shows alike, rather than the order the video app happened to store them; titles from before take their files' date.
- Needs the video engine 0.19.0.

## 4.61.1 — Chosen backdrops show

- **A backdrop chosen in Fix match now appears.** The video app kept showing the old picture: it never fetched the new one, and the new one would have had the old one's address, which browsers keep for a day. Any picture TMDB changed was stuck the same way.
- **Finding intros, recaps and credits looks at what you are watching first**, across every library, instead of one library after another by name — a big kids' library could keep the show on now waiting for hours. **Find again** goes ahead of the rest, and Settings → Video says what it is looking at now.
- Needs the video engine 0.18.1.

## 4.61.0 — A better-looking video overview

- **Continue watching shows frames of what you were watching**, wide cards with the episode's own still or the film's backdrop instead of tall posters, and says where you are: "S01E01 · 1:07:06 left". The overview's other rows are resized: movie posters a little smaller so more fit, shows as nearly square cards. A title with no picture yet says its name inside its card instead of two letters.
- **The banner shows the whole title**, on two lines if it needs them, with a wider progress bar under where you are.
- **Better backdrops.** The picture behind a title is now TMDB's best-voted one with no words on it rather than TMDB's default, which for some shows was a poor picture; every title is checked once for this. When it is still wrong, an admin picks another of TMDB's in **Fix match → Backdrop**.
- **Finding intros, recaps and credits is a switch on Control panel → Settings → Video** instead of a container variable; the DETECT_MARKERS variable is gone. Recaps reach back to the season before for every episode now, which finds those made of the previous season's clips.
- Needs the video engine 0.18.0.

## 4.60.0 — Skip the recap

- **Skip recap.** While a show's "Previously on" plays, the player offers **Skip recap**, as it offers Skip intro after it; **S** skips either. The video app finds recaps by picture — their clips are the earlier episodes' own frames — comparing the start of each episode with the episodes before it. That reads each episode's picture once, so a season takes about 15 minutes the first time. Chapters named Recap or Previously on count too, and an admin can mark one in the marking panel's new **Recap** row, always for that episode alone. Needs the video engine 0.17.0.

## 4.59.0 — Intros and credits found by themselves

- **Shows no longer need marking a season at a time.** The video app now finds a show's intro by the stretch of sound its season's episodes share, wherever each episode puts it after its cold open, and the credits where the picture turns to text on black (films too). It looks in the background after each scan, about four minutes a season the first time. An episode whose opening differs from the rest is left alone rather than marked wrong, and your own marks still win. The marking panel says **Found automatically** for these, and **Find again** looks at the season afresh. Needs the video engine 0.16.0.

## 4.58.0 — Mark where the intro and credits are

- **Admins can mark a show's intro and credits in the player.** Most downloaded shows carry no chapters or `.edl` saying where they are, so Skip intro and the next-episode card never came for them. **Mark intro** above the picture opens a panel under it: play or scrub to the spot and press **Here** for where the intro starts and ends and where the credits start, then save. A mark covers the whole season by default, with **This episode only** for one whose intro moves; it wins over the file's own, and **Clear mark** puts that back. The TV app follows the marks too. Needs the video engine 0.15.0.

## 4.57.2 — Bigger covers on Home

- **Home's covers are bigger.** In progress and Recently added grow with the screen — about the size of a cover on the Ebooks page on a wide one — with a little more room between them.

## 4.57.1 — Movies and shows as posters

- **Every movie and show is a full poster**, the standard tall shape filling its column, on the Overview, Movies, Shows and a film set's page, so a row of them is even. A title with no poster yet gets a poster-shaped card with its initials instead of a square.

## 4.57.0 — Your own pages, laid out like the rest

- **Profile, Likes, Bookmarks, Quotes, Collections and For you sit in the middle of the screen**, at the same width as Home and the libraries, each with a plain title and its button or count on the right.
- **Profile is in the row of tabs** with your other pages, first and set apart, so it is lit when you are on it.
- **Profile's cards sit two abreast** on a wide screen, under a lighter row of its own tabs: Account, Security, Shared links and Appearance.
- Fixed: a failed sign-in in Control panel › Sign-ins now shows the address that was tried, instead of Unknown.

## 4.56.1 — The cover menu sits on the cover

- **A book's actions now appear on its cover.** Point at a cover on Audiobooks or Ebooks and it lifts and darkens at the foot, with **Play** or **Read** in the middle and Like, Finished, Download, Add to collection and the ⋯ menu along the bottom. The dark panel that used to open under the cover, wider than a narrow book, is gone.

## 4.56.0 — Covers like books on a shelf

- **Covers are just the picture.** No box, frame or blurred fill around them any more: every cover in a row is the same height and keeps its own shape, so a shelf of books, audiobooks or films reads like the real thing, with the titles lined up underneath.
- **Pages take four fifths of a wide screen**, for the libraries, Video and Home alike, with the room either side kept clear.
- **Home's rows are evenly spaced**: each tile is as wide as its cover.

## 4.55.0 — A tidier bookshelf

- **Library pages sit in the middle of the screen**, like Home and Video, and on a wide window the title, search and every tool share one line.
- **Choose how big the covers are.** View now offers **Compact**, **Comfortable** and **Large** on Audiobooks and Ebooks, and your browser remembers the choice.
- **Every cover is the same square**, for audiobooks, ebooks and video alike, so the libraries line up. A cover of another shape is shown whole over a soft blur of itself.
- **A–Z is a button now.** It opens the alphabet as a small grid, with empty letters greyed out, and shows the letter you picked. **Show the letter strip** at its foot brings the full row back; phones keep the strip as before.
- **The Media menu is a short list of links** with each library's count. The big picture cards stay on Home.

## 4.54.0 — Video like the TV app, and one look for every card

- **Video is laid out like the TV app.** A new **Overview** page leads with a big banner of what you were watching, or else the newest title, with Continue and Episodes or More, over rows of what you left halfway and what's newest in movies and shows. **Shows** and **Movies** open on the same banner, then the sets, then every poster. A title's page has its picture behind the words, and a show has a tab per season over its episodes as picture cards. The video pages sit in the middle of a wide screen, like Home.
- **Books and video share one card.** Covers no longer sit in a frame with black bars: audiobooks are square, ebooks and films are tall, and a cover of another shape is shown whole, with a soft blur of the same picture filling the space around it. This is the same on the Audiobooks and Ebooks pages, Home, Recently added, Continue and the video pages.
- Fixed: on the Minimalist theme the progress badge on a cover was dark text on a dark pill, so the percentage couldn't be read.

## 4.53.0 — A Thanksgiving theme, and a tidier Home

- **A new theme, Thanksgiving:** warm autumn browns, an amber accent and serif headings, with a lake at sunset behind Home. Pick it in **Profile → Appearance**.
- **Your libraries got proper pictures.** The cards in **Media** and on Home now use sharp, full-size pictures, with each library's name on the picture itself.
- **Home reads more evenly.** **New photos** moved up under **Your library**, and every tile on the page is now the same size. A tall book cover or poster is shown whole instead of being cropped, so its title stays readable.
- **Recently added now includes video.** New films and shows appear in that row beside new books, so there is no separate **New on video** row any more. Its **View all** page still lists books only.

## 4.52.0 — A new layout: the top bar

- **A top bar replaces the sidebar on computers.** Opening a section used to swap the main menu for that section's own, so getting from Audiobooks to Photos meant going back through Home. The menu now stays at the top of every page: **Home**, **Media** and **Family**, with the Control panel and your name on the right. Each section's pages are a row of tabs underneath, and the content gets the width the sidebar took. Phones keep their tab bar, and the control panel and story editor keep their sidebars.
- **Media holds your libraries.** It opens onto big picture cards for Audiobooks, Ebooks, Photos, Video and Games, each with how much is in it for you, and it names the library you are in. On a large screen the same cards are on Home. **Family** gathers the Family Tree and Stories. **Tags**, **Info** and **Help** moved to the menu with your name on it.
- **A new Home on computers.** It leads with whatever you last played, read or watched and with **On this day**. Below come anything waiting on you, what is still in progress, what is new in books and video, new photos and the quote, then the family's feed, across the full width of the page. Video now counts as something to continue, beside books.
- **A new theme, Orbit:** deep navy with a teal accent, with Earth from orbit behind Home. Pick it in **Profile → Appearance**. Your current theme stays as it is, and every theme works with the new layout.
- **The classic layout is still there for now.** **Profile → Appearance → Layout** brings the sidebar back on that browser. It will be retired in a later release.
- The official iSputnik icon now appears everywhere the app shows a logo, in place of the old Earth mark and sidebar star.

## 4.51.1 — A film you left no longer blocks the next one

- **Leaving a film now really lets go of it.** After you left a film the app had to convert as it played, it could still say you were watching it and refuse the next one, sometimes for over a minute. Closing the tab now stops the conversion straight away, and a film that has asked for nothing for 20 seconds no longer stands in your way. Two films really playing at once on one account are still refused.
- **Video 0.14.1** does most of this. Update the video container along with home.

## 4.51.0 — Folders of films, and films in parts

- **A folder of films now shows all of them.** A movie folder used to count as one film, its biggest file, so a folder holding a whole series showed one film and hid the rest. Now each film appears, grouped as a set named after the folder and in the order their file names number them. Trailers and extras stay out, and a `movie.nfo` in a folder still means that folder is one film.
- **A film in several files is one film.** Files whose names differ only by a part number, such as `part1` and `part2`, `CD2` or `часть 2`, are read as one film. Its page lists the parts, **Play** goes to the part you have reached, the next part follows at the end of the last, and the film counts as watched after its final part.
- **Video 0.14.0** does this. Update the video container, then rescan your movie libraries to pick up what was missed; films already found keep their place.

## 4.50.0 — The TV app

- **iSputnik TV.** There is now an app for Android TV and Fire TV: your films and shows on the television with its own remote, a home screen that is only iSputnik, and your place shared with the website. You sign it in with your phone through **Link a device**, and nothing but the server's address is typed on the TV. Several people can be linked on one TV, each with their own place. A new guide, **The TV app**, on the Help page covers installing it; newer Fire TV sticks running Vega OS can't run it.
- Linked devices in **Profile → Security** now name the app as **iSputnik TV app**, instead of an unrecognised device.
- **Video 0.13.0** tells the app where the original file is, so a TV that can play it directly doesn't need the converted copy. It also fixes sound starting ahead of the picture when a film with copied audio is opened partway through. Update the video container to get both.

## 4.49.0 — Skip intro and credits

- **Skip intro.** While a show's intro plays, the player offers **Skip intro** (or press **S**). It only knows where the intro is when the file says: a chapter named *Intro*, *Opening*, *Заставка* and the like, or an `.edl` file beside the video. Files with neither play as before; marking them by hand comes later.
- **The next episode comes up when the credits start.** The card with its countdown used to wait until the file had ended, credits and all. Where the file says where the credits are, it now appears as they start, for the next episode or the next film of a set; **Cancel** lets them play on, and pausing stops the countdown. A title counts as watched from where its credits start.
- **Full screen is the player's own.** The browser's full screen shows only the picture, which hid Skip intro and the next-episode card. Use the button at the top right of the picture, **F**, or a double click. Firefox still shows its own full-screen control, which hides them; iPhones have only the phone's own. Needs video engine 0.12.0.

## 4.48.0 — Back up each container on its own

- **Each container has its own backups.** **Maintenance → Backup** now has a card for Games and for Video: back up now, download, upload, restore, and choose how many to keep and whether Full and Minimal backups include it. Its files sit beside Home's, and the copies inside Full and Minimal backups are listed and restore the same way, so a bad day in one container no longer means going back on everything. Needs Games 0.22.0 and video engine 0.11.0; an older container says to update it first.
- **A restore takes effect at once and can be taken back.** Nothing restarts. A restore that fails changes nothing, and the database it replaced is kept so one click undoes the last restore.
- **Overview shows every container's last backup.** **Last backup** has a row for Home and each container, linking to its card. A container with no backup, or none in the last week, joins the list of things needing attention, unless you left it out of Full and Minimal on purpose.
- **One bar per drive.** Folders on the same drive used to get a bar each, with the same numbers, and read as several drives. Now a drive has one bar, with each folder listed under it, who mapped it and what it holds. A drive running low is reported once.
- **Browse for a folder.** On **Library → Storage**, the backup folder, the thumbnail folder and System data now have a **Browse** button that walks the server's drives, so a folder on another disk no longer has to be typed. In Docker, a drive appears once it is mapped into the container.
- **The Videos tab is easier to read.** **Maintenance → Videos** is paged, with a summary and a filter. A video that could not be optimised says why, sorts last and is skipped by **Optimise all**; **Try again** asks for that one video.
- **Tidier container cards on Overview.** Each address has its own unbroken line, with the other settings in one row beneath.

## 4.47.0 — Film sets

- **Films that belong together are a set.** A trilogy, a series of films, a family's own summers: films are grouped into a set from the `<set>` their `.nfo` files name, else from the collection TMDB knows them by — nobody builds one by hand. On **Movies**, **View → Sets** lists each set you can see two or more films of; a set's page shows its films in order, by release date, and one **Play** starts the first you haven't watched yet.
- **A film says which set it is part of.** Its page names the set, with the other films beside it, and when a film of a set ends the player offers the next one, as it does for episodes.
- **Each person sees only their part of a set.** Films in libraries someone may not watch never show in their sets, and films you don't have are never listed. Needs video engine 0.10.0; films matched on TMDB before it are asked about their set on the next scan.

## 4.46.1 — Stremio links on the address you made them on

- **A Stremio link now uses the address it was made on.** Every poster, film and subtitle a link sends Stremio to used to be built on the server's main address, so on a server reached by two names — one at home, one through Cloudflare — a link made at home still sent Stremio out through Cloudflare, where the home-network rule refused it: the rows appeared, but no posters and nothing played. Open iSputnik on the address the TV should use and create the link there; the dialog names the address, and Profile and **Security → App access** list each link with it. Links made before this keep the main address — create a new one if yours shows no posters.
- **The Stremio guide covers two addresses.** Why a name behind Cloudflare is refused at home, and why streaming video through Cloudflare's free proxy is best avoided.

## 4.46.0 — Watch in Stremio

- **Your video libraries in Stremio.** Stremio, the free player for TVs, phones and computers, can show iSputnik as an add-on: **Profile → Security → Stremio** makes a link of your own for each device, with an **Install in Stremio** button and a QR code. Stremio then shows exactly the shows and films you can open here — a row per library, your **Continue watching**, seasons and episodes, posters and the subtitle files beside a film — and nothing of anyone else's. Install it from your phone and it appears on the TV signed in to the same Stremio account; nothing to type with a remote. The guide is **Watching in Stremio**.
- **Films a TV can't decode are converted for it.** A TV's Stremio player closes outright on some formats instead of saying so, so a film in one of them is offered as **Converted · H.264 for TVs** first, beside the original file. It counts towards the converting limits on **Settings → Video**, like the browser player.
- **Stremio works at home, and links can be taken back.** A new **Stremio** rule on **Security → App access** says where the links work from — the home network to start with — and the same page lists every member's links, so a lost or given-away device can be revoked. A member revokes their own in Profile. Each link is shown once, is kept only as a fingerprint, and never appears in a log.
- **Every install is its own add-on.** The add-on is named after this server's address and numbered after it, so someone who belongs to two family servers can install both and Stremio never mixes them up.
- **Fixed: players behind the gateway were sometimes refused for no reason.** The gateway passed the video engine's own connection settings on to the player, so a player that had asked to close its connection was told to keep it, and its next request was turned away — in Stremio, every few seeks. The gateway now answers for its own connections, for every app behind it.

## 4.45.2 — Camera videos optimised

- **GoPro and Sony videos can be optimised for streaming.** Optimising rewrites a video with its index in front so it starts at once, copying every track as it is — and camera clips failed every time with "The video could not be rewritten", because they carry tracks of the camera's own (a timecode, GoPro's telemetry, Sony's camera data) that an MP4 cannot hold as they are read. Now the timecode is written afresh from the clip's own details, and the camera's other tracks are kept under their own names. A track that still cannot be kept leaves the video exactly as it was, and the task says which track — nothing is ever thrown away to make a file fit.
- **A failed optimisation says why.** The task shows the reason the converter gave, not only that the video could not be rewritten; and before an optimised copy replaces the original, every track is now counted by kind and name, not just the first picture and sound.

## 4.45.1 — A bar for every folder, Video's disks too

- **The Dashboard draws a bar for every folder mapped into the container.** On Unraid, `/config` and the media folder both mapped from `/mnt/user` are one user-share filesystem, so 4.45.0 drew a single bar named `/config` and your libraries only appeared in its small print. Each folder now has its own bar with the libraries that are on it, and folders that share one filesystem say so — their numbers are for all of them together. A filesystem running low is reported once, however many folders come from it.
- **Video's disks are on the Dashboard (needs isputnik.video 0.8.0).** The video engine says which disks its libraries, catalog, posters and conversion folder sit on — folders iSputnik itself can't see, as they are mounted on the engine — and they appear as bars marked Video, beside iSputnik's own.

## 4.45.0 — One control panel for Home and its apps

- **The Dashboard shows Home and the apps beside it on one page.** Home sits at the top with its addresses, the gateway under it, and a branch to Games and Video: the line is solid green while an app answers, dashed red when it doesn't, dashed amber when it refuses Home's secret, and each branch says the route, the port and how long the app took to answer. Each app's card has its address, where that address was set, its secret and its version, with buttons to its events, log, access and setup. Before, the Dashboard described Home alone and the apps were four clicks away.
- **What needs a look is listed at the top of the Dashboard.** An app not answering or refusing the secret, a disk running low, no backup for a week, tasks that failed today, errors an app recorded today, a run of failed sign-ins — each a line that opens the page to deal with it. With nothing wrong it is one green line.
- **Every disk Home's files sit on gets its own bar.** The Dashboard used to measure only the disk the database is on — on Unraid that is the app data pool, not where the photos and books are. Now each disk shows its free space and what is on it: which libraries, the thumbnails, the backups, the recycle bin. The help line says what Home can and cannot see from inside its container.
- **The Apps group is gone from the control panel; its pages moved to where you would look for them.** An app's events and server log are on **Overview → Logs** with a new **Source** picker beside Home's own log; who may use an app is **Security → App access**; pairing is **Settings → Apps**; the video engine's conversion and poster settings are **Settings → Video**; the games' guest links are on **Members → Invites**. The old addresses still work and open the new page already filtered, so bookmarks and links keep landing in the right place.
- **Activity counts films watched and matches played.** Two more series sit beside Played, Read and Viewed: **Watched**, a film or an episode started (once per person and title every few hours, however often the player reloads), and **Matches**, a game started.
- **Library statistics include Video.** A Video card with the titles, episodes and size of every video library, and the video libraries in the table with the rest; while the video app is not answering the card says so instead of showing zeros.

## 4.44.0 — Editing a video library

- **A video library can be edited from its row on Library → Libraries.** Rename it, change its owner and who can see it, point it at another folder on the video app, or change the language its descriptions are fetched from TMDB in (which fetches them all again in that language). Before, a video library had no Edit button: its name, access and folder were fixed once it was made. What it holds, shows or films, still stays as it was made.
- **Searching Shows and Movies finds a title by TMDB's name too (needs isputnik.video 0.7.0).** A show filed under its Russian name turns up when you type its English one, and the other way round.
- **One converted film at a time each.** Starting a second film that needs converting while the first is still converting for you — on another screen, or in a tab left open — now says which film is in the way and offers Try again, instead of quietly using up a second of the household's places. A tab left open lets go within a minute.

## 4.43.0 — Subtitles and posters

- **The player has a Subtitles menu (needs isputnik.video 0.6.0).** It offers the subtitles inside a film and the subtitle files saved beside it (`Film.ru.srt`, `Film.en.forced.srt`), named by language. Text subtitles show over the film at once; Blu-ray and DVD subtitles, which no browser can show, are drawn onto the picture by the video engine. The language chosen last is picked again for the next episode. Before, subtitles were dropped.
- **Shows and movies wear posters.** Cards, a title's page (with a backdrop behind its heading) and episode rows show pictures saved beside the files — `poster.jpg`, `fanart.jpg`, an episode's `-thumb.jpg` — and, once an admin gives the engine a TMDB key on Apps → Installed → Posters and descriptions, TMDB's. TMDB also fills in descriptions and episode names where the .nfo files have none, so a show known only by its folder name gets real episode titles. Before, every card was the title's first two letters.
- **Fix match on a title's page (admins).** When the engine matched a film or show to the wrong TMDB title, or to none, search TMDB by name and year and pick the right one; rescans keep the choice until it is handed back to the automatic match.

## 4.42.0 — Converting video in memory

- **Apps → Installed has a Converting video card (needs isputnik.video 0.5.0).** It sets how many people may watch a converted film at once, how much memory each of them gets, and what happens once it is full: carry on on the disk, or keep less ahead. Before, every conversion wrote to the disk, inside the container unless its Transcode path was mapped in Docker, and the only way to use RAM was a template setting few people find.
- **The card shows who is watching what right now,** and how much of it sits in memory and on the disk, so the numbers can be fitted to the server.
- **One viewer past the limit is told so instead of everyone stuttering.** The player says how many are already watching converted video and offers Try again; films that play as they are never count.

## 4.41.0 — Choosing the sound track

- **A film or episode with more than one sound track has a Sound menu in the player (needs isputnik.video 0.4.0).** Each track reads by its language, its title and its channels — "Russian · Дубляж · Stereo" — and choosing one carries on from the same moment. Before, only the track the file marked as default played, so a dub or a second language couldn't be reached.
- **The next episode starts in the language chosen last.** The player remembers it in this browser and picks that track whenever an episode or film has it.

## 4.40.0 — Every film plays

- **Films a browser can't play as they are now play (needs isputnik.video 0.3.0).** The video engine converts them while you watch: usually only the sound, so an MKV with AC3 or DTS sound — which played without sound before — now has it, and the picture too when a browser can't show it (HEVC, 10-bit), which takes real CPU on the server. MP4 and WebM files a browser plays as they are still go as they are.
- **Seeking, resuming and the next episode work the same on converted films.** The player knows the whole length from the start and jumps anywhere; the first play of a file waits a moment while the engine reads where it can cut it ("Getting it ready…"), and later plays start at once. Converting stops when you leave the player.
- **Video's container can convert on RAM or a fast disk.** The isputnik-video template has an optional Transcode path for the few hundred MB a viewer needs while watching; the Apps guide says where to point it.

## 4.39.0 — Watching video

- **Shows and movies play in the browser (video alpha, needs isputnik.video 0.2.0).** A show's page has Play for the next episode and a play link on every episode; a movie has Play. The player seeks anywhere in the file, and when an episode ends the next one starts after a ten-second countdown you can cancel. Before, the pages listed what was there but nothing could be watched.
- **Everyone picks up where they stopped.** Each person's place is kept as they watch and when they leave, so Play becomes **Resume from 12:34**, a finished episode gets a tick, and one left halfway shows how far along it is. Nobody sees anyone else's.
- **Continue watching** on Shows, Movies and For you lists films left halfway and the next episode of a show you are watching, newest first. On For you it is a row of its own, not counted among the things waiting on you.
- **A file a browser can't play says so.** MP4 and WebM play everywhere and most MKV files in Chrome and Edge; for the rest (AVI, WMV and the like) the player explains that converting them comes in a later version, rather than showing a player that never starts.

## 4.38.1 — An app's address on Setup

- **Where an app's container is now goes on Apps → Setup, next to its secret.** Type the address, press **Save address**, and it works at once — no edit to this container's template and no restart. Before, every app needed its own variable on this container (`GAMES_URL`, `VIDEO_URL`), so each new container meant editing the template again; the Unraid template no longer has those fields. A variable already set still works and wins over Setup, which says so.
- **Setup's status line says Container for every app.** It read "Games server" even with Video chosen.

## 4.38.0 — Apps beside home, and video libraries

- **A new Apps group in the Control panel looks after the containers that run beside iSputnik** — the games today, video now. **Installed** shows each one, whether it answers and its version; **Setup** pairs a container with iSputnik; **Access** chooses who may use it and from where; **Events** and **Logs** show what it has been doing. Games used to be one page under Settings, and every new container would have needed its own.
- **Pairing replaces copying a secret into two places by hand.** On Apps → Setup, **Generate secret** makes the shared secret, shown once to paste into the container, and **Test connection** says whether the two can talk. iSputnik keeps it encrypted, so a copy of its database doesn't carry it. A secret already set in the container's environment still works and always wins.
- **Who may use each app, and from where.** Everyone signed in may use an app until you change it; then people and groups are Members, Managers (who also see its admin pages) or Denied, and each thing an app does (play, watch, manage) can be allowed anywhere, from trusted networks only, or from the home network only.
- **Video libraries (alpha), kept by the new isputnik.video container.** Add library → Video picks a folder on that container, as Shows or Movies; it then appears on the Libraries page and under a Video menu entry, with Shows and Movies pages and a page for each show's seasons and episodes. Files are read in the layout Jellyfin and Kodi use, .nfo files first. Playback, posters and online metadata come next.
- **Backups carry the apps' own databases.** Full and minimal backups now include a copy of each running container's database (the games' matches, the video catalog) — never the video files themselves.
- **Adding the games and video apps** is a new guide in Help, and the Unraid template has **Video URL** and **Video Gateway Secret** fields.

## 4.37.7 — The installed app turns with the phone

- **The installed app turns sideways with the phone.** Installed on a phone's home screen, iSputnik stayed upright whatever way the phone was held — a setting from when it was an audiobook player. Photos, videos and the games (Sputnik Catch plays on the wide screen) now turn with it. An app installed before this may need a day to notice, or a reinstall from the home screen.

## 4.37.6 — Faces when you ask for them

- **Face boxes in the photo viewer show only when you turn them on.** Opening a photo, or its Info panel, used to draw a box around every face once "Show faces" had been on before, and hovering a person in the panel lit their face up too. Now the photo opens as a photo; the Faces button (or Show faces under People) draws the boxes, with or without the panel, and a hovered person is picked out only while they are showing.
- **The games guest links table fits its card.** It borrowed the column widths of the events table under it, so the Opened date ran under the visitor's address and the Revoke button sat half off the edge behind a scrollbar.

## 4.37.5 — Dominoes, by name

- **Dominoes invitations and "your move" cards say Dominoes.** The games app now has dominoes, played as «Козёл» for two (in games 0.14.0), and the cards on For you name it instead of showing the game's internal id.

## 4.37.4 — Chess, by name

- **Chess invitations and "your move" cards say Chess.** The games app now has chess (in games 0.9.0), and the cards on For you name it instead of showing the game's internal id.

## 4.37.3 — The control panel on a phone

- **Control panel tables use the whole width of a phone.** The panel kept two margins on each side at phone width, so a table had about four fifths of the screen and most of them scrolled sideways. It keeps one now, and tables run edge to edge.
- **Wide tables turn into a list on a phone.** Where a table still had more columns than a phone has room for — Activity, Statistics, Logs, Storage, Categories, Users, Security, Sign-ins, Tasks, Scheduled jobs and Backup — each row now reads as a small card: its name with its buttons beside it, and the rest underneath on a line of its own, a bare number said with its heading ("Failed 0"). Columns that sort stay as a row of headings above the list. Nothing scrolls sideways any more.

## 4.37.2 — The games in this app's log

- **Settings → Games now says when the two containers' secrets differ.** The page used to ask the games server only whether it was up, which it answers with any secret, so it showed the games as on while every member saw "Not signed in". It now makes one signed call as well and, when the games server refuses it, says so in red with what to fix: the same value in `GAMES_GATEWAY_SECRET` here and `GATEWAY_SECRET` on the games container, then a restart of both.
- **The games show up in Control panel → Logs.** Opening the games (once per person per half hour, with the game), starting, accepting, declining, withdrawing and resigning a match are now recorded here under `games.*`. So are two kinds of trouble, at most once every ten minutes while they last: `games.refused` when the games server turns down a request this app signed, and `games.unreachable` when it does not answer. Both also go to the container log as warnings. Moves stay in the games container's own events.

## 4.37.1 — The Unraid icon stays put

- **The Docker image now carries its own Unraid icon.** Unraid draws a container's icon from its saved copy of the template, and when that copy lost the Icon URL the tile went blank after an update. The image now names the icon itself (the `net.unraid.docker.icon` label), so Unraid falls back to it. isputnik.games 0.8.1 does the same for the games container.

## 4.37.0 — Guest links for the games

- **Invite someone without an account to one game.** In the games' invite dialog a member can now pick **Someone outside the family**, name the guest and get a link to send them. The link opens that one match of Dots or Star Battle and nothing else: the guest sees a one-match lobby with no way into the rest of the app, and every other address tells them it is not theirs. A link lasts 14 days; from the match page the inviter sees whether it was opened and until when, can issue a new link (the old one stops working) or revoke it, and an admin sees every guest link under Control panel → Settings → Games and can revoke one there. A dead link gets a plain page saying so, in the family's language. Needs isputnik.games 0.7.0.
- **Guest links show in the Activity dashboard.** Creating, opening, renewing and revoking a link each leave an event, and an unknown link token counts toward the same abuse limit as any other bad request.

## 4.36.1 — Star Battle, by name

- **The games' second game is named on the For you cards.** The games app's Sea Battle became **Star Battle** (Звёздный бой) in isputnik.games 0.5.0 — the same hidden-fleet game, set in orbit — and the invitation and *Your move against …* cards here now call it that in both languages, instead of showing the game's internal id. A games server still on 0.4.0 keeps its old name on the cards.

## 4.36.0 — The games container's log and events, from the Control panel

- **Control panel → Settings → Games now shows what the games container recorded.** Under the status it already had: a **Recent events** table — callers refused at the games' gateway check, invitations sent, accepted, declined and withdrawn, finished and resigned matches, moves the rules threw out, errors — with a level filter and a line saying how many callers were refused in the last 24 hours; and a **Server log** panel with the newest lines of the games container's own log, as *docker logs* would show them, with Refresh and Copy. Both are read from the games server through the gateway on the admin's behalf; nothing is stored in this app. Needs isputnik.games 0.3.0.
- **The games log now names the person and their machine.** The gateway forwards the browser's address and this server's request id with every request, so a line in the games log says who, from where, and which request here it belongs to — it used to name only this container.

## 4.35.0 — Choose which sections the household uses

- **The menu's sections are the admin's to switch on and off.** Control panel → Settings → Appearance has a **Sections** card: Audiobooks, Ebooks, Gallery, Family Tree, Stories and Games, each with a switch, all on to begin with. A section switched off leaves the menu and the phone's Media sheet for everyone, its cards leave the home feed, Continue and Recent skip its books, its filter leaves the Tags page, and a bookmark to it opens the home page instead. Nothing is deleted and the Control panel still shows every library, so a section comes back with one click. One section always stays on. A family that keeps only photos, say, now has a menu of Home, Gallery and Tags.
- **Games is one of those six**, on top of the games container being set up: with the switch off the Games entry goes and the games address answers nothing.

## 4.34.0 — The games, inside the home app

- **What waits for you in the games shows on the Games entry.** Invitations to answer and matches where it is your move are counted on the Games entry in the menu and on the phone's Media sheet, asked of the games server each time the app opens or comes back into view. **For you** lists them as cards beside what the family sent you: an invitation with **Accept** and **Decline**, and *Your move against …* with **Play**, which opens the board.
- **Control panel → Settings → Games** shows how the link to the games stands: whether the gateway is on (and why not, when it is off), the games address, whether a secret is set, whether the games server answers and its version. The two settings stay environment variables on the container; the page names them. Needs isputnik.games 0.2.0 for the count and the cards.
- **Opening the games while signed out leads to the sign-in screen,** and signing in returns to the page that was opened — a bookmark or the installed app's icon used to show a line of JSON instead.

## 4.33.2 — Online games between members

- **Members can be invited to an online game.** The games app (isputnik.games 0.1.0, a container of its own reached at `/games`) plays Dots two on one screen, against the computer, and now online between two members of this install from any device; this release answers its invite dialog with the list of members. The games stay off until `GAMES_URL` and `GAMES_GATEWAY_SECRET` are set — see docs/configuration.md → Games.
- **Opening the games from the installed app works.** The app's offline shell answered a tap on Games with the home page instead of the games; it now leaves `/games` to the server.

## 4.33.1 — Recently added, in the gallery's side menu

- **Recently added is a row in the gallery's side menu.** Under Gallery, it opens the same timeline ordered by when photos arrived, newest upload first and grouped by the day they came in, so a fresh batch is one click away rather than a choice in the Sort menu. The two rows and the Sort menu stay in step: whichever order is on screen is the row that is lit, and a reload or a copied link keeps it.
- Under the hood: a gateway for a separate games app at `/games`, which uses this server for sign-in. It is off until `GAMES_URL` and `GAMES_GATEWAY_SECRET` are set (see docs/configuration.md); with them unset nothing changes.

## 4.33.0 — Name everyone in a batch at once, and covers from the story's own photos

- **Add a person to a whole selection of photos.** In the Gallery, Select some photos (a day's header checkbox takes the whole day) and the toolbar has **People** beside Tags: pick someone the library knows, or type a new name, and it goes on everything selected in one go, with the people already on each photo left in place. Sorting the Gallery by **Date uploaded** puts a fresh batch at the top, so naming who is in it is a few clicks instead of opening each photo.
- **A story's chapter cards no longer show a blank box.** A chapter with no photo yet shows its number in the thumbnail spot, the way the rail beside the story does. Before, the empty box read as a picture that failed to load.
- **Choose a story or chapter cover from the story's own photos.** The cover menu on the story's front page and on every chapter gains **Choose from this story's photos**: a grid of every photo the story shows, once each, the current chapter's first and the current cover marked. The photo wanted for a cover is almost always one already on the page; until now the only way to it was the whole library.
- **The player opens at half volume** instead of full, so a book does not start at a startle, and the slider has somewhere to go in both directions.

## 4.32.1 — Finish a chapter from the player too

- **The player's chapter list marks chapters finished as well.** The ring beside each chapter is a button there now, as on the book page, and it shows in the player's Chapters sheet, where it was hidden before: one tap finishes the chapter and moves playback to where the next one starts, finishing the last one finishes the book, and a tap on a finished ring takes it back and returns playback to that chapter's start. The list stays open, so several chapters can be marked in a row. The rest of the row still jumps to the chapter.
- **A chapter jump made while paused is remembered.** Before, jumping to a chapter in another file without pressing play left the saved position in the file just left, so reopening the book went back there. The new position is saved at once now.

## 4.32.0 — Finish a chapter where you stand, and the volume is back on phones

- **A chapter can be marked finished on its own.** On a book's page, the progress ring beside each chapter and each file is a button now: one click finishes it and moves your place to where the next one starts, and a click on a finished ring takes it back and returns your place to that chapter's start. Finishing the last one finishes the book. Before, a chapter was only ever finished by listening to its end, so a part you had heard elsewhere kept the book's progress wrong, and the only shortcut was to finish the whole book.
- **The player's volume slider is back on phones.** 4.18 hid it there in favour of the side buttons, but their steps are too coarse for a book playing quietly beside someone asleep. The slider takes a full-width row of its own above Speed and Sleep, which keep their equal halves below it.
- Nineteen libraries the app is built on moved to their latest minor and patch releases, among them the web server, the map, the icon set, the audiobook metadata reader and React. No visible change is expected.

## 4.31.2 — Scanning settings for the Photo Inbox

- **The Photo Inbox has scan settings now.** On Control → Library → Storage, the Inbox's row under App storage gained **Scanning** beside Reviewers: what the Inbox scans and, since 4.31.0, how it pairs the backs of two-sided prints with their fronts, with the same **Check this library** dry run as any other library. The Inbox is the app's own library and never appeared in the Libraries list, so until now there was no way to reach these settings for it.

## 4.31.1 — The Inbox's Replace keeps the back

- **When an incoming scan replaces the library's older copy from the Photo Inbox check, its back side comes along.** The back moves beside the kept photo under that library's own naming, with its turn and whatever was written on it; a back the kept photo already had is set aside with the replaced originals. Before, Replace handed over the front only and left the back behind in the Inbox, where the next scan listed it as a photo of its own.

## 4.31.0 — Prints scanned on both sides

- **A print with writing on the back stays one photo.** Scan both sides and the back is kept with the front: the grid, albums, slideshows and face recognition see the front only, a small mark in the corner of the tile says there is more, and **Flip** in the viewer (the pill at the foot of the photo, or `B`) shows the back the right way up. The back has its own Rotate, since prints usually go through the scanner the other way round. Before, the back came out as a second photo of its own, with nothing tying it to the one it belongs to.
- **How the two files pair up is a rule on the library's Scanning tab.** The **Epson FastFoto** preset pairs `X_b.jpg` with `X.jpg` (and follows the enhanced `X_a` copy when the raw scan is cleaned up as a duplicate), **Named back** pairs `X_back.jpg`, and you can add patterns of your own with `{name}` for the front's file name. **Check this library** counts what a rescan would pair before you save. The rule is off until you turn it on, and a pair already made stays paired if you turn it off again. Uploads and drop links pair by the same rule.
- **Add the back, Split off the back, Remove the back** in the viewer's menu and on its File tab, for a single print or a library with no rule. A back that was a photo before it was paired comes back with its tags, people and notes when it is split off. A removed or replaced back is set aside with the replaced originals, never overwritten.
- **Written on the back** is a field on the Details tab and a card in Review mode, for copying out the inscription as it is written; search finds it. Review mode and a photo's guest link have Flip too. The family tree package carries a photo's back along with it.
- The back travels with its front through the Recycle Bin, a move to another library and the Photo Inbox's Keep; deleting one of an Epson pair hands the back to the copy that stays.

## 4.30.2 — Gallery, tidied for the phone

- **The photo viewer is solid black on a phone.** Its backdrop let a little of the page through, so the page's title sat under the "12 / 15" counter and the toolbar ghosted around the photo.
- **Photo Inbox names its three tools on a phone**: **One at a time**, **Drop link** and **Upload**. As bare icons spread across the bar, the middle one was a guess.
- **Memories and Map lose an empty row.** They have no search box, which left the views button alone on a line of its own; it now sits beside the title.
- **Slideshows:** "Suggested slideshows" and **Surprise me** each fit on one line, and the gap before "Your slideshows" is a line rather than a third of the screen. Folders and Albums close up the same empty band above their tiles.

## 4.30.1 — Profile, tidied for the phone

- **Your account opens with less in the way on a phone.** The header is just its title now; the icon tile and the line above it took a good part of the screen before the tabs began. **Save changes** is the width of the buttons under it instead of stretching across the card.
- **The pages in the Profile menu start at the same height.** Likes, Bookmarks, Quotes, Collections and For you each began lower than Downloads, under a small heading of their own. On a phone they now open with the title alone.
- **For you no longer contradicts itself.** "1 item" sat in the header beside "Nothing is waiting on you." The count describes the things shared with you, so it moved to that heading: **Things you can open · 1 item**. On a phone the covers there, and in Likes and Collections, are two to a row rather than three small ones.
- **Quotes:** a longer date and attribution keep to one line on a phone; the four actions drop to a row of their own when the line needs the room.
- **Linked devices** reads at the same size as the cards around it, and **Install the mobile app** on the Account tab wears the same frame as its neighbours.

## 4.30.0 — The control panel in your pocket

- **The control panel has a bar along the bottom on a phone**, like the rest of the app: **Home**, **Menu**, **Tasks** and **Search**. Until now it was the one place without one. Its header took a quarter of the screen and scrolled away with the page, so getting to another page meant scrolling back to the top first. The header is now a single line that stays put and says where you are; tap it, or **Menu**, for the list of every page, which rises from the bottom of the screen.
- **Libraries: every action is reachable on a phone.** Each library had five buttons and room for two; Edit, Rescan and Delete were cut off past the edge of the screen with no way to scroll to them. A library is now a small card there, its name and access on one line and all five actions on the next.
- **Pages no longer run off the right edge of a phone.** On Backup, Activity, Sign-ins, Sign-in locations and Tasks one wide element set the width of the whole page, so cards and buttons were cut mid-word.
- **Tables keep their names readable on a phone.** A name column could be squeezed to one letter per line (Scheduled jobs, Security, Storage, Library statistics) or cut to "Ge..." (Categories). Names now keep whole words and the table scrolls sideways inside its own frame for the rest.
- Smaller things at phone width: a page's description runs the full width under its title instead of in a narrow column beside the icon, the time-range picker no longer loses **Custom** off the edge, the Logs toolbar wraps, and the Recycle Bin shows two items to a row.
- Categories, Tags, Scheduled jobs and About now open with an icon beside the title, like every other control page.

## 4.29.4 — Security update for the upload parser

- **The library that reads uploaded files moved to its fixed release.** Two flaws in it let a specially built upload request tie up the server: one with an oversized part separator, one with a part header named after a built-in JavaScript property. Neither could read or change anything, only slow the server down for everyone else. The fix is a version bump inside the range the app already declared, so nothing else changed. Nothing to change on your side.

## 4.29.3 — Security updates for two libraries

- **Two libraries under the server moved to their fixed releases.** A pattern-matching helper used when the server lists its own files at start-up and when a backup or a package is written could be sent into a stack overflow by a deeply nested pattern — in this app the patterns are the server's own, never a visitor's, so nothing was reachable, but the fix is a version bump and it is taken. The web address parser behind Fastify's validation, which normalized some percent-encoded host names inconsistently, is updated as well. Nothing to change on your side.

## 4.29.2 — Coordinates are a point, not a name

- **Coordinates typed into the location search no longer read as the place's name.** "53.9, 27.56" put the pin down as it should, but the same numbers were taken as what the spot is called: the line under the map showed them twice, **Save this place** offered the latitude as the name, and a recent place kept them as its label. A typed point now has no name — the line shows it once, the name field starts empty, and a recent place reads as the town it is in.
- The same box in a story's map block: a stop added by coordinates now starts with an empty caption rather than the numbers.

## 4.29.1 — Saved places, pictured in the guide

- The Gallery guide now shows **saved places** in a picture: the Set location dialog with the household's places as chips under the search box, a recent place with its dashed edge, and **Save this place** for a pin that is not on the list yet. Nothing in the app itself changed.

## 4.29.0 — Saved places: home is one click

- **Places you pin photos to again and again are now one click.** Setting a location meant typing the address or finding the house on the map every time, because the offline list of towns knows towns, not addresses. Under the search box there is now a row of saved places — home, the dacha, Grandma's — with the ones used most first. Click one and the pin is there.
- **Save this place** appears once the pin stands somewhere that is not saved yet: give it a name and it joins the list. Typing part of a saved name into the search box finds it too, ahead of the towns. Every photo pinned from a saved place gets the very same point, so they gather as one spot on the map.
- The list is **one list for the household**, offered to everyone who can edit photos in a gallery library. If a Home location is set in the control panel, it is already on the list as **Home**; it is a copy, so renaming or deleting it here leaves the sign-in map alone.
- After the saved places come the last few spots you pinned yourself, drawn with a dashed edge. Those are your own, not shared.
- **Manage places** renames or deletes a saved place. Deleting one removes the shortcut and nothing else: photos already pinned there stay where they are.
- The same chips are in the photo viewer's Map tab, and under *Where?* in Review mode, where a saved place fills in the words and the pin in one tap.

## 4.28.4 — Shared branches reach the whole family name

- **Sharing a branch's photos now covers everyone with that family name, the same as editing it.** Since 4.28.2 an edit grant on a tag like "Posse" reaches every Posse in the tree, but sharing that branch's photos still reached only the people tagged by hand, so the two grants on one branch covered different people. Both now follow the same rule: everyone tagged, plus everyone whose name ends in the family name. As more of the family are linked to faces in People, their photos join the share on their own.
- A person's Access dialog lists who sees them through a branch by the same rule, and a tag named after a family name in the tree can be shared as a branch even before anyone carries it.

## 4.28.3 — Security and dependency updates

- **A security fix in how the server recognizes private network addresses.** A library the server uses to tell local addresses from public ones missed two IPv6 ranges (on-link addresses beyond `fe80::/64`, and the NAT64 local-use range), so an address in them could be mistaken for a public one — the kind of slip that lets a request reach a machine on your own network it should not. It is updated to the fixed version; nothing to change on your side.
- Twenty-two libraries the app is built on moved to their latest minor and patch releases, among them the web server, the map, the icon set and the audiobook metadata reader. No visible change is expected.

## 4.28.2 — Branch editors reach the whole family name

- **Edit rights on a family tag now cover everyone with that family name.** A branch editor granted the "Posse" tag could only edit the handful of people someone had tagged by hand, while the Families page showed 39 Posses, so most of the family stayed admin-only with nothing on screen to say why. A tag named after a family name now reaches every person whose name ends in it, tagged or not; people outside the name (in-laws, maiden names, one-word names) still need the tag.
- Branch access in Family tree settings now counts everyone a grant covers, not just the people carrying the tag.

## 4.28.1 — Profile in four tabs, Save where you edit

- **Profile has four tabs instead of six.** **Account** now holds everything about you and how the app reaches you: your name and email, the language the app speaks, the address your Kindle or Kobo receives books at, and installing the app on your phone. **Security** holds everything that can get into your account: password, passkeys, two-factor, the devices signed in as you, and the reader-app tokens. Devices and Reader access were tabs of their own, and Language hid under Appearance. Old links and bookmarks still land on the right card.
- **A member's Save changes sits with the fields it saves.** On a member's page in the control panel the button was in the header on every tab, but only the name, email and role on the Account tab use it; everything else saves as you choose it. On the other tabs it sat greyed out and looked broken. It is now at the foot of the Profile card, and Enter in a field still saves.
- The guides' Profile screenshots were taken again to match.

## 4.28.0 — Storage contents, one folder at a time

- **The App files list is no longer one endless table.** Control panel → Library → Storage contents now shows a row of folders — story recordings, voice notes, slideshow music, slideshow movies, family tree, other files — each with its count, size and how many orphans it holds. Open one and its files come a page at a time, with the same page-size menu and pager as the other tables in the panel; orphans still come first. The open folder is in the address, so a link lands on it.
- **Lighter on the server too.** The page used to fetch every file of every folder in one go, working out each file's owner as it went; it now asks for one folder and one page, so a library with thousands of recordings answers as fast as one with ten.

## 4.27.2 — Every guide, freshly illustrated

- **All the pictures in the user guides were taken again.** The Help page and the guides it carries show the app as it is in 4.27: the six-group control panel, the Family Tree section with its person pages, the Photo Inbox with its copy check and drop links, sharing by person, and the maintenance pages. Every screenshot comes from a demo library of public-domain books and photographs, so what a guide shows is what a fresh install looks like, with nobody's private pictures in it.

## 4.27.1 — The map frames its pins before the tiles arrive

- **No more pins in the wrong sea.** Every map — the family map, the gallery's, a story's — waited for its first tiles before framing the view, and on a slow tile server that was seconds spent looking at the whole world with the pins drawn at the map's centre. The view is framed as soon as the map has its size, so the pins sit where they belong from the first frame and the tiles fill in around them.

## 4.27.0 — The family tree, looked at as a user

- **The chart opens readable.** On a desktop it opened on the whole tree at once — a hundred cards at 16%, nobody legible, the starting person lost among them. It now opens at no less than 75%, centred on the starting person, the way it already did on a phone; **Fit** still shows everything. Long given names drop to the first one on a card ("Andrei Posse", not "Andrei Vladim… Posse"), the full name shows on hover, and a tall window gets a tall chart.
- **Step-families are drawn.** A parent's other partners now sit beside that parent on the chart, with the children they had together on this person's row; the profile's Relationships tab lists them as **step-parents** and **half-brothers and half-sisters**, each saying which parent they share. Before, a child of a remarried parent met them nowhere.
- **Who counts as living, better judged.** A person whose child was born 85 or more years ago is no longer treated as living — so old ancestors nobody has dates for show their details without being marked deceased one by one. A bare birth year is read as any day of that year, so someone born "1926" stays private until the whole year is past. The profile header follows the same rule: no more "Living · Age 130" for someone marked deceased, and a dated death reads "Died aged 87".
- **A profile's facts fit.** Born and Died each take a row with date and place together, in one column that wraps — the birthplace "Petrovskoe estate, Borovichi uyezd, Novgorod Governorate" was cut to six letters before, and "Married to …" with it. A missing fact says "Not recorded" quietly instead of "Unknown" in bold. **Died** is always the last row of the timeline.
- **One single-parent family per person.** Adding a parent to a second child, or a child under "just Anna", made a new family each time, so the children never became siblings. The family that exists is reused, and deleting a partner folds the survivor's family into their existing one.
- **Partners in the right words.** A dissolved marriage says **Former wife**; a marriage ended by death still says **Wife**, dated from the wedding to the death — "Widowed · 1910 – 1919" instead of "Widowed · since 1910".
- **Privacy at the edges.** A branch editor's GEDCOM export keeps a private person's marriage as a couple only: no dates, no divorce, no citations. A redacted marriage's sources stay off the other spouse's Sources tab. Editors can only change families with someone of theirs in them, and only attach photos they can open themselves.
- **Smaller things.** Single-word names gather under one **No family name** card on Families instead of each being a family. The map says how many places have no pin at the top of the page, where it matters. A biography pasted with hard line breaks reads as sentences again. Source chips name the kind of event, with the event's title under the source. Notes under a profile name the person. The import dialog is titled for what it takes — a GEDCOM or a package — and Settings opens on **Starting person**. On a phone the portrait is smaller, so the name stays on the first screen.

## 4.26.0 — The family tree moves house

- **Export the whole tree as a package.** The chart's **Export** button now offers two files: the GEDCOM for Ancestry, MyHeritage and Gramps as before, and a **family-tree package** (.zip) for another isputnik.home server. The package carries what GEDCOM drops — portraits and how they were cut, the photos on people and life events, place pins, names in other languages, branch tags and the person the chart opens on. It holds the photos themselves, so it can be large.
- **Import it with a preview first.** The **Import** button takes a package as well as a GEDCOM. Nothing is written at once: you see what the package holds beside what is already here, and choose. **Merge** (the default) deletes nothing and changes nothing on its own — people found on both sides are matched by name and date, blank fields fill in, everyone else is added, and every field that differs is listed for you. **Replace** clears the tree first, and asks.
- **Decide person by person.** Every matched person has a choice: merge, use the package's values, keep as it is here, add as a new person, or skip. Someone the matcher didn't find can be matched by hand. The tally updates as you decide.
- **Nothing twice.** Each record remembers which server it came from, so importing the same package again — or a newer one from that server — adds nothing it already brought. A photo the gallery already has is reused rather than copied; new ones go to App files → Family tree → Imported.

## 4.25.0 — A page for every group

- **Each group has a page too.** Click a group's name in Control panel → Members → Groups — or **Manage** — and its page opens: who is in it, with **Remove** on each row and a picker to add someone, and **Delete group** apart from the rest (never for the built-in groups). What a group is *given* is set where the thing lives — a library's **Members**, a person's **Share photos of**, a collection's **Access** — and each member's page says what they get from it under **Where their access comes from**. The group dialog is gone; old links to it land on the page.
- **Groups look like people in the list.** Each row carries a group icon before its name, the way the Users table does.
- **Recent activity shows something.** A member's page listed nothing for anyone who had never signed in, and in fact for everyone — it was reading the wrong field. It now shows the last five things they did *or that were done to them*: an account update, a share sent to them, a change to their access.

## 4.24.0 — A page for every member

- **Each member has a page now.** Click a name in Control panel → Members → Users — or ⋮ → **Edit user** — and everything about that person opens on its own page instead of a dialog: who they are at the top, with **Preview as …**, the occasional actions (password, two-factor, passkeys, remote linking, lockout) in one ⋮ menu, and **Save changes**. Every tab is its own address, so Back, a new tab and a pasted link all work; old links to the dialog land on the right tab.
- **Account reads top to bottom.** An **Access summary** first — libraries, people shared, the family tree, shared items, each a link to its tab — then the profile, their groups as chips, **Link to the Gallery and family tree** (their face and their person; the link gives no access by itself), their recent activity from the log, **Where their access comes from** (the household, each group and what it gives, people, what was sent to them, what was given by name), and, apart from the rest, **Delete account**.
- **Libraries, people and stories are tables.** One row per library, person, branch or collection: the access they have with its source in words ("from the household", a group, or "given by name"), then the choice made for them by name. The Photo Inbox reviewer level and the Gallery total with the location switch are cards of their own.
- **Family tree and Stories are separate tabs**, and the tab row and cards no longer carry counts. The **Access and permissions** entry left the ⋮ menu — the page is the one way in. Groups keep their dialog.

## 4.23.2 — A clearer member dialog

- **The dialog for a member is simpler.** Five tabs instead of six. **Account** now holds their profile, **Who they are** — their person in the family tree and their face in the Gallery, side by side — and their groups as chips you can remove or add to. The Photo Inbox moved to **Libraries**, and **Family and stories** is just the tree and stories.
- **It says how it saves.** The profile saves with **Save profile** at the bottom, which only lights up once something changed; every access choice still saves the moment you make it, and the footer now says so.
- **Plain words for access.** Each library has one choice and says what it means under its name — "Member from the household", or **Same as their groups** — instead of "Given directly" and "via Everyone". Tab counts count people, not photos, and a zero is no longer shown.
- **Fits a phone.** The tabs scroll sideways instead of breaking every label over three lines, and nothing spills off the screen. Dropdown labels in these dialogs (Role, Category) now look like the other field labels.

## 4.23.1 — You, in the family tree

- **The family tree knows who you are.** An administrator can link a member to their person in the tree (Control panel → Members → **Family and stories** → **… in the family tree**). Their chart then opens on them, their card says **You**, **Go to you in the tree** brings them back, and their profile says **This is you**. They always see their own details, even when living relatives are private to them — nobody else's, and the link gives no other access. When that person has a face in the Gallery, one click links it there too.

## 4.23.0 — Sharing photos, finished

- **Photos of themselves.** A member's access (Control panel → Members → **Photos of people**) now starts with who they *are* in the Gallery — their own face in People. The link on its own shows them nothing; tick **Show them photos of themselves** and every confirmed photo of them appears in their Gallery, like a person shared with them, with new ones on their **For you**. A person's **Who can see photos of …** says whose account they are.
- **Share a whole branch of the family tree.** **Share photos of a branch** shares everyone tagged with that branch who is linked to a face in People — and relatives added to the branch later — in one step, for a person or a group. A person blocked for someone stays blocked, and **Who can see photos of …** shows who gets them through a branch.
- **Relatives can make albums and slideshows of the photos shared with them.** Adding them used to be skipped without a word. Anyone they send such an album to sees only the photos they could already see themselves.
- **Shared photos never leave by guest link.** A guest link only ever shows photos from libraries its maker looks after, so the photos shared with a relative stay among members — and the Share link tab no longer appears where it could only come out empty.

## 4.22.4 — People stay yours to manage

- **Only people who look after your photo libraries can rename, delete or merge people in the Gallery.** Being able to add notes in the Photo Inbox used to be enough — so a relative helping with the Inbox saw Rename and Delete on every person, including the ones shared with them, and could use them. Now those need write access to a photo library; the Inbox and App files don't count. Naming people on the Inbox photos in front of them still works as before.

## 4.22.3 — See who counts as living

- **See who the family tree treats as living.** Family → People has **Shown as living to others** for administrators: it narrows the page to everyone whose details relatives see only as a name, a place in the tree and a portrait — no death date, not marked deceased, and born less than 100 years ago. Old ancestors with no dates show up there too; select them and **Mark as deceased** to make them readable to everyone.

## 4.22.2 — New photos of people shared with you

- **For you now tells you when there are new photos of someone shared with you.** When photos of a person you were given are confirmed — "3 new photos of Ivan" — a row appears on For you and at the top of your Home page. **See photos** opens them in your Gallery; **Not now** puts the row aside. Either way it comes back only when the next photo of them is added, and the photos stay in your Gallery. Photos matched only automatically, or kept out with **Don't share this photo**, don't count.
- **A person in the Gallery now has an address of their own** (`/gallery/people/…`), so their photos can be linked to and reopened directly.

## 4.22.1 — Preview as a member

- **See the app exactly as a member sees it.** A member's access in Control panel → Members now has **Preview as …**: the whole app — Home, Gallery, family tree, stories — opens as they see it, so you can check what a relative was given before telling them. A banner on every page says whose view you are in, and **Stop preview** brings you back to their access.
- **A preview changes nothing.** Anything that would save is refused while it lasts, and nothing is recorded in the member's name — only that you started a preview, under yours. Only administrators can start one, only for an active member, and it ends when the browser closes.

## 4.22.0 — Share photos by person

- **Share photos by person, not by library.** A relative can now be given the people in the photos instead of a whole library: open them in Control panel → Members and, on **Photos of people**, share someone. From then on they see every photo where that person is confirmed, in their own Gallery like any other photo — the timeline, the map, memories, the family tree's photo walls — and new ones appear as they are confirmed. They can download them and leave notes or voice recordings. They don't see folder or library names, or the names and faces of anyone else in the picture, and they only see where a photo was taken if you tick **Show where photos were taken**.
- **Faces are confirmed before they are shared.** Photos the gallery matched on its own don't count until someone says so: **Review** shows them all ticked — untick the ones that aren't that person and confirm. A person's page in the Gallery now has **Who can see photos of …**, and the photo viewer's menu has **Don't share this photo**.
- **One place for everything a person can reach.** Clicking a name in Members → Users opens their access on tabs — account, groups, every library (what was given directly, and what they get through a group or the household), photos of people, the family tree and stories, and what was sent to them directly. A group opens the same way, with its members first. Everything still also lives where it did, and both places show the same.
- **Invites can put someone straight into groups**, so a relative arrives with access in place.
- **Living relatives' details are private.** In the family tree, anyone who doesn't edit a living relative's branch sees their name, place in the tree and portrait, but not their dates, places, life story, events or map pins — unless you allow it with **Show details of living relatives**. Everyone who already had an account keeps seeing everything. People with no dates count as living: **Deceased (date unknown)** in Edit person, and **Mark as deceased** for a selection on People, fixes that for old ancestors.
- **The family tree can be blocked** for a person or a group, and **exporting it as GEDCOM** is now for administrators and branch editors — an editor's file leaves out the private details of living relatives.

## 4.21.2 — Family tree photos, one choice away

- **The Gallery is back to your photo libraries, with the family tree's photos one choice away.** 4.21.1 mixed the photos uploaded from the family tree into the Timeline, Folders, the map and the Home page. Now they stay out unless you ask: **Filter → Libraries → Family tree photos** shows them, on their own or with your libraries.
- **Every photo picker always includes the family tree's photos**, under Folders → *Family tree* — for a person, an event, a portrait or a story — so a photo uploaded once can be used again.
- **Portraits uploaded before 4.21 are now photos too.** They existed only as the round picture in the tree, so no picker could offer them. When the server starts it keeps each one as a photo in App files, in `Family tree/Uploaded portraits`, named after the person. The portraits themselves don't change, and **Adjust portrait** opens the frame on them.

## 4.21.1 — Family uploads in the Gallery

- **Photos uploaded from the family tree now show in the Gallery.** They were kept with the files the app makes for itself, which stay out of sight, so a photo uploaded to a person or an event could not be found again, or picked for anyone else. Now they appear in the Timeline, under Folders → *Family tree*, on the map and in every photo picker, for everyone who may see them. Recordings, voice notes, movies and cut-out portraits stay out as before.
- **Every portrait can be adjusted, including ones uploaded before frames existed.** **Adjust portrait** used to appear only on portraits picked from the gallery. Now an uploaded portrait has it too: the first time, its picture is kept as a photo in App files, in `Family tree/Uploaded portraits`, and the frame opens on it.

## 4.21.0 — Portraits cut from any photo

- **A family-tree portrait can be cut out of a group photo.** After you choose a photo, every face the gallery found on it has a box around it; click one and the frame fits around that person. Drag the frame, pull a corner or use the mouse wheel to adjust it, and a round preview shows what the tree will show. **Adjust portrait**, under the picture, reopens the frame on the same photo. Before, a portrait was the whole photo, so a picture of five people showed all five, very small.
- **Every member now sees every portrait.** A portrait chosen from the gallery used to be that photo's own thumbnail, so anyone who couldn't open its library saw an empty circle in the tree. A portrait is now a picture of the tree's own; portraits chosen before this update get theirs when the server starts.
- **A cut portrait is kept in App files**, in `Family tree/Portraits`, named after the person. It isn't counted as a new photo of them, so it doesn't turn up again among their photos or under People. Replacing or removing a portrait moves the old copy to the Recycle Bin.

## 4.20.3 — Fresh pictures in the Inbox guide

- **Two more pictures in the built-in guides were taken again.** The Photo Inbox guide's pictures of keeping photos — into a new folder, or into one the library already has — now show today's screens, with the demo library's own photos in them.

## 4.20.2 — Fresh pictures in the guides

- **Four pictures in the built-in guides were taken again.** The ones showing a photo open in the viewer, recording a voice memory, going through photos one at a time and asking someone what they remember now show today's screens, with the demo library's own photos in them.

## 4.20.1 — Face boxes that stay on the face

- **On a computer, the boxes around faces now come and go with the Details panel.** "Show faces" is remembered by the browser, so once it was on, every photo opened with a box drawn over someone even with the panel closed — it looked as if a face had been picked. Now the photo on its own is just the photo; open Details and the boxes are there. Pressing Show faces with the panel closed opens it. On a phone, where the panel covers the photo, Show faces still works on its own.
- **Fixed: a face box landing beside the face after the panel opened or closed.** The panel slides a tall photo sideways without changing its size, and the boxes only followed the photo when it changed size — so they stayed where the photo used to be. They now follow it wherever it moves. Pointing at a person in the panel and then closing it no longer leaves their box lit, either.

## 4.20.0 — Videos that start when you press play

- **A new page finds the videos that are slow to start, and fixes them.** An MP4 keeps a small index of itself — where every frame is — and most phones and video editors write it at the *end* of the file, after the picture. Nothing can play until a player has that index, so before the first frame appears it has to reach all the way to the end of the file and fetch it. At home you may not notice; over the internet, or on a phone, it is a pause before anything happens, on every video, every time.
- **Control panel → Maintenance → Videos** lists the videos in that state, biggest first — the big ones being where the wait is worst — and rewrites them with the index at the front, one video or all of them. The picture and the sound are copied across exactly as they are: nothing is re-encoded, nothing loses quality, and the file stays the same size. Every video already scanned is checked on the next library scan, without re-reading a single frame.
- **This is the one thing in the app that changes an original file, so it only ever happens when you ask.** There is no schedule. The new file is checked against the old one first — the same tracks, the same running time, the index really in front — and only then replaces it; if any check fails, the original is kept exactly as it was. A video in a locked folder, or in a library the app only reads, is listed with the reason and left alone.

## 4.19.2 — A parish is a place too

- **A birthplace the place list has never heard of can now be found online.** The village, parish, hospital or street where someone was born, married or died is often too small for the offline list of towns — which left it as words on the page and nothing on the map. Under the suggestions there is now **Search online for “…”**: press it and the words go to OpenStreetMap, exactly as when you go through photos one at a time. What it finds is shown in full, so one Veselovka can be told from another, and picking it shortens the place for the box and puts the person on the family map. It is a button rather than something that searches as you type, because pressing it is the moment your words leave the house. Birth, death, a marriage and a life event all offer it.

## 4.19.1 — The whole photo, on any screen

- **Going through photos one at a time shows the whole photo again.** On a smaller window — and on a phone or a tablet held upright — a tall photo was drawn at its own size and the frame cut off whatever did not fit, so you were answering when and where about the top half of a picture. It now shrinks to the space it has, however small that is, and tapping it still fills the screen.

## 4.19.0 — Photos that belong together

- **Several photos now go into a story as one group, and you say how they sit on the page.** Adding a handful used to drop them in as separate blocks and let the page guess they belonged together — three side by side, unless you wrote a caption under one, which quietly broke the row apart. Choose **Photos**, tick the ones you want, and they arrive as a single block holding them all, in the order you picked them.
- **Three ways to lay a group out, chosen right under the photos themselves.** **Collage** puts them in uneven rows where every photo keeps its own shape, so portraits sit side by side and a wide shot spans the page. **Grid** makes them equal squares, all the same size. **One by one** gives each the full width, with room for a line underneath. A group starts as a collage, and on a phone a collage becomes two photos to a row so they stay big enough to see.
- **A group is arranged where you can see what a reader gets.** Under the plate is a strip of its photos: move any one of them earlier or later, give it **its own line** — separate from the caption on the group as a whole — take it out, or add more. A group holds up to 50 photos; for more than that, an album is still the better block. Clicking any photo of a group opens the whole set, so a reader can walk through it without coming back to the page in between.
- **A shared link carries a group exactly as the family sees it** — every photo in it, its layout, and the lines under them. Stories written before this are untouched and still read the way they always did.

## 4.18.1 — The same release, this time as an image

- **Everything in 4.18.0, published.** That release's version was tagged but its image never finished building, so there was nothing for a server to upgrade to. This one carries exactly the same changes — the phone pass over every page — and builds.

## 4.18.0 — The app in your pocket, page by page

- **Every page has been gone through on a phone.** Home, Audiobooks and Ebooks, a book's page, the Gallery and its photo viewer, Stories, the family tree, Profile, and reading and listening themselves. The app on a computer is unchanged — this is about the screen you hold.
- **Menus open from the bottom of the screen, where your thumb is.** Choosing a library, sorting a shelf, the ⋮ beside a book or a photo, filters — all of them now slide up from the bottom with the page dimmed behind, instead of a small menu dropped somewhere near the top. **Help and Info can be reached on a phone at last**: they live at the foot of the Profile menu, which is now your things (Likes, Bookmarks, Quotes, Collections), then For you with a count, Profile, Control panel and Logout.
- **The front page starts with what is happening, not with chrome.** A greeting and a bell that says how many things are waiting replace the logo and an "Online" badge that was almost always green; "What's new" is one line; and the rows waiting on you carry round buttons with the message underneath, instead of buttons that broke across two lines.
- **A new album, slideshow, story, chapter, family member or note all look the same on the front page** — a cover, who did what and when, and the name of the thing in full. They used to be one-line sentences that cut off exactly where the name began.
- **Your shelves behave like an app.** The A–Z strip is back on a phone as a row you swipe, covers can replace the list, picking several books works, and each row fits more: the author and the running time on one line, the progress bar with its percentage, a tick on the cover of a book kept offline. Saving for offline moved into the ⋮ menu, which opens headed by the book it belongs to.
- **A book's page leads with the one thing you came for.** A full-width **Continue listening** or **Read** under the title, a smaller cover so the title and that button fit the first screen, and everything else — save offline, edit, download, send, delete — as words in a menu rather than six unlabelled icons.
- **The Gallery is a wall of photos again.** They run edge to edge, nine to a screen; a day of one photo fills its row instead of leaving two thirds empty; and the date is all a day carries — sharing and picking belong to **Select**. In the viewer, swipe between photos, tap the photo to hide everything but the photo, and reach Like, Details, Send to and Add to album along the bottom. Folders, albums and slideshows come two to a row instead of one a screen.
- **Reading turns by tapping the page** — the right edge forward, the left edge back — so the arrows no longer sit on top of the words. Listening drops the volume slider your phone already has on its side, and gives the room to speed and the sleep timer.
- **The family tree opens where you can read it.** It used to fit the whole tree into the width of a phone, which left the names four pixels tall; it now opens around the person in focus, and the button that shows the whole tree is still there.
- **A story chapter opens at its beginning.** Tapping Day 2 from the foot of a story used to drop you halfway into it. The same fix reached Profile, where opening a tab such as Devices left the row of tabs showing none of them as chosen.

## 4.17.2 — The same photo viewer everywhere

- **A photo opens the same way wherever you find it.** Opened from Home — Around this day or New photos — a tag, a family member, their photos or a story, the viewer used to offer only looking: no changing the date or place, naming people, tagging or adding notes. Now every one of those places offers what the Gallery offers, as far as your access to that photo’s library allows.
- **A memory is a good place to review a photo, so the photo stays put while you do.** Correcting a photo’s date on Home moved it out of that day, and the viewer jumped to another photo mid-edit. It now stays on screen until you close the viewer.
- **Opening a photo’s folder works from every viewer**, not only Home and the Gallery. Deleting a photo from a tag page takes it off the page straight away.

## 4.17.1 — Help, pictured

- **The guides show the Help page.** The guide index now walks through Help & guides — the search, Quick start and topics, and the questions — with pictures of each.
- **A search match inside a longer word no longer splits it.** Searching for backup highlighted the start of "backups" with a gap before the rest, so it read as "backup s".
- **Report a bug looks like a button.** At the bottom of Help it took the colour of a link instead of matching the other buttons.

## 4.17.0 — Find the answer, not just the guide

- **Help has a search box, and it finds the section, not just the guide.** The guides grew to twenty, and the only way in was a long list of cards to read through. Type what you are after — backup codes, slideshow, drop link — and each result names the part of a guide that covers it, with the matching words highlighted. Choosing one opens the guide at that heading. Press **/** to jump to the box. It searches the guides that come with the app, so it works with no internet, and a member only finds guides they can use.
- **Help is laid out to get you started.** A few **Quick start** cards lead to the places most people begin, **Browse by topic** gathers the guides into eight topics, and **View all guides** lists every guide under its topic. An administrator sees the setup guides and a **Control panel** topic; a member sees what they can use instead of pages for a panel they cannot open.
- **Frequently asked questions, answered where you ask them.** Questions such as how to sign in after losing your phone, how to share a story with someone who has no account, or how to back up the server open in place with a short answer and a link to the part of the guide that explains it.
- **A link into a guide lands on its heading.** Links that named a section opened the guide at the top, and the screenshots that load above a section used to push it out of view. The page now scrolls to the heading and stays on it while the pictures arrive.
- **Still need help?** The bottom of the page links straight to reporting a bug.

## 4.16.0 — One way to tag anything

- **Tags are edited the same way everywhere.** A photo in the lightbox, an album or slideshow, a story, a book, a quote and a person in the family tree each had their own tag field — a chip list, a comma box, a plain suggestion list — and each behaved a little differently. They all now work like the lightbox: the tags as chips with ×, a round **+** that opens a search box, the most-used tags listed first with how often they are used, and **Add … as a new tag** for one nobody has used yet.
- **Tagging a selection shows the tags it already has.** Choosing **Add or remove tags** for photos picked in the Gallery used to open an empty box with an Add/Remove switch, so taking a tag off meant remembering its exact spelling. The dialog now lists every tag on the selected photos — "on 4 of 5" when only some of them wear it. **×** takes a tag off all of them, a tag you pick goes on all of them, and nothing is saved until **Apply**.
- **Bulk-editing books no longer wipes their tags.** The **Tags** tab of **Edit** for a selection of audiobooks or ebooks replaced every selected book's tags with whatever was typed, so adding one tag to ten books erased everything else they carried. It is now the same editor as the Gallery's: it shows the tags the books already have, and adds or removes only the ones you choose.
- **Albums and slideshows save a tag as soon as it is added or removed.** There is no separate **Edit tags** step and **Save** button any more, and each tag still links to everything else that wears it.

## 4.15.2 — Two people with one name stay two people

- **The person filter on Logs picks an account, not a name.** It matched on display names, so two members called the same thing showed up as one person, each with the other's sign-ins and changes. Choosing a person now shows only that account's rows; the filter still lists people by name.
- **Links to Logs from before this update still work.** An address that named a person opens Logs on the account with that name.

## 4.15.1 — From a person's sign-ins to everything they did

- **Sign-ins narrowed to one person now links to Logs for them.** An address already offered its entries in Logs; a person didn't, so following up meant opening Logs and finding them in the person filter by hand. **Everything they did, in Logs** opens the page already filtered to that person.
- **Logs keeps its address and person filters in the address bar.** A filtered view can be bookmarked or reloaded and shows the same rows, and clearing a filter clears it from the address too.

## 4.15.0 — Every page where you'd look for it

- **The control panel has six sections, and every one works the same way.** Overview, Library, Members, Security, Maintenance and Settings each open on their first page, with one row of that section's pages across the top. Utilities folded out into branches of its own and Maps was a section of one page, so both were places you had to learn; their pages now sit where you would look for them.
- **The Dashboard's row of views became pages.** The Dashboard itself is the server's health. **Activity** and **Library statistics** are pages beside it under Overview, **Sign-ins** and **Sign-in locations** moved to Security, and **Tasks** leads Maintenance. They were buttons in a second row under the page, so Back skipped over them and none could be opened in a new tab. Now each has its own address.
- **Duplicate cleanup and Missing photos are under Maintenance, Quotes and Maps under Settings.**
- **Reader access moved to your Profile, and every member can use it now.** The tokens that let KOReader, Moon+ Reader or Thorium open your ebooks belong to the person who makes them, but the only page for them was in the control panel, where only administrators could go. Profile has a **Reader access** tab of its own.
- **The sidebar link says Control panel.** It said Settings, and inside the panel there was a second Settings that went somewhere else. Inside the panel it steps aside; **Home** is the way back out.
- **Search lands on the setting, not just its page.** Searching for password policy, deletion protection or a map feature now scrolls to that card and flashes it once, instead of leaving you at the top of a long page. The arrows on Security's Overview land on the card they grade the same way.
- **Pages lead to the next step, already narrowed.** A running scan offers **Follow on Tasks**, opened on that library's tasks. A failed task links to its library and to Scheduled jobs. A cleanup that removed copies links to exactly those copies in the Recycle Bin. A sign-in address you are looking into offers its entries in Logs, **Block this address** with the address filled in, and the lockout settings. The links to Storage from Stories, Maps, Backup, the family tree and Storage contents now scroll to the card they mean.
- **On a phone the control panel is one row.** Home, a button that names the page you are on, and search. The button opens every section and page in one list, scrolled to where you are, instead of a strip that scrolled sideways past most of its own links.
- **Old links still work.** Every address the moved pages used to have, including Dashboard links that named a view, opens the page that took it over.

## 4.14.0 — Say it about a photo the way Review mode does

- **The photo panel now edits a photo the way Review mode does.** Review mode had the easier ways in — towns offered as you type, a proper note editor with dictation, and people to pick from rather than names to remember. The panel beside a photo, where most photos actually get edited, still had bare text boxes. Now both work the same.
- **Where? offers the place as you type.** Click **Edit** beside the place and start typing: towns and villages from this server's own place list appear under the box, and **Search online** asks OpenStreetMap only when you press it. Picking one writes a short name, such as "Ratomka, Belarus", and puts a photo that is not on the map yet on it. A photo that already has a pin keeps it — moving a pin is the Map tab's job, so a precise camera location is never swapped for a town centre by accident.
- **The Map tab offers places as you type too.** **Mark where it was taken** and **Move the pin** used to find nothing until **Search** was pressed. Towns now appear as you type and pick straight onto the map, and the **Set location** dialog for a selection of photos works the same way.
- **What do you remember? replaces Description and Recordings.** One section holds the words and the recordings, with **Add note** and **Add recording** under them. **Add note** opens Review mode's note dialog — bold, lists and quotes, and **Speak instead** to dictate — instead of a small text box. Arrow keys pressed in a dialog opened over a photo no longer turn to the next photo behind it.
- **Adding a person shows who you are picking.** The **+** under People opens a search box listing the people seen most often, each with their face and how many photos they are in, so two Annas can be told apart. Names starting with what you type come first, a name nobody has yet is offered as a new person, ↑ ↓ and Enter work, and the box stays open so a whole group can be tagged in one go. It replaces the browser's plain light list of names.
- **Adding a tag works the same way.** The **+** under Tags lists the tags the gallery already uses, most-used first, with how often each is used, and offers a new tag when nothing matches — no more commas in a text field. Typing a tag the photo already has in other capitals does not add it twice.
- **Removing tags quickly no longer brings them back.** Taking two tags off a photo one after the other removed both, but the panel could show them again a moment later, until the photo was reopened. Each change reloads the gallery behind the photo, and an older reload arriving last put the old tags back on screen. The panel now keeps what it saved.
- **Control panel → Maps reads more clearly.** Offline maps shows a bar of the space used against the limit, with the share in percent. What is already on disk is labelled **Space used**, and the place-names build sits on its own strip with **Update** beside it. The Countries and Towns rows carry icons, their buttons line up on the right, and **Remove** is red. With a towns database added, Countries now says it is not needed rather than "Not installed" — the towns database answers countries too. A saved OpenRouteService address no longer opens **Use your own routing server** as though it were a server of your own.

## 4.13.8 — About 1983 stays about 1983

- **A date given as "about 1983", or as just a year, stays that way.** Saving anything else about the photo afterwards hardened it into an exact 1 January 1983, 00:00:00 — a caption, a tag, a place or a location did it, and so did leaving Review mode, which saves the photo once more on the way out. Review then offered the date as unknown again, as though nobody had answered. How a date is read now travels with it wherever the photo is saved, and a date that has not changed is never re-read as exact.
- **Photos this already happened to keep the date they have.** An exact date that came from this and one somebody meant look the same from the outside, so nothing is changed behind your back. Set the date again — from **Edit** beside it on the photo, or in Review mode — and this time it stays.

## 4.13.7 — The name lands on the face

- **A name given in Review mode now finds the face it belongs to.** Photos waiting in a Photo Inbox are not searched for faces yet, so saying who is in one could only mean "somewhere in this photo". Once the photo is kept and its faces are found, a photo with a single face and a single name puts the two together by itself: the face is named, recognition can look for that person in other photos, and the photo no longer says the name twice. Photos with more than one face are left alone — nothing guesses which face is whose.
- **Naming a face offers the people the photo already names.** Clicking a face used to mean typing the name again, even when someone had just said who was in the photo. The people named on the photo without a face of their own now sit under **Who is this?** as one tap each, and tapping one names the whole group it was recognised as, the same way typing a name does.
- **Photos kept before this update catch up on the next Regroup faces.** Control panel → Photos → People → **Regroup faces** now also matches up the single-face photos that were waiting. The Tasks page says how many it named.

## 4.13.6 — The map says when it cannot reach the map service

- **A map says so when part of it could not be downloaded.** Areas that are not kept on this server yet simply stayed blank when the map service could not be reached, which looked like something broken. A small line now appears over the map: the areas already kept still show, and the line goes once the map is filling in again.
- **Control panel → Maps says how the map service has been answering.** Under **Offline maps** there is now a **Map service** line — reached a moment ago, not answering since the last try, or not answering and paused for a short while. Before this, an admin had no way to see that the map service was the trouble.

## 4.13.5 — The school in the right town

- **A place with a number in its name is found in the town you named.** Searching online from **Where?** for "Средняя школа № 4, Минск, Беларусь" offered a school in Zhodino, 55 km outside the city, and never the one in Minsk. A number sign written apart from its number — "№ 4", "# 4" — was read by the place service as a word of its own, and everything else you typed, the town included, stopped counting; the bare "4" was then matched against house numbers anywhere in the world. The sign now goes out joined to its number, and the same search finds the Minsk school first. Nothing to set — it works on the next search.
- **A place you pick keeps the town in the words.** Choosing a school or a street from the online search wrote it down as "Сярэдняя школа №4, Беларусь" — the address was shortened to its first and last parts, so the country stayed and Minsk was lost. It now reads "Сярэдняя школа №4, Мінск, Беларусь": the place, the town it is in, and the country. The pin still keeps the full address.

## 4.13.4 — Maps that cannot stop the server

- **Zooming a map no longer freezes the whole server.** With offline maps on, zooming in and out quickly could make everything stop responding — on Unraid more than once, until the container was restarted. Every map area not yet kept was fetched from the map service all at once, each over a brand-new connection, and a slow answer held up work the rest of the server was waiting for. Now the server asks the map service for a few pieces at a time over connections it keeps open, and drops the pieces the map stopped needing when you zoomed past them. A map area may take a moment to fill in; the rest of the app keeps working meanwhile.
- **Keeping the offline maps under their size limit no longer pauses the server.** Every few minutes of map use, the server went through every map file it had kept to add up their size, and with a large limit on a NAS that could take minutes, with every page waiting. It now keeps a running total and looks through the files only when that total is over the limit, without holding anything else up.
- **When the map service is not answering, the server stops asking for a while.** Before, every missing piece of map was requested again, each one waiting to time out. After several failures in a row the server now waits half a minute before trying again: maps already kept keep showing, and new areas stay blank until the service answers. A server with no IPv6 connection also no longer tries to reach the map service over IPv6 when its name lookup comes back incomplete.

## 4.13.3 — Your years in photos, taken out for now

- **Your years in photos is gone from Memories, for now.** The year cards did not pick a year's photos well enough to keep, so they have been taken out until they can be done properly. Memories is back to **On this day** — photos taken on today's date in earlier years — and shows in the side menu only on days that have some. Slideshows you already created from a year stay as they are, and so do the heart on photos and the **Likes** filter.

## 4.13.2 — Dropdowns you can read in the dark

- **Dropdown lists are readable in the dark themes.** In a dialog or settings page, opening a dropdown — the country list under **Every village in…**, a status, a language — showed light text on a white list, so the choices could hardly be seen. The list took its background from the dropdown box, which is see-through in these fields, while the text followed the dark theme. The choices now carry the theme's own colours, so the list is dark with light text in the dark themes and stays as it was in the light ones.

## 4.13.1 — Found however it is spelled

- **A place is found without typing its accents, and by any of its names.** GeoNames writes many Eastern European villages with a dot or accent — Veselovka in Gomel region is "Vesëlovka", in Russian "Весёловка" — and keeps the plain spellings only among the village's other names. The place search matched letters exactly and never looked at those other names, so typing Veselovka found nothing even after its country's villages were added. Now "Veselovka", "Vesjolovka" and "веселовка" all find it: accents and dots are ignored on both sides (ë is e, ё is е), capitals don't matter, and a village can be found by every name GeoNames lists for it; a town by its own name and its plain spelling.
- **Click Update once after upgrading.** The spellings are gathered while the place list is built, so on **Control panel → Maps → Photo place names** press **Update** (or save the village countries again). Until then the list searches the way it did before.

## 4.13.0 — Every village of the old country

- **The place list can hold every village of a country.** It only had towns of 500 or more people, so the villages a family came from were often not there: all of Belarus had just 315 places, and a search for Veselovka found nothing. Under **Control panel → Maps → Photo place names**, **Every village in…** now takes the countries you choose; **Save and rebuild** builds the list again with every village GeoNames knows in them. A village shows with its district ("Veselovka, Polatsk District, Vitebsk, Belarus"), so villages of one name read apart, and typing the district after a comma narrows to it.
- **Villages are only for finding a place, not for naming photos.** They are kept apart from the towns, and only the family tree's place search reads them. A photo taken at the edge of a village is still named after the town, as before.
- **Place suggestions are real places only.** A place box in the family tree used to also suggest words people had typed before, which looked like places but could not be put on the map. Now it offers towns and villages from the place list, and tree places that were picked from it. Anything can still be typed; when nothing matches, the box says so and keeps the words as written, and when there is no place list at all, it says where an admin switches one on.

## 4.12.0 — A person's family, drawn as a tree

- **The Relationships tab is a small family tree.** A profile listed relatives in rows of small pills, so it was hard to see which grandparents were whose side, which parent a child came through, or which partner the children belonged to. Now each parent sits under a panel of their own parents ("via Anna Rybina"), the two parents are joined by a line that comes down to this person, siblings are bracketed on one side and partners on the other, and the children hang off a rail below. Every group has its label, and the person whose page it is stands out in the middle with a **This person** badge.
- **Partners and children say how they belong.** The current partner is joined by a solid line with a rings mark and "Current · Married · since…" in the accent colour; a former partner by a dashed line with a broken heart. When children come from more than one partner, each child's card says which ("with Mark Palchuk").
- **Bigger cards that are easier to read.** Each relative is a card with their picture, a badge saying what they are to this person (Grandmother, Brother, Daughter) and their life dates; the edit and remove buttons still appear when you hover a card. On a phone the tree becomes one column in the same order, without the lines.

## 4.11.1 — One couple, recorded once

- **A partner no longer shows up twice on a profile.** Adding someone as a child's first parent, then adding the other parent, made a brand-new couple even when those two were already recorded as married. The marriage stayed on one copy and the child went on the other, so the profile listed the same partner twice, once as *Partner* and once as *Wife* or *Husband*. Now the child joins the couple that already exists. Adding the same partner to someone a second time is refused too, with a note to edit the relationship that is already there.
- **Copies already made are merged when you upgrade.** Each couple recorded twice becomes one: the oldest record is kept, and the children, sources and any facts it was missing move over from the copy. When the two records disagree, say two different marriage dates, they are left as they are, because that can be a real divorce and remarriage.

## 4.11.0 — The family on a map

- **The family tree has a map.** **Map**, in the family tree menu, shows every birth, death, marriage and life event whose place has a pin. Before, a pinned place was only ever seen one person at a time, as words on a profile, so there was no way to see that four children were born in Lancaster or that a family moved from Keswick to Manchester. Things that happened at the same spot share one pin, with a number when there is more than one, coloured by what happened there: births, marriages, life events and deaths each have their own colour, and gold means a mix.
- **Choose a place to see what happened there.** The list beside the map is every place, busiest first. Choosing one flies the map there and lists what happened, oldest first, with each person linked to their profile. Buttons above the map turn births, marriages, life events and deaths on and off, and the search box narrows the map to the people whose names you type, in any language their name is written in.
- **One person's life, on the map.** A new **Show on map** button on a profile opens the map with only that person's places, joined by a dashed line in the order they lived them. It appears only when the person has somewhere pinned.
- **The map says what it cannot show.** Only places picked from the place search carry a pin, so a place typed in by hand is not on the map. Rather than guess where the words point, the page says how many such places there are, so they can be picked from the search the next time someone is edited.

## 4.10.0 — Where they married, where life happened

- **The place of a marriage and of a life event are found as you type, like a birthplace.** In 4.9.0 only births and deaths got the place search, so a wedding in "Carlisle" or a school in "Penrith" was still a plain text box with no suggestions and no pin. Now **Add relationship**, the relationship editor and the life-event dialog offer the places the tree already uses and towns from the server's own place list, and picking one saves its map pin with the words. Typing is still allowed for anything the list doesn't know, and changing the words afterwards drops the pin.
- **A pinned place carries its pin wherever it is picked.** The places the tree already uses now include marriage and event places with their pins, so a town pinned once for a wedding brings the same pin when it is picked as someone's birthplace, and the other way round.

## 4.9.0 — A family member, written the way the family writes them

- **A name can be kept in more than one language.** Under **Other language name(s)** in Edit person, add the same person's name as it is written elsewhere, *Владимир Посс* beside *Vladimir Posse*, one row per language. Before, a family that writes names in two alphabets had to choose one, and searching in the other found nobody. Now the profile shows the other spellings under the name, and the People page, the chart's search and the person picker find someone by any of them, in any letter case.
- **Dates are Day, Month and Year, and only the year is needed.** Birth, death, marriage, divorce and life-event dates used to be one box that expected `1924-05-17`, a shape nobody writes by hand. Now each date has a day box, a month list in your own language and a year box, and a year alone is still a whole answer. A day without its month, a month without its year, or the 31st of April is pointed out on the part to fix and stops the save, instead of being quietly saved as a different date.
- **Places are found as you type, and a found place goes on the map.** Birth and death each sit in their own panel of Date and Place. The place box still takes anything, a country, a parish, a village no map knows, but it now also offers the places the tree already uses, spelled the way they were written before, and towns from the server's own place list, so nothing typed leaves the house. Picking one saves its map pin with the words, and changing the words afterwards drops the pin, which named the old words. The arrow on the box lists every place the tree already has.
- **A gender chosen by mistake can be taken back.** Edit person offered only Female and Male, so once one was picked there was no way back to not knowing. **Unknown** is now the third choice.
- **A biography can be formatted.** **Bio / notes** has the same bold, italic, heading, list, quote and link buttons as a story's text, and the profile shows the biography formatted, with its line breaks kept, so biographies already written read as they did. A GEDCOM export leaves the formatting out, because other genealogy programs would show the marks as symbols, and keeps the words and line breaks.

## 4.8.1 — A place she names goes on the map

- **Naming a town in Review mode can put the photo on the map.** The place typed under **Where?** used to be words only: "Minsk, Belarus" showed in the viewer, but the photo stayed off the map and out of the Places filter, because those read the pin and nothing turned the words into one. Now matching towns are listed as she types, and picking one fills in the place and pins the photo, with **On the map:** and the full name shown on the card and a cross to leave the pin off. A photo that already has a location, from the camera or set by hand, is never moved. **Same as the last one** and the place buttons bring the previous photo's pin along with its words.
- **The towns come from your server, not the internet.** The list is the place list **Named places** under Maps already builds, so nothing she types leaves the house while she types, in her language or in English, and "…, Belarus" after a comma narrows it. For a village too small for that list, **Search online for "…"** asks OpenStreetMap, one question per press; it never searches as she types, which OpenStreetMap does not allow.

## 4.8.0 — See who is where in a photo

- **Show faces draws a box around everyone recognised in a photo.** Face recognition knew where each face was, but the viewer only listed names, so in a group photo there was no telling which one was Grandma. The face button in the viewer's top bar, or **Show faces** beside *People* in the details, now puts a box around each face with the name under it, and stays on for the next photos until turned off. With it off, resting the pointer on a person in *People* lights up just their face, and each person there now shows their face from this photo.
- **A face can be named where it is.** Click a box, type who it is, or choose **Not *name*** when recognition got it wrong. Only that face changes. Before, the only fixes worked on whole photos, so moving a stranger out of someone's group took that person out of the photo too, even when they really were in it. When the face belongs to a group nobody has named yet, a ticked box names the group's other photos as well, so one answer covers them all. A "faces not named yet" link under *People* points to the ones still waiting.
- **What you say about a face stays said.** A face someone named is never moved to another person when faces are regrouped, and a rescan hands the name to the new box over the same spot. Photos moved to another person from a person's page now stick the same way.

## 4.7.0 — Going through photos, redrawn

- **One at a time looks calmer: the photo on a card, each question on its own.** The questions used to run down one long column, with the date, the place, the people and a notes box all competing for the same space. Now each has a card with a line saying what kind of answer helps ("Share the date, or your best guess"), the photo sits framed beside them, and the buttons at the bottom say what they do: **Previous**, **Skip / I don't know** and **Save & Next**. **Same as the last one** is still there, beside the question it copies.
- **How sure the date is comes first.** **Exact**, **Approximate** or **Unknown** sits above the year, month and day, which now have labels. Before, **Exactly** and **About** came after the date and were easy to miss. A year chosen on its own still counts as approximate, unless Exact was pressed first.
- **Who is in it? is a search.** With a large family, every known person as a button made a wall of names. Now there is one box: typing narrows the list, a name nobody has yet is offered as **Add "…"**, and Enter takes the one match. The people most often photographed are shown as suggestions before anything is typed, and the people on the photo sit under the box with a cross to take them off.
- **Notes are written in the story editor.** **Add note** opens a dialog with the same bold, italic, heading, list, quote and link buttons a story has, so a memory can be more than one plain paragraph. The note shows formatted on the card and in the photo's viewer. **Speak instead** (dictation) moved into the dialog, **Use the last photo's note** copies the previous one, and closing with words typed asks first. **Add recording** opens the recorder as before, and now also takes a recording she already has, from a phone say.

## 4.6.2 — A story's photos belong to the story

- **The App files row no longer counts a story's photos as belonging to nothing.** It warned that some files there were used by nothing in the app, so only admins could see them, and it decided that by folder: anything outside the app's own folders counted. But a photo uploaded while writing a story is filed in a dated folder, so photos that are right there in a story were counted too, and the warning suggested moving them out. Whether a file is used is now decided by what actually uses it: a story, a slideshow, a voice note, music or the family tree, wherever the file sits. Who could see those photos was never affected; only the count and the advice were wrong.
- **Storage contents names what each file belongs to, wherever it is.** A photo from a story showed up under **Other files** with no owner beside it. It now shows the story it is in, and likewise a slideshow's photos and cards, and a family member's portrait and event photos, not only the files in the folders made for them.

## 4.6.1 — The Storage page stops holding up the server

- **Opening the Storage page no longer freezes the whole server.** To show how many thumbnails there are, the page counted every file in the thumbnail folder, and did it in a way that made the server wait until the count was done. On a small library that took no time; on a NAS, where that folder holds hundreds of thousands of files on spinning disks, it took seconds, and for those seconds nothing else answered: a click on the page seemed to do nothing, the app said the server was not responding, and then everything appeared at once. While a folder was being moved the page asked again every two seconds, so it happened over and over. The count now runs in the background without holding anything up, and the page shows the last count it has, reading **Counting files…** the very first time until the number is ready. The Storage contents page counts the same way.

## 4.6.0 — Storage made simple

- **System data: the one folder the app needs, chosen by you.** Storage used to be a page of rooms, each with its own three-way choice, and it was never clear which of them mattered. Now there is one required answer: **System data**, the folder that holds thumbnails, backups and metadata. You pick it (the app suggests the folder next to its database), the setup guide asks for it before the first library, and thumbnails and backups can each still move to a folder of their own, as a task that carries what is already there. When backups share a disk with the database, the page says so, since one failing disk would take both.
- **App storage is one switch.** The Photo Inbox, the library of what the family makes in the app, slideshow renders and kept maps always go together, so they are switched on together, off on a new install, **in system data** with one click or in a folder of your choosing. Free disk space shows where you choose. The four parts are listed with what each is for rather than switched one by one; a part that sits somewhere else offers **Move in**, and **Change** moves the whole of it to another folder as tasks. Switching off is refused, with the reason, while it would lose something: photos still waiting in the Inbox, files in App files, their items in the Recycle Bin, a scan or a render in progress. While it is off, recording, uploading, slideshow movies and kept maps say so and point an admin to the Storage page. Upgrading moves nothing: an install that used any of it has App storage switched on where things already are.
- **The Photo Inbox and App files are system libraries.** The app makes them, keeps their names, and leaves them off the Libraries page and out of the gallery's library filter. There is one Inbox now, and while it is empty members don't see it anywhere. The Recycle Bin's location moved to the Recycle Bin page, where it belongs.
- **The Inbox has reviewers instead of library access.** Admins always review. **Reviewers** on the Inbox's row names anyone else, a person, a group or everyone, as **Can add details** (dates, places, notes, people, voice notes) or **Can keep or discard** (all that, plus Keep, Discard and drop links). Nobody else sees anything of the Inbox. Whoever could see the Inbox before the update keeps it: its managers can keep or discard, and everyone else who had access can add details.
- **A file the app keeps is seen by whoever can see what it belongs to.** App files used to be one library with one access setting, so a recording made for a private story was visible to anyone who could open that library. Now a story recording is heard by whoever can see the story, a voice note by whoever can see its photo, a slideshow's movie by whoever can see the slideshow, and family-tree photos and uploaded music by every member; a file nothing owns is for admins only. There is nothing to set. If App files was an ordinary photo library before 4.6, its photos in folders the app did not make now belong to nothing and only admins see them: its row on the Storage page counts them and says to move their folders to another library.
- **Maps is one page of four cards.** Offline maps, Photo place names, Sign-in locations and Road routes each get a card with a switch, where the data comes from, how it gets here and the space it takes; switching on says what will be downloaded and where, switching off what it frees. The kept-maps limit is chosen on its card, from 100 MB to 2 GB. Sign-in locations can add an optional towns database by upload or link, with pointers to the free ones, and sign-in towns read in your language when place names are on. The gallery gained a **Places** view, towns grouped by country, and the setup guide a Maps step showing the same cards.
- **Fixes.** The viewer showed no town for a photo opened from a grid. Outgoing mail runs on nodemailer 10 and the interface on React 19.3.

## 4.5.0 — Photos know where they were taken

- **A photo with a location now knows the town it was taken in.** Until now a photo's location was a pin and a pair of coordinates: the viewer could show where on the map, but not what the place was called unless someone typed it in. Turn on **Named places** under Maps › Setup and the viewer shows "Verona, Veneto, Italy" where the place goes — in each person's own language, so the same photo reads **Минск** to a Russian reader and **Minsk** to an English one. What a person wrote about the place always comes first; the named place sits under it, since "the dacha" and the town it is near are both worth knowing.
- **A Places filter in the gallery.** With named places on, **Filter** gains a **Places** list — the towns your photos were taken in, most photographed first — so every photo from one trip or one town is a click away, where before the only location filter was "has a location" or "has none".
- **Worked out on your server; no location leaves the house.** Turning it on downloads the free GeoNames place list once (about 220 MB) and builds a 27 MB database from it in the background, which takes a few minutes; the Setup page and the Tasks page follow it. Every photo is named from that database, never by asking an online service where it was taken. The rules were checked against real places: standing in Times Square names Manhattan rather than the town across the river that happens to be nearer, a photo in a village is not credited to the city down the road, the Eiffel Tower is in **Paris** rather than one of its numbered districts, and a point far from any town — at sea, deep in a forest — gets no name rather than a wrong one.
- **A moved pin is named again at once, and names go when the database does.** Drag a photo's pin somewhere else and it takes the new place's name straight away, in the viewer and in the filter. **Update** on Maps › Data rebuilds from GeoNames' latest list while the names already shown stay put, and **Remove** deletes the database and every name with it — the photos' locations, and anything people typed as the place, are not touched.

## 4.4.0 — Maps that can stay at home

- **Maps are drawn afresh, and follow your theme and your language.** Every map in the app — the gallery's Map view, a photo's location, the place picker, story maps and routes, the Dashboard's sign-in locations — now comes from OpenFreeMap, drawn in the browser rather than delivered as ready-made pictures. The old pictures had one look and their place names painted in: a dark theme still got a bright map, and a Russian reader got whatever spelling the picture happened to carry. Now a dark theme gets a dark map, and switches the moment the theme does; place names follow the language of the interface — **Минск** in Russian, **Minsk** in English — falling back to the local name where no translation exists. Maps stay sharp at any size, and on a small map the credit folds away behind an ⓘ button instead of covering the picture. A browser that cannot draw these maps says so where the map would be.
- **Maps can now be kept on this server — and while they are, the map service no longer sees where you look.** Until now every map on every page asked the map service directly for the part of the world it was showing, so the service could follow which places were being looked at; on the Dashboard's Locations view, the map it drew outlined where this household signs in from. Turn on **Maps on this server** and every map comes through your server instead, is kept (up to 200 MB), and still draws when the internet is down for any place already seen. It is off until you turn it on — maps work exactly as before without it — and guests on a shared story see its maps the same way you do.
- **Maps have a place of their own in the control panel: Maps › Setup, Data and Routing.** **Setup** lists what the server keeps for maps and what each costs on disk, and walks you through turning things on: what to keep, where it goes, and fetching it. Turning something off asks first and says exactly what it will delete. **Data** holds the sign-in location databases, which used to be managed from the Locations view, and can now remove one. **Routing** is what used to be **Settings › Maps**; old links to it still work.
- **Sign-in locations are now something you switch on.** The country database is fetched only when you ask for it, from **Maps › Setup**. Until then the Locations map still draws, with a note saying what it is missing and a button that takes you there. Databases you already have are found and used as before.
- **Map data is a room on the Storage page.** Kept maps live in **Map data** inside App storage as soon as there is one, and move with the rest of App storage — as a task on the Tasks page — if you change where it lives. Nothing is moved or fetched on upgrade: with map caching off, the room is empty.

## 4.3.0 — A small backup that keeps what cannot come back

- **A minimal backup now carries the pictures nothing else can bring back.** It used to be the database and the two-factor key alone, on the reasoning that covers can always be made again — and most can: a photo's preview, a video's poster and every face the app has cut out are rendered from your own files, and a scan makes them afresh the moment one is missing. But a cover you uploaded or had the app fetch, a series cover, an author's portrait, a category tile, a family-tree portrait: those exist nowhere but the thumbnail store, and no amount of re-scanning brings them back — a restore from a minimal backup left them blank for good. Those pictures now travel in it, and nothing else does, so the small nightly backup stays small: on a library of forty books and two hundred photos it grew to 7 MB where the full one is 43 MB. A **full** backup is unchanged — it still takes the whole thumbnail store, rendered previews included, so a restore has nothing left to re-render.
- **Each kind of backup keeps its own number of copies.** One count covered all three before, which forced a choice nobody wants to make: keep a fortnight of the small nightly backups and you kept a fortnight of the big weekly ones too. The number now sits under the time in each backup's row on **Maintenance › Backup** — `Keep 14` beside the nightly minimal one, `Keep 2` beside the weekly full one — and each kind is pruned entirely on its own, so neither can push the other out. Quick database copies get a count of their own below the two rows; they have no schedule because nothing ever makes one on a timer. Whatever you had set is kept, and now applies to every kind separately. The automatic copies taken before an upgrade are still counted apart from all of it, and still keep their own newest two.
- **A backup file now says what it is, inside.** Until now the only way to tell a full backup from a minimal one was the file name — which is fine until you rename it, and no use at all now that both kinds carry pictures. Every backup archive carries a small `backup.json` naming its kind, what it holds and the version that wrote it, so a backup uploaded from your computer is filed correctly whatever it arrived called. Older backups still read the way they always did.
- The Backup page also gained the icon every other page in the control panel opens with.

## 4.2.3 — The map draws again

- **Maps showed “Access blocked” where the map should be.** A photo’s location in the Info panel, the gallery’s Map view, story maps and the place picker all drew a wall of refusal instead of streets. The app was asking OpenStreetMap for its map images without saying who was asking — it withholds that from every site it touches — and a request they cannot identify is answered with a picture of a refusal rather than an error, so nothing on the page looked broken. The app now names itself to the map service, and to nothing else: the map service is told only the address your library is served from, never which page you are on or what you were looking at. If a map still reads “Access blocked” after this update, reload the page once — your browser is showing the picture it saved earlier.

## 4.2.2 — Thumbnails say when they have nowhere to go

- **The Storage page says again when thumbnails have no folder.** When the page was rebuilt around App storage, the thumbnail folder became one row among six and quietly lost the warning it used to carry. On an install where nothing had been chosen for it the row simply read "Not set", exactly like the rooms that are meant to be left off — while **Add library** stayed disabled and nothing on the page explained why. The row now says a folder is needed before a library can be added, and the page no longer promises that every room is optional: thumbnails always need one.
- **A thumbnail folder that cannot be used now says so where it is set.** A path that turned out to be a file, or a folder the app may not write in, was only discovered at the next scan, as covers that never appeared. The Storage row names the problem in plain words as soon as the page is opened.
- **The setup guide says it too.** Its first step now tells you, while you are there, that thumbnails still have nowhere to go — or that the folder they were given cannot be used — instead of letting you find the next step locked and the reason on another page.

## 4.2.1 — Dates speak Russian too

- **With the interface in Russian, dates were still written in English** — "September 7, 2026" on the gallery's day headings, on the home feed, through the whole control panel. They followed the browser's language rather than the one you chose in the app. Every date, time and number in the app now follows your language setting and changes with it straight away: "7 сентября 2026 г.", "понедельник, 7 сент. 2026 г.", "02.09.2026". Country names on the sign-in map and the "3 days ago" wording in notes were English for the same reason, and now aren't. In English everything reads exactly as it did before.
- The app asked the server whether it was still reachable once for each part of the screen that shows the connection — two or more identical questions every six seconds, for as long as a tab stayed open, which on a wall display is weeks. It asks once now, and not at all while the tab is in the background; it checks the moment you come back to it.

## 4.2.0 — Things stay where you put them

- **Edits stop disappearing.** A dialog or field open while the page refreshed itself behind you could lose what you had typed, or briefly show the previous item's details under the new one. The metadata dialog, the photo review page, the story editor's chapter, block and overview panes, inline name fields, gallery tags, the scan-rule wizard and the slideshow title card all now keep what you are working on until you save or close it. On the review page a save in that moment could write the previous photo's date, place and people onto the one now on screen.
- **The app answers in the language you picked.** Switching between English and Russian left about fifty messages — save and load failures, "Cover updated", "Movie deleted", the browser tab's title, the dashboard map's labels — written in the language you just left, until a reload. They change with the setting now.
- **Fixed:** searching photo folders could show results for what you typed a moment ago, or put them back over the folder you had just returned to; Ebooks → Series and Audiobooks → Series shared one screen, so it kept the other type's libraries and *New series* could have created into the wrong one; a book switched to per-episode progress kept the old marks until a reload; liking a book from the catalog could be undone by the next refresh; a deleted voice note stayed in the player; the family tree's card menu drifted away from its card when the window was resized, and the zoom reading went stale.
- **Keyboard and screen readers.** The library, Browse, action and select menus now open on the current choice, move with the arrow keys, and close with Escape back on the button that opened them — as the sort menu already did. The reader's and player's toggles (chapters, bookmarks, speed, sleep, text options, themes) say whether they are on, and an armed sleep timer reads out its countdown.
- Four borders that were designed but never drew — around the control panel's search, its shortcut hint, the search box and the gallery map — now draw in each theme's own line colour.
- Under the hood: every one of the 128 effect-dependency warnings was worked through and the check now fails the build, so the class of bug behind most of the fixes above cannot come back quietly; six of React's stricter rules are on, including the one that caught the family tree measuring itself while drawing.

## 4.1.0 — Your years in photos, and one way for everything to work

- **Year in review is in the app.** Gallery → Memories now opens with *Your years in photos*: a card for each past year that has enough photos, which plays that year as a slideshow in the photo viewer, built from what you liked. **Create slideshow** under a card keeps the year as a slideshow of its own. Memories also appears in the side menu on days with no anniversaries, when there is a year to show.
- **Audiobooks and Ebooks now behave the same.** Both open sorted by *Recently added* and remember the sort you choose, both show the same empty state, refresh their counts after an upload or delete, and report a failed scan check. Someone who may delete but not edit can now select books to delete them. On a phone, **Download file** on an ebook downloaded nothing — it asked for an audio file — and now downloads the ebook.
- **Lighter and quieter.** The styles every page loads at start-up are a fifth smaller (the sign-in page included); a page's own styles now arrive with that page. On the server, eight background workers that each checked for work every two seconds are one: an idle server asks its database about 0.5 times a second instead of 12. Library scans reuse their prepared queries — a full audiobook scan runs about 40% faster and an ebook scan about three times faster.
- **Keyboard and screen readers.** The sort menu opens on the current choice, moves with the arrow keys and closes with Escape back on its button; tab rows on the book, person and family pages are real tabs; every button in the app now goes through the one shared button, so they behave alike.
- **Fixed:** a family chart for someone with three or more partners drew the third partner's badge and line across the second partner's card — a later partner is now joined by a bracket under the row; a book page for an ebook whose file is missing treated it as an audiobook, so adding it to a collection was refused; a half-recorded face box could be cropped from the wrong part of a photo for a person's picture; the Filter button could submit a form around it; the relative times ("5 min ago") now read the same everywhere they appear.
- Under the hood: each database migration is its own file (every existing install upgrades exactly as before), the release notes are data read at start-up, database rows are typed from the schema itself, and the image is amd64-only by stated decision (README).

## 4.0.0 — Beta

- isputnik.home is in **Beta** from this release, and says so beside the version on the About page, the sign-in screen and the menu. Beta means your data is looked after: the database migrates itself forward on every upgrade, backups can be scheduled, and an upgrade can be rolled back. Features are still moving. After each upgrade, Home shows once which releases arrived since you last looked, with a link to the full notes; a new account isn't shown this note.
- **Every upgrade now keeps the database as it was.** When a new version starts, before it changes anything, it saves a copy of the database to the backup folder as `…-pre-upgrade.sqlite`. It is listed on the Backup page like any database copy, the newest two are kept, and they never count against your own retention. The rewritten rollback guide (docs/rollback.md) walks through going back to the previous version with it. The copy a restore takes of the database it replaces now lands in the same backup folder, including App storage's Backups room, where it used to go missing.
- **The container behaves like a service.** The image has a health check (`/api/health`), so Docker and Unraid show whether the app is up. On stop or update it finishes what it is doing and closes the database instead of being cut off mid-task. An unexpected error now restarts the server cleanly instead of leaving it half-working. The compose file rotates logs, `LOG_LEVEL` quiets them, and `COOKIE_SECURE` defaults to `auto` everywhere. A new configuration reference (docs/configuration.md) lists every setting. Release images are published only when the full test suite passes, and each release gets a GitHub Release with these notes.
- **Faster where it is felt.** Sign-in, the Dashboard, the logs and the background job queue now use the database's indexes instead of reading whole tables. The installed app downloads about 1.9 MB on first visit instead of 4.4 MB, and the control panel loads one page at a time.
- **Dialogs behave.** Escape closes only the dialog on top — a confirmation inside an editor no longer closes the editor and loses what you typed. Focus stays inside the open dialog and returns where it was when it closes. Deleting a category and deleting a slideshow music track now ask first. Offline and download notices show over an open photo or book.
- **Fixed:** the audio player dropping back to normal speed at the start of each chapter while still showing the chosen speed; marking an ebook finished on a phone, which saved audiobook progress instead; Escape in Send to… also closing the photo viewer; a crash two guests could cause by opening the same unreadable photo on a share link at once; rate-limited, oversized and malformed requests reported as "Unexpected server error" instead of their real reason; the last English text on the first screens in Russian; release notes on the About page showing their asterisks and backticks instead of bold text and names.
- **Privacy:** a new scheduled job, **Prune the activity log**, deletes activity entries and sign-in attempts older than a year, the two places visitor addresses are kept. It is off by default, because the Dashboard's all-time figures read the same history. The Control panel guide explains what the app records about visitors, including guests on share links.
- Under the hood, ahead of the Beta: the largest server and web files are split into smaller ones, cross-type code no longer reaches into each media type, nearly 400 new tests cover security, uploads, share links, migrations and the shared dialogs, and ESLint now runs beside the type checker.

## 3.90.0 — The folder can take the room's name

- An install that made the App files room while it was called "Made in the app" keeps that folder, by design: 3.86.0 renamed the room and left every file where it was. The App files row on the Storage page now offers **Rename folder** for such a folder. A box shows the exact before and after, and the rename runs as the same verified storage move task a library move uses: one rename on the same disk, every file copied and checked across disks, with the library following its folder in the same step, so nothing is rescanned and every story, photo, recording and track keeps working. A library that was itself named "Made in the app" takes the new name with it; one you named yourself keeps its name. The Storage guide says so.

## 3.89.0 — Three kinds of backup, on the same schedule as everything else

- A backup is one of three kinds now, and the file name says which. **Full** is what it always was: the database, its two-factor key and every cover image, as one .zip. **Minimal** is the database and the key alone — the two things that cannot be recreated — in a .zip named `-minimal`, a fraction of the size. A **quick database copy** is the database file on its own, a plain .sqlite taken in seconds with no archive and no key, for the moment before trying something. Three buttons at the top of the Backup page make one now; Restore and Upload take all three, and an uploaded zip is filed by what it holds.
- The schedule is two scheduled jobs, one per zip kind, with the same choices as any other job: every day, every week on a weekday, every month on a day, at a time, with an on/off switch and the next run beside it. Both rows sit on the Backup page and on the Scheduled jobs page, where Run now works for them too. The old daily timer with its Include covers box is gone; an install that had it on wakes up with the matching job enabled at the same time of day. The setup guide's backup step is the full backup, daily.
- Keep newest counts each kind separately, so a nightly minimal backup never pushes the weekly full ones out. The Control panel guide describes the three kinds and shows the page.

## 3.88.0 — Renders take App storage

- With App storage set, the Renders room — slideshow movies while they render, and music waiting to move into the App files library — now lives in `Renders` under it from the start. It used to stay inside the thumbnail folder until someone found the row, which on most installs meant the small config volume. "Inside the thumbnail folder" is still offered on the row, and choosing it is recorded as a choice, so it sticks; without App storage the thumbnail folder remains where renders go, and Renders is never off.
- An install that already has App storage and never touched the Renders row carries its render buckets over on the first start after this update, as a storage move task with progress on the row and a line in the log. An install that switched the row already is left as it is.

## 3.87.1 — The Library link is back

- 3.87.0 hung Storage and the new Contents page off Library as a branch, which cost the control panel its Library link: a group with a branch turns into a fold-out of its branches, and Libraries, Categories and Tags had no way in. Storage contents is a plain tab beside Storage now, the Library link is back, and the whole row reads Libraries · Storage · Storage contents · Categories · Tags.

## 3.87.0 — What App storage holds

- Library → Storage has a **Contents** page beside it, and the two are one branch now. Storage says where each room is; Contents says what is in it. Every room gets a count and a size — from the app's own records for the bin and the two libraries, from the disk for thumbnails, renders and backups — plus the hidden folder where uploads wait, and a total.
- Under the rooms, the **App files** library is listed folder by folder and file by file, each with the thing it belongs to: the story a recording narrates, the photo a voice note sits on, the track a music file plays as, the slideshow a movie was rendered from, the person a family-tree photo is of, each a link where there is a page. A file nothing owns any more is marked an orphan, and Delete on it is the one thing the page removes: it goes to the Recycle Bin like any deleted file, and anything still owned is refused. Photos and videos that were uploaded into the library by hand are listed as Other files, with the way out: open their folder in the gallery and move it to another library.
- The Storage guide describes the page and shows it.

## 3.86.0 — App files, and a folder that can change library

- The "Made in the app" room is called **App files** now, on the Storage page, in the setup guide and in the guides. It holds story narration, voice notes, uploaded slideshow music, rendered movies and family-tree portraits — what the app keeps for itself, whoever made them — so the old name undersold it. New installs make an `App files` folder inside App storage; an install that already has a `Made in the app` folder keeps it, and its library is still read as using App storage, so nothing moves. "Renders and music" is plain **Renders**: once an App files library exists it holds no music.
- A folder can be moved to another gallery library. Open it in the Folders view with one library chosen and, as an administrator, choose **Move to another library**; the box says how many photos go and the exact folder they land in, keeping the same path inside the new library. The move runs as a task: one rename on the same disk, every file copied and checked across disks. The photos keep their ids, so every story, album, slideshow, tag, person and like that names them keeps working; their thumbnails and the folder locks inside come along, and a scan of the folder's new home re-reads it. Refused into a Photo Inbox or a read-only library, onto a folder that already exists there, or while either library is being scanned. This is the way to unmix a library: the family videos that landed in App files go to the family's gallery, a music folder left in a family library goes to App files.
- The Storage guide's pictures show the new names.

## 3.85.0 — Placed photos stay placed, and the replaced originals are seen

- A photo from a library inside App storage placed in a story, an album or a slideshow shows again. 3.84.1 kept such libraries out of the gallery's browsing, which was right, but stories, albums, slideshows and the viewer resolve the photos they name through the same scope, so every photo from a Made in the app library read "removed, or not in a library you can see" wherever it had been placed. The scope is two things now: what you can reach, unchanged from before, for anything that names a photo by id; and what the gallery browses on its own — the Timeline, folders, Memories, the year review, the map, People and the Home page's photo cards — which still leaves App storage libraries out unless you choose one in the library filter.
- The Recycle Bin page lists the replaced originals: the files Replace file set aside, the version a photo had before a better one went in over it. They are not bin items — no row, no retention date, nothing removed them — so until now they were invisible and only ever grew. For administrators the page shows each one with the photo it belonged to, its library, when it was set aside and its size, with Delete on each and Delete all, both confirmed, and notes one whose photo has since gone or that sits in a library's own .trash rather than the bin.

## 3.84.2 — The replaced originals move with the bin

- Moving the Recycle Bin now carries the originals that Replace file set aside, the "replaced" folder beside the bin, so the old location is left empty. Those files have no rows in the bin — the move went item by item and never looked at them, which is how an Unraid install found two dozen of them left behind after its move. The task now remembers where the bin was, carries each replaced photo's folder after the bin's items, checked like everything else, and removes the emptied folders; going back to each library's own .trash carries them there the same way. One that cannot be carried is listed by name with a Retry.
- An install that already moved its bin can move the old "replaced" folder by hand into the new bin, keeping its layout; nothing in the app points at those files.

## 3.84.1 — What the app keeps for itself stays out of the gallery

- Nothing inside App storage shows up in the gallery on its own any more. A gallery library that sits inside it — the Photo Inbox, or the Made in the app library with its story recordings, voice notes, family-tree uploads, rendered movies and music — is left out of the Timeline, Memories, the Home page, People, the map and every picker, the way an Inbox always was. What is in it stays reachable from the story, photo or tree that made it, and the library can still be chosen by name in the gallery's library filter, where it is labelled "(App storage)". Moving your nominated library into App storage now says so before you confirm.
- The Add library wizard no longer offers to make a gallery library a Photo Inbox. The Storage page's Photo Inbox row is where that choice is made — Use App storage makes one, A library of my own turns one of yours into it — and a library's Access tab still carries the switch for turning one back into an ordinary library.

## 3.84.0 — Every room moves the same way

- Moving a room of App storage — the Recycle Bin, thumbnails, renders and music, the Photo Inbox or the Made in the app library — is now one kind of task, the one the Recycle Bin move already was. It appears on the Tasks page as a Storage move with its progress and an estimate, it can be stopped there or from the room's row, it is timed, and a server restart picks it up where it was. The row on the Storage page shows "Moving… 14 of 230" while it runs and, afterwards, anything it could not carry with a Retry. The activity log records when a move starts and how it ended: how much it carried, how long it took, what failed.
- What keeps a move safe. On the same disk it is a rename: instant whatever the size. Across disks nothing is copied while you wait: the task copies one file at a time and checks each arrived whole, by size, before the original is removed; a file that does not check out stays where it was and is listed. A library keeps its old folder until the last file is across and verified, then switches in one step; stopping the move or a failure leaves it exactly where it was. One move runs at a time, never while a library is being scanned, and a scan waits for a move the same way.
- Switching the Photo Inbox to App storage when you already have an Inbox of your own moves that library there whole, photos waiting and all, and it stays the Inbox. Until now it made a second, empty Inbox beside the first, which left two Inbox libraries and the row pointing at the empty one. Made in the app does the same with the library you had nominated: it moves whole and stays nominated. The confirmation says how many photos come along, and nothing is rescanned.
- Changing the App storage folder itself carries each room the same way, one task per room, in order, with every check made before anything changes; the backups, a few files, are the one thing still moved at once. Backups do not move when their room is switched. The Storage guide has a new section on how a move runs.

## 3.83.2 — The book remembers where you left

- An audiobook left while it was playing forgot where you stopped: the position saved on leaving the page went out without the header the server checks on every change, so it was refused, and the book resumed from the last save made ten seconds earlier or at the last pause. That save now goes the same way as every other one and is sent before the page is torn down, so closing the tab, opening another book or going anywhere else in the app keeps the exact spot.

## 3.83.1 — Pictures of the Storage page

- The Storage guide under Help shows the page as it is now, with the gap above App storage, and has a new picture of the folder-change confirmation with its tick beside each room. The pictures of the Add container dialog, a room's chooser, a room's confirmation and the library picker are refreshed.

## 3.83.0 — App storage moves house

- The App storage folder can be changed while its rooms are in use. Until now Change and Clear were refused as soon as any room kept files in the folder, and each room had to be moved out from its own row first. Now the confirmation lists the rooms that use the folder, each with a tick: a ticked room is carried to the new folder, an unticked one stays where it is and leaves App storage. The line under each room says what its choice means. Clear takes the stay-behind path for every room.
- What carrying a room means depends on the room. The Photo Inbox and the Made in the app library move as whole folders and the library follows its folder, so nothing is rescanned and what is waiting for review keeps waiting; left behind, the library stays as a library of your own, still the Inbox or still nominated. Renders and music and the backups are moved at once, and since they have no place of their own, left behind they go back inside the thumbnail folder and to the backup folder. The Recycle Bin and the thumbnails are carried by the same background moves their rows use, with the progress on the row; left behind, each keeps its old folder as its own place.
- A change that cannot be made is refused whole and says why: the new folder already holds a room's folder, a library room is being scanned, or a bin or thumbnail move is still running. Whatever had already moved is put back. The Storage guide describes the choice.
- On the Storage page there is now a gap between the containers table and the App storage block.

## 3.82.2 — The same player for a guest

- Narration on a story opened at a share link now plays in the same card the family sees: the recording's waveform, the position moving across it, play or pause, the name and the time. Until now a guest got the browser's own audio control there, which looked like nothing else on the page and showed no picture of the recording. Nothing else about the link changes: the recording still streams through the link's own route, nothing is fetched until it is pressed, and guests still cannot add narration.

## 3.82.1 — The bars are plain again

- The chapter ticks added to the audiobook player's bars in 3.82.0 are gone again. They marked every chapter start on the file bar and the whole-book bar, which on a book of many tracks is a fence of marks that says nothing the chapter list does not. The bars are as they were, and the chapter list remains the way between chapters.

## 3.82.0 — One recorder, one player

- Adding narration to a story now opens the same recording dialog a photo's recordings use: one big button starts and stops, the waveform shows the microphone is hearing you, and the take plays back before it is saved, with Record again and Discard beside Save. Upload a recording is still there for one you already have, and it plays back the same way before it is saved. Before, stopping a story recording saved it at once with no way to hear it first. Narration may run to fifteen minutes; a photo's recording to five.
- Narration in a story plays in the same card as a photo's recordings: the recording's waveform, read from the file itself, with the position moving across it, play or pause, and the time. A story with several narrations fetches nothing until one is pressed. The waveform strip paints its own dark ground, so it reads on a light page as well as in the viewer.
- The audiobook player marks the chapters on its bars. A small tick at each chapter start sits on the file bar, and on the whole-book bar underneath it, so the book's shape is visible without opening the chapter list; the current chapter's tick is gold, hovering names the chapter, and pressing a tick goes there. Books with more than eighty chapters keep the list as the way in.
- Where recordings are kept has not changed: story narration and photo recordings both land in the Made in the app library, each in its own folder.

## 3.81.1 — Pictures of the viewer

- The Gallery guide under Help now describes the viewer's three tabs and shows the viewer with its Details tab open, and has a section on recordings with a picture of the New recording dialog. The Review mode picture in the Photo Inbox guide is refreshed.

## 3.81.0 — A photo's details, in three tabs

- The panel beside a photo in the lightbox is rebuilt as three tabs. **Details** is what the family knows: the date with how exact it is, the place, the people and tags as chips with a round plus, the description with who noted it, the recordings, and the notes people leave under the photo. **Map** is where it was taken, with the pin and a search box for marking or moving it. **File** is what the camera and the disk know: type, dimensions, size, camera, when it was added, the folder and library, with Rotate and Replace file underneath. The old panel put the file facts between the human ones and used the word "notes" for three different things.
- The panel is wider, runs the full height of the screen, and on a phone opens as a sheet from the bottom over the photo. The bar above the photo reads "3 / 12", then the name, and carries Favorite, Add to album, Download, Send to and Details; Add to collection, rotate, replace and delete sit under the ⋮ menu, so delete is no longer one slip from Download. Tags can be removed one at a time from their chips.
- Voice notes are called **Recordings** now, so the word notes means one thing on the panel: the conversation at the bottom, whose box says "Say something about this photo" rather than reading as a second description.
- Recording a voice memory happens in its own dialog, with the photo in its corner. One big button starts and stops; the waveform behind it is drawn from the microphone, so silence looks like silence, and the five-minute limit is printed beside the clock. Stopping no longer saves at once: the dialog plays the take back first, with Record again and Discard beside Save, and asks before a take is thrown away. The microphone is asked for when Record is pressed, and a refusal is explained in the dialog.
- Under the Recordings heading, each recording is a line with a play button, who made it, how long it is and when, and a menu with Download and Remove. One player serves them all: pressing a recording loads it into the player above the list, which shows the recording's waveform, read from the file itself, with the position moving across it, and starting another pauses the first. Dialogs opened from inside the lightbox now take its dark colours whatever the app theme is, instead of appearing as a light card over the dark stage.

## 3.80.1 — A picture of the library picker

- The Storage guide under Help shows the chooser with **A library of my own** picked and the list of gallery libraries under it. The Email settings picture is refreshed so its tab row no longer shows the retired Gallery tab.

## 3.80.0 — One place for the app's storage

- Settings → Gallery is gone. The two things it did are now the **A library of my own** option on the Storage page's Made in the app and Photo Inbox rows: pick one of your gallery libraries for what the family makes in the app, or turn one of them into the Photo Inbox, each behind the same confirmation as every other change there. The library's own Access tab still has the Inbox switch. Every message that used to send you to Settings → Gallery, in the family tree, the stories settings and the app's own errors, now points at Library → Storage.
- On the Storage page, Digital Library containers come first, above App storage, since everything below them lives inside a container. The Photo Inbox row no longer carries an Open link; the Inbox is opened from the gallery as before.
- The Storage guide follows the page's new order, and the control panel, Photo Inbox, stories and family tree guides no longer describe the retired page.

## 3.79.1 — Pictures of the rooms

- The Storage guide under Help now shows a room's chooser and the confirmation box that names the folder before anything moves, and the first-run guide shows the setup guide's Storage step and its Made in the app step. The pictures of the configured Storage page and of Settings → Gallery are refreshed to match the current wording.
- In the setup guide's Made in the app step, the field under each heading is labelled "Library" rather than repeating the heading.

## 3.79.0 — Music in the library

- Slideshow music is library content now. With a Made in the app library set, an uploaded track lands in its **Slideshow music** folder as an ordinary audio asset: visible in the gallery, shareable, and backed up with everything else. Slideshows keep playing the tracks they had. Deleting a track sends the audio to the Recycle Bin; deleting the audio from the gallery removes the track, and a slideshow that used it goes silent. Music uploaded before that library existed moves itself across shortly after the server starts, and the Storage page's Renders row counts only what is still waiting.
- Changing the thumbnail folder on Library → Storage now carries everything already there across in the background, one library's folder at a time, and the row shows the progress with a way to cancel. New thumbnails go to the new folder at once; until a folder has been carried over, its covers are missing. A restart picks the move up where it left off. Before, the new folder was left to the next scan to refill.
- Recordings and music wait inside App storage while they upload, in a hidden staging folder, rather than in the system's temp folder, so a long recording cannot fill a small root partition.

## 3.78.0 — Asked once, at the start

- The setup guide the first administrator sees now asks for App storage right after the first container: one folder, chosen from the picker and confirmed with the exact path, and the guide says which rooms are kept there. Thumbnails, renders and the Recycle Bin follow it on a fresh install. Under it, **Or choose the thumbnail folder on your own** keeps the old answer for thumbnails on a separate disk.
- The guide's Recycle Bin step shows when the bin is already inside App storage, and offers **Use App storage** behind a confirmation when it is not. Browse and Clear work as before.
- A new guide step, **Made in the app**, makes the library for what the family makes in the app and the Photo Inbox inside App storage, one confirmed click each. Neither is required, and both can be made later from Library → Storage or chosen from libraries of your own under Settings → Gallery.
- Narration recorded before recordings lived in the gallery now moves into the Made in the app library by itself, shortly after the server starts and every six hours after that, once such a library is set. Settings → Stories no longer has the button for it; it says how many older recordings are still waiting.

## 3.77.0 — One folder for the app's own things

- Library → Storage begins with **App storage**: one optional folder, inside a container, that the app may keep its own things in. Under it, one row per room says where that room is right now: the Recycle Bin, the Photo Inbox, the Made in the app library, thumbnails, renders and music, and backups. Each room is its own choice, made from its own row: use App storage, keep a place of its own, or stay off. Choosing the folder records it and changes nothing else; an install that already had these set reads exactly as it did.
- Every change on that page is confirmed first. Picking an option opens a box that names the room, shows the exact folder it will use from now on, says what moves and what does not, and offers Cancel or a verb. Nothing happens until the verb is pressed. Once a room keeps files in App storage the folder itself is locked, and the page says which rooms to move out or turn off first.
- The Recycle Bin's location can be changed while the bin holds items. The change moves what is in the bin to the new place in the background, one item at a time, and the row shows the progress with a way to cancel. Every item remembers where its own files are, so restoring and emptying keep working while that runs, and a restart picks the move up where it left off. Before, the location could only change while the bin was empty.
- Uploaded slideshow music, finished slideshow movies and older story recordings can have a folder of their own under App storage instead of living inside the thumbnail folder. Switching that room carries the files across; so does changing the thumbnail folder, since they follow it otherwise.
- A Photo Inbox, or the Made in the app library, can be made inside App storage in one confirmed click from its row. Turning either off leaves the library in place with its files; the Inbox refuses while photos are still waiting in it, so nothing lands on the Timeline unreviewed.
- The Storage guide is rewritten around the rooms, and the control panel, first run and Photo Inbox guides gained a line each.

## 3.76.2 — A cleaner clean

- Starting a recipe from a link cleans the page's text before it lands in the story. That cleaning removed tags first and decoded HTML entities second, so a tag a site had written in encoded form came out as a tag rather than as nothing. It now removes tags until none are left, both before and after decoding. A stray "<" that is not a tag, like "cook at <200°C", is kept. Story text is shown as text, not as HTML, so nothing ran; the cleaner simply was not doing what it said.

## 3.76.1 — Pictures in the guides

- The guides under Help now show the screens added this week: Review mode with its four questions, the For you page, Settings → Gallery, the Ask someone dialog, and Send to with Ask what they remember ticked. The Home page picture is refreshed to show the waiting rows in place of the old pinned cards.

## 3.76.0 — Say it instead

- Going through photos one at a time, the notes box now has **Speak instead**: the tablet's own dictation, where the browser has it (Chrome on Android, Safari on an iPad). What she says lands in the box as text, sentence by sentence, in the language the app is set to. Nothing but the words is kept, and nothing passes through the server.
- Under it, **Record a voice note** keeps her voice on the photo itself. Press once to start, once to stop, up to five minutes, and the recording sits under the notes with a play button, who recorded it and how long it is. The lightbox shows the same recordings under **Voice notes**, and anyone who can write on the photo can add one there too. Whoever can see the photo can hear them, and removing one sends it to the Recycle Bin.
- A voice note is an ordinary audio file in the **Made in the app** library, under a new `Voice notes` folder by year and named after the photo, so it is backed up like everything else and shows in the gallery. The person answering never needs access to that library: the recording plays through the photo. Recording needs the microphone, which browsers allow only over https or on the server itself.

## 3.75.1 — The next row moves up

- Deciding a row at the top of the Home page — Not now on a delivery, Like or Not now on something sent to you — now brings the next thing waiting up into its place and keeps the "See all" count right, instead of leaving a gap until the page was reloaded. The feed underneath stays where it was.

## 3.75.0 — Ask someone, from anywhere

- **Ask someone** now starts from a selection or a folder, not only from an album. Tick photos on the Timeline, or open a folder under Folders, and press it: the photos become an album — named by you, listed under Albums like any other — and Send to opens on it with **Ask what they remember** already ticked. The same dialog offers **Go through them myself**, which opens the one-at-a-time screen over that album for you without sending anything. A folder takes its subfolders with it, in date order, up to five hundred photos.
- A delivery row on For you and on the Home page has a **Not now**. It hides that delivery until more photos arrive in it, at which point it comes back as new; the Inbox page still shows it throughout. Four boxes waiting on the owner's Home page with nowhere to go was the reason.
- Not now on a delivery is remembered per person, so one member setting a box aside does not hide it from the other.

## 3.74.0 — For you

- Everything waiting on you is now one list, **For you**, in the menu with your name on it. It took the place of Shared with me, whose old addresses still land there. Each row is one thing somebody put in front of you with the one button it wants: a book or photo someone sent (Like, Not now), a question about an album (Add what you know), or a delivery into a Photo Inbox you look after (Review, or Add what you know if that is all you were asked). A row leaves the list when you act on it. Below the list, what you can open is exactly what Shared with me showed.
- A delivery says who it came from. Photos that arrived through a drop link read "Cousin Anna sent 12 photos through your link"; a scan or an upload says how many arrived and where. Once someone has started going through them the row says "5 of 38 noted". For a person who can only write on the photos the row is done when every one is noted; for whoever can Keep it waits until the Inbox is empty.
- The dot on your Profile button now means "there is something on For you you have not looked at", deliveries included, and it still never turns into a number. Opening the page clears it; a delivery that grows after you looked lights it again.
- The Home page stopped being a second inbox. The pinned cards and the Photo Inbox strip are gone from the feed; the first three rows of For you sit above it with a link to the rest, so a normal day's worth is decided right there and the feed underneath is news again.

## 3.73.0 — Ask what they remember

- An album can now be sent as a question. On the compose step of **Send to**, tick **Ask what they remember** and the card the other person gets — "Sergey asks what you remember about these photos" — carries an **Add what you know** button that opens the album's photos one at a time, the same screen the Photo Inbox uses: when, where, who is in it, and anything they remember. Reaching the end clears the card by itself.
- Answering means writing on the photos, so sending with the question hands over that right for the album's photos and nothing else: not the rest of the library, and never more than the sender could do themselves. Only the album's creator or an administrator can ask. A later plain send of the same album leaves the right in place.
- Review mode over an album walks the photos nobody has gone through first, then in the album's own order, and says "Viewing only" over an album that was merely sent rather than asked about.

## 3.72.0 — One library for what the app makes

- Three settings became one. Story narration, photos uploaded from the family tree and rendered slideshow movies each used to ask an admin, in a different place, which gallery library they should land in — the same question three times. There is now a single **Made in the app** library, chosen once under Control panel → Settings → Gallery, and each of the three writes into its own folder inside it: `Story recordings`, `Family tree`, `Slideshow movies`. Whichever of the old settings you had is carried over, recordings first; the Stories page and the family tree's settings now simply say where their files go and point you to the one place to change it. A slideshow can still be aimed at a different library on its own — the shared library is what its dialog starts on.
- A Photo Inbox is set up in one step from the same page: a name and a storage container, and the folder, the library with the Inbox switch on and its first scan are made together. The switch on a library's Access tab still works for a second Inbox or for turning an existing library into one. The page also lists the Inboxes you already have.
- The Photo Inbox cannot be chosen as the Made in the app library, on purpose: it holds what is not part of the collection yet, and everything the app makes counts the moment it exists.

## 3.71.0 — Ask someone what they know

- The Photo Inbox has a second screen, for the person who knows when the prints were taken and is not the one at the scanner. **Review mode** shows one photo large with four questions beside it — when, where, who is in it, and anything you remember — and Previous, Next and *I don't know* under them. There is no Save button: Next saves. A year is picked from a list with the decades as headings, a month and a day only if she knows them, and *Exactly* or *About*. Places she has already written in that box come back as buttons, the people the library knows are buttons too, and **Same as the last one** copies the previous photo's answer, which on a box from one summer is the button she presses most. At the end: "You went through all of them." It is in English and Russian, and built for a tablet.
- Giving someone that screen is one grant: an ordinary member account, then **Contributor** on the Inbox library. A contributor can write on the photos but cannot Keep or Discard, so she answers without being able to move anything. Her Home page shows one card — how many photos want her notes — with **Add what you know** on it, and the card goes away when she has been through the box. Whoever can Keep sees the same screen as **One at a time** on the Inbox page, and each delivery chip there reads "12/38" as she goes; a photo's Info panel says who noted it.
- A photo's date can now be as rough as it really is. The Date dialog on a selection, and the pencil on a date in the Info panel, ask *how exact* — exact time, day, month, year or decade — and whether it is *about*. Such a date reads "around 1962" wherever dates are shown, heads its own group on the Timeline instead of pretending to be New Year's Day, and Keep files it under the year alone in the dated layout, or the month, never under a day nobody named. A shift by an offset makes a date exact again, since that is a clock correction.
- A photo also has a **Place** now, in words — "the dacha in Ratomka" — beside the pin on the map. It is shown in preference to the map's own label when both exist, and a photo with a place and no pin simply is not on the map, as before.
- Tagging a person in a photo that was still in the Inbox answered with nothing, because the reply was looked up through the browsing scope an Inbox is deliberately left out of. The tag itself always landed; the screen just could not show it. Fixed, found while walking a photo through Review mode.

## 3.70.2 — Passkeys, new parts underneath

- The passkey machinery moved up a major version — both halves of it, the part running in your browser and the part on the server, which have to travel together. Nothing about signing in changes and every passkey already registered keeps working: before this went out, a real sign-in signature was put through both the old version and the new one to be sure they agree, and that they still turn away a signature that has been tampered with.
- One thing the new version wanted to do has been turned off on purpose. It offers your devices a brand-new kind of signature first — a post-quantum one, built to stay out of reach of computers that don't exist yet — but the code that checks such a signature is still marked experimental in the runtime this app is built on. A passkey is a way back into your account, and it shouldn't rest on something that could change or be withdrawn underneath it: a key that can no longer be checked is a key that has stopped working, leaving your password and authenticator code as the only way back in. No device you can buy today offers that signature anyway, so waiting costs nothing. Passkeys keep the three long-established signatures they have always used, and there is now a test that says so out loud, so a future update can't quietly change what your devices are offered.

## 3.70.1 — A thumbnail that would not update

- On Windows, a photo could get stuck with an out-of-date thumbnail. The image library holds on to files it has read, and on that system a held file cannot be written to — so once anything had looked at a picture (the Photo Inbox's copy check reads them to compare), the next scan could not replace its thumbnail and quietly kept the old one. Nothing said so. The same lock left files behind that a library delete or a thumbnail sweep meant to remove. The app no longer asks the image library to hold anything: it decodes each file once and lets go.

## 3.70.0 — Keep knows your folders, and a scan survives a bad file

- Keep now asks where in two ways. **Create new folder** takes a name you type, or the dated folders uploads use. **Use existing folder** lists the folders that library already has — searchable, with a photo count each and the library root at the top — so a box of prints can join the ones you scanned last month without anyone having to remember what that folder was called.
- A library scan no longer dies on a file it cannot read. A photo's two thumbnails — the small one for the grid, the large one for the lightbox — were made at the same moment, and when the file turned out not to be readable (a copy that was interrupted, a download that stopped short, a cover inside a book that isn't really a picture) the two failures collided inside the image library and took the whole scan process down with them: no error, no line in the log, gone mid-scan. They are made one after the other now, which takes the same time to the millisecond. Audiobook and ebook covers were made the same way and are fixed with it.
- The Photo Inbox's copy check finds more of the prints you scanned twice. It was asking for 90% of the picture to agree, which two passes of the same photograph on two machines don't always reach — one measured pair sits at 87%, the difference being sharpening, grain and a few percent of framing. It now asks for 85%, and leans on a second question to keep two ordinary photographs apart: same camera, same size, taken moments apart is two exposures, whatever they look like.
- The Photo Inbox guide shows the Keep dialog again, both tabs of it. The script that regenerates those pictures had been quietly capturing the page behind the dialog.

## 3.69.2 — Every dropdown, then

- The last of the dropdowns — the ones on pages rather than in dialogs — are the same control as all the others: a book’s category and the series it joins, the library a new narrator or series belongs to, a category’s icon, how an audiobook library tracks progress, where stories keep their pictures, the collection a story sits in, what language the quote of the day speaks, and the quote editor’s visibility, speaker and language. Where the question names a kind of thing it now wears the glyph for it, and the quote editor’s dropdowns sit on the same paper as the boxes around them instead of being three pixels taller.
- What stays a plain dropdown is what was never one of these: the coloured chips in the scan-layout editor, the access rows that already carry their own icon and explanation, and the role picker with the colour dot beside it.

## 3.69.1 — The small dropdowns too

- The little dropdowns that sit in a row of controls — the unit and direction on Set date taken, the size unit on a library’s upload settings, a scheduled job’s frequency and the day it lands on, which two copies the duplicate viewer is comparing, the photo picker’s library, the Inbox switcher, merge and move on the People page, a story stop’s travel mode, the provider on a metadata lookup, a tag list’s sort — are now the same control as the dropdown in a dialog, at toolbar size. Each of those rows used to name its own height and padding and no two agreed, so a row of three controls could show three different sizes; on Set date taken the amount box was nine pixels shorter than the two dropdowns beside it.

## 3.69.0 — One dropdown, everywhere

- Every dropdown in a dialog is now the same control. They had drifted: some carried a little icon drawn on top of the box by hand, some stood a couple of pixels taller than the field beside them, and the Keep dialog’s had grown into a giant circle. There is one of them now — the same label, the same edge, the same focus ring, the same height as the text field next to it — and where the question names a kind of thing, it wears the glyph for it: a library, a stretch of time, a person, a branch of the family tree, a drive. Twenty-odd dialogs changed, among them Keep, Upload, Drop links, Share, Send to, Create user, Add member, the family tree’s dialogs, the duplicate-cleanup wizard and the sign-ins filter.
- The Keep dialog reads as a choice again. Its two placements — into a folder you name, or into dated folders — are cards with their own icons, the folder box belongs to the choice above it rather than floating between the two, and the box says it suggests the folders the library already has as you type.

## 3.68.0 — The Inbox knows a print scanned twice

- The Photo Inbox check now finds the same print scanned twice. It used to match on a fingerprint alone, which reads a photo as a tiny grid of light and dark — right for a file re-saved or re-encoded, and useless for a print laid on the glass by hand: framed a few percent differently each time and graded to each scanner’s own taste, two scans of one photograph look unrelated to it. So where the fingerprints are close without being equal, the two pictures themselves are now compared, brightness and contrast set aside, over a few crops and the four rotations. A match arrives on the Duplicate cleanup page as “Looks the same”, paired with the library’s copy and offering Replace — which is the one you want when the new scan is the better one. A photograph re-cropped hard, or edited past recognition, is still beyond it.
- A check re-run for a new delivery reads the libraries there are now, rather than the ones there were when it first ran. A Photo Inbox keeps ONE check and re-runs it as photos arrive, and its list of libraries was fixed the day it was created — so a library added later was invisible to it for ever, and a photo whose twin lived there was reported as new.
- The Keep dialog’s two placement choices — into a folder, or by date taken — are option cards like every other choice in the app, instead of an oversized radio button floating in its own column, and the folder name now sits under the choice it belongs to. The same fault made the radios on a library’s Upload settings four times their proper size; they are right again too.

## 3.67.0 — The Photo Inbox

- A gallery library can be a Photo Inbox: a holding place for photos that are not part of the collection yet — a box of prints being re-scanned, a batch a relative handed over. Turn the switch on in the library’s settings (Access tab) and nothing that lands there appears in the Timeline, Memories, the Home page, People or the pickers until someone decides it stays; face recognition waits too. The Inbox page groups what arrived by delivery and offers two verbs. Keep moves photos into a real library — into a folder you name, with suggestions from the folders it already has, or the dated layout uploads use — and tags, likes and edits travel with them. Discard sends them to the Recycle Bin on the cleanup’s shorter clock. A card on the Home page shows while an Inbox has photos waiting, and an empty Inbox is a finished review.
- After a scan or an upload the Inbox is checked against the rest of the library on its own: identical files and near-identical ones, the way Duplicate cleanup finds them, with an incoming scan also matched turned on its side so a print fed in sideways still finds its upright twin. Only the Inbox’s photos are candidates — the library is never compared with itself — and the library’s copy is always the one kept. The Inbox page says how many photos look like copies; the Duplicate cleanup page pairs each with the library’s copy and offers Replace, where the new scan takes the library item’s place and every album, story, tag and person pointing at it stays put, or Discard incoming. Replace larger does every set whose new copy has more pixels in both directions at once, and the cleanup wizard’s second step carries the Photo Inbox check as a third choice.
- A relative without an account can fill an Inbox through a drop link. Drop link on the Inbox page mints one with a label, an expiry, a cap on how many files and how much in total it may receive, and one delivery only where that fits; the address is shown once. They open it, see your label and what they may send, pick their photos, and get “Received 37 photos” back — nothing more. What arrives waits in the Inbox marked with a link icon, and the copy check runs on it as usual. Links out are listed in the same dialog and under Shared links on your profile, and any of them can be taken back at once. The guide on exposing your library to the internet says how to hand one out.

## 3.66.1 — The New story dialog, pictured

- The Stories guide now shows the New story dialog itself — the five kinds across the top, the front page being named, and the card underneath asking what a recipe needs: when and where, how many it serves, how long it takes, and the link it can start from.

## 3.66.0 — Recipes

- A recipe is a kind of story now. Choose Recipe when starting one and it opens on three chapters already named — Ingredients, Method, Notes — each with an empty paragraph waiting, and asks when and where like a memory does. Everything a story can hold works in it: a photo of the dish for the cover, a Person block for the cook so the recipe shows on their family tree page, a recording of them explaining it. A collection is a cookbook, and a guest link hands one recipe to a relative without an account. Recipes have their own entry under Kinds on the Stories page.
- Two facts sit on a recipe’s front page beside its date and place: how many it serves and how long it takes, shown as “Serves 4–6 · 1 h 10 min”. Serves is words rather than a number — “one big pot”, “Makes 12” — because it is there to be read, never recalculated. Both are asked for when the recipe starts and can be changed in the editor’s Story details card; any story may carry them.
- Most recipes start life on a website, so a recipe can start from a link. Paste the page’s address into From a link and press Read the page: the title, summary, serves, time, ingredients and steps are filled in, with the source linked at the end of Notes, and the story is created with its chapters already written. The app reads only that page’s text — never its pictures — and keeps nothing except what lands in the story; a page with no recipe data simply says so. Most recipe sites work. An admin can switch this off under Settings → Stories if they would rather the app never visited other sites on a member’s behalf.
- Deliberately not included: an ingredient database, scaling to eight servings, a shopping list. That is what a kitchen app is for; this is where the family’s recipe is kept safe, in its own words.

## 3.65.4 — And the last guide too

- Sharing with family and the Recycle Bin have pictures now, which were the last two guides without them — so every one of the nineteen is illustrated. Sharing shows both halves of the Send-to dialog: the list of people in the house to pick from, and the guest-link side with its expiry, its label and the warning that a link is shown once and never again. The Recycle Bin shows what a deleted item keeps — where it came from, who removed it, and the date it goes for good.

## 3.65.3 — A picture on almost every page

- A book's description reads as prose again. Every book that came from a well-made EPUB was showing its description as markup — literally “<p>Everyone's familiar with <a href=…>Lewis Carroll</a>'s famous children's classic” — because the file is allowed to keep HTML in that field and nothing was taking it back out. Twenty-four of the twenty-five books on the demo shelf were affected, so if your library came from Standard Ebooks or a similar source, most of it was. Rescan an ebook library and its descriptions come back as sentences.
- The help guides went from fifteen screenshots to forty-one, and from nine illustrated guides to eighteen of the nineteen. New ones cover the parts hardest to describe in words: a duplicate-cleanup card with the copy it proposes to keep and why, a person's profile in the family tree, a book's editions, the Add-block dialog and the map picker in the story editor, the People and Map views of the gallery, albums and slideshows, the Quotes page and the members, groups and invite pages. Sharing with family is the one guide still without pictures; its main screen is a list of the people in your house, which a screenshot of a one-person server cannot show honestly.

## 3.65.2 — A book in two parts is one book

- An audiobook whose files sit in subfolders named for its parts — Part 1 and Part 2, Часть 1 and Часть 2, Disc 3, CD1, also as a suffix such as “Три товарища (Часть_1)” — is now one book, with the tracks of each part in order. Until now only folders called cd, disc or disk were folded into the book above them, so the other spellings produced two entries for one title. A part folder that sits directly in the library folder is left as its own book, so a flat library of “… Part 1”, “… Part 2” folders is not swept into one.
- A narrator tagged as “Читает: …”, “Narrated by …” or “Read by …” is filed as the narrator whichever tag it was put in. Some rips carry the reader in the album-artist tag with that prefix and the writer in the composer tag; the scanner used to take the first for an author and the second for a narrator, which put them exactly the wrong way round.

## 3.65.1 — A tapped photo opens

- On a story opened through a guest link, tapping a photo now opens it in the same full-screen viewer the shared photo sets have — title and Download at the top, a close button, arrows to walk every photo in the story, and the keyboard's Escape and arrow keys. Until now the story page had a viewer of its own with no styling behind it, so a tapped photo simply appeared at the foot of the page beside a download link, and the story's own photos under it looked like a strip of thumbnails that did nothing.

## 3.65.0 — A story is news when it is published

- A story's card on the home page is now dated from the day it was published, not from the day its draft was started. A story written over three weeks and published today used to arrive on the page three weeks old, already ranked far down or off it altogether; now it is today's news. Stories published before this release keep the date they had, so nothing old turns up as new.
- Adding a chapter to a story the house has already read is news as well. The home page now says so — "Dad added Day 4 to Alps in summer", in the story's own word for a chapter, opening on that chapter — while an ordinary edit, a fixed typo or a swapped photo, never surfaces anything. A chapter added while the story was still a draft says nothing either; the publish does.
- Both story cards are shown to the person who made them too, the one exception to the home page's rule of not reporting your own doings: publishing is a small occasion, and the author's story sits on their own front page the way it sits on everyone else's.
- A chapter page no longer repeats its photos once the story ends. The strip of every photo the chapter had just shown — Photos from Day 3 · 12 shots — sat under the blocks in the app and on a guest link, so the page read as if it had finished and then started again. It is gone from both; the photos are the chapter's blocks, and tapping one still walks the whole set.

## 3.64.1 — A checkbox back where it belongs

- In a story's Send dialog, the Share link form's option to let guests open whole albums had been squeezed into a sliver beside the fields, its label running down the edge of the dialog one letter per line and pushing the Create link button onto a row of its own. It now sits on a line of its own under the fields, with its explanation beneath it, and the button is back beside the fields where it was.

## 3.64.0 — A handful of photos at once

- A story can take several photos in one go without making an album of them. Add block now offers Photos beside Photo: tick the ones you want in the gallery picker and they land together, in the order you chose them, right where you asked — laid out side by side on the page the way consecutive photos always have been. Each is still a block of its own afterwards, with its own caption, and can be moved or removed alone. Until now the only ways to put five photos on a page were five trips through the picker or an album, which is a different thing: an album is a set that lives in the gallery, and a run of photos in a story is just the story.

## 3.63.0 — Room to plan the trip

- The map dialog in a story has been laid out again. The search box and the list of stops sit in a column on the left and the map fills the right, so a long itinerary no longer pushes the map off the bottom of the dialog, and the results of a search appear right under the box instead of sliding out of sight beneath the map. Each stop is now a card of its own — its number, its name, and how you got there — with a Clear map button in the corner for starting the route over.
- Under the map, a route summary says how many stops there are and roughly how far the journey is as the crow flies. It is a planning figure — the real roads are drawn when you save — and it is worded as one.
- A video can be put in a story as easily as a photo. Add block now offers Video beside Photo, and its picker lists only your videos, so there is no hunting for a clip among a few thousand photographs. A video chosen through Photo works just the same, and a block holding a video now says Change the video rather than Change the photo. The slideshow's opening and closing clip pickers list only videos too.
- Guests who open a share link are now on the Dashboard's Sign-ins page. They were always in the logs, but the page that answers who got in only counted people signing in, so someone let in by a link was invisible there. They have a row of their own in the People table — Guest visitors, apart from the failed attempts — a line of their own on the chart, a count on the People tile, and each opened link shows in the sign-in list as Guest · Share link · Opened link. A member opening a link they were sent is still listed as themselves, and a guest visit is never counted as a sign-in attempt.

## 3.62.0 — Tell the scanner how your shelves are arranged

- A book library now has a Layout — the wand on the Libraries page — where you tell the scanner how your folders and file names are organised, and it reads authors, series, numbers and titles from them. Most people never typed a pattern for this and never will: you pick a real file from your own folders and label each part of its path — this folder is the author, that one the series, the number at the front of the file name is its place in the series, the rest is the title — and the count of books that fit updates as you go. Presets such as Author / Series / 01 - Title fill the labels in one click; changing any of them is one more.
- One layout rarely fits a whole library, so a rule can hold several, tried in order: Author / Series / 01 - Title first, then Author / Title for the standalone novels beside the series folders. Books that fit no layout are not lost — they are added with the details their files carry, and the panel counts them so you can add a layout for them when you like. A folder arranged differently from the rest gets a rule of its own, and the most specific rule wins inside its folders.
- Audiobooks get all of this too. Until now they had two switches with a fixed way of reading a folder name; now you show the scanner which folder is the book, and every audio file beneath it — Part 1, Part 2, Disc 3 — becomes a track of that one audiobook, in order. Two recordings of the same title by different narrators stay two books when the narrator folder is part of the layout, and a shelf organised by series rather than by author no longer takes the series name for an author.
- Nothing is written until you have seen what a scan will do. The preview lists every book the rule produces, which layout matched it, what it read, and what changes for the books already in your library — including the case that matters most: two entries today becoming one book, which loses the listening progress on the one that disappears. The rule is saved by itself, or saved and scanned at once, and that scan touches only the rule's own folders.
- Adding a book library now asks how your books are arranged, so the very first scan already reads your folder names the right way. Existing libraries keep working exactly as before until you open their Layout; the old audiobook switches stay where they were for libraries that use them. Rescanning an ebook library now offers the same options dialog audiobooks have had.

## 3.61.0 — The way you actually went

- A route in a story now says how you travelled each part of it. Every stop after the first carries a way of getting there — on foot, by bike, by car, by bus, by train, by plane, by boat — shown as a small mark on that stretch of the map and again between the names underneath. Pick one for the first leg and the rest follow it as you add them, so a road trip is one choice rather than seven.
- Those stretches can follow real roads instead of cutting straight across the map. Walking, cycling, driving and bus legs are drawn along the roads they actually took; a train, a boat or a plane keeps a drawn line, because no road map knows a railway or open water. A flight is drawn as the curve a plane really flies, which is why a long one bends north rather than running straight across.
- Real roads need somewhere to ask, and that is set up once in Control panel → Settings → Maps with a free key from openrouteservice.org — the routing service run by a research institute at Heidelberg University, not the similarly named delivery company a search turns up. Without a key nothing changes: routes stay the straight lines they have always been, and everything else on this list still works.
- The roads are fetched once, when you save, and kept with the story. Opening that story again — by you, by the family, by a guest on a shared link, on a phone with no signal — never asks the service anything, so a route read a thousand times costs one request, made once. It also means the map still draws if the key later lapses, and a trip written up today still shows the roads as they were when you wrote it.
- What is sent, and only at the moment you save, is the two ends of each leg and how you travelled it — never the story, the names you gave the places, or who is asking. If you would rather nothing left the house at all, the same settings page takes the address of your own routing service instead. A key can be removed again at any time, and routes already drawn keep their roads.
- A map block's menu offered "Move the pin", which stopped being the whole truth when a map could hold a journey; it says "Edit the map" now.

## 3.60.0 — One way to hand anything on

- Sharing a story or a photo album no longer sends you somewhere else. Send holds both halves of handing something on — the people you can tell, and the link for people without an account — and for most things it always has. Stories and albums were the exception: choosing Share link closed the dialog and opened a different one, so "who can already see this" lived in two places and changing your mind meant starting over. They are made and listed in the Send dialog now, exactly as a book or a single photo has been, and the second dialog is gone.
- A guest link now records who opened it. If the person following the link is signed in to your server, the log names them; if they are not — which is the whole point of a guest link — it records the visit and the address it came from, as before. You will find it under Overview → Logs. Sign-ins are left alone on purpose: opening a link is not signing in, and mixing the two would spoil the numbers you check when something looks wrong.
- Opening a shared link while signed in also never signs you out any more, whatever state your session is in, and does not count as your account being active — so a link you follow can no longer keep an old device looking like it is still in use.

## 3.59.0 — Housekeeping you don't have to think about

- A new monthly task tidies the folder your cover art lives in. Deleting things leaves empty folders behind — a photo here, a book there — and they add up quietly: one real library had 531 of them. The task sweeps them away once a month, and while it is in there it counts the cover files nothing in your catalogue points at any more and tells you the number. It sits with the others under Maintenance → Scheduled jobs, where you can change when it runs, run it now, or turn it off.
- It counts those leftover files rather than deleting them, and that is deliberate. Some cover art is made rather than recorded — the large version of a book cover, the web-friendly copy of a video — so a task that removed everything the catalogue did not mention by name would take those too, quietly, every month. The number is there so you can see it if it ever grows. Nothing is thrown away on your behalf.

## 3.58.0 — A map that shows the way you went

- A map in a story can be a journey now, not just a spot. Add a Map block and there is a list of stops under the map: search for a place or click the map to add the next one, drag a pin to correct where it sits, name them as you like, and move them up and down until they are in the order you travelled. The map draws them as numbered pins and joins them with a line, so a week of moving about reads as one picture instead of a paragraph of place names. A map with a single stop is exactly the pin it always was, and every map already in your stories is untouched.
- The caption underneath writes itself from the names — "Bolzano → Ortisei → Cortina d'Ampezzo" — so you rarely have to type one. Leave a stop unnamed and it says how many stops there are instead, rather than offering a caption with a hole in it.
- The line runs straight from stop to stop. A story map is there to say which places, and in which order — not which roads, which would mean asking a mapping service on the internet about where your family has been. This app asks the internet for nothing but the map squares themselves, and that has not changed.
- Somebody reading a story you shared with a link sees the route exactly as you do.
- The block's own menu used to offer "Move the pin", which stopped being the whole truth; it says "Edit the map" now.

## 3.57.3 — A backup brings your two-factor with it

- A backup now carries the key to your two-factor codes. Those codes work against a secret the server keeps scrambled, and the thing that unscrambles it is a small file beside the database rather than anything inside it — so a backup was taking the locked secrets and leaving the key behind. Restoring onto the same server was fine, because the key had never gone anywhere; restoring onto a new one quietly meant everybody using an authenticator app had to set it up from scratch, and nothing told you until somebody tried to sign in. The key travels in the backup now, and a restore puts it back with the database. The one you were using before is kept next to it, in case you go back to an older backup later.
- Backups taken before this release don't have the key inside them. Restoring one of those onto the same server is still fine — nothing was ever lost there. Onto a fresh server it still means setting two-factor up again, so if that is a situation you might one day be in, take a new backup when it suits you.
- Restoring a backup no longer leaves two stray working files behind in your data folder. They were harmless, but they sat there for good once a restore had finished.

## 3.57.2 — A review shows the book it is about

- A review turned up without a picture wherever the app talks about it — on the home page, in the Send dialog, in your inbox, beside a note. A review wears the artwork of the book it is about, and the part of the app that answers "what is this thing?" was only looking for pictures among your photographs, where a book's cover has never been. It looks in your books now, and only in the ones you can open.

## 3.57.1 — More than two hundred at once

- Selecting more than 200 photos and then setting a place, setting or shifting a date, tagging them, or deleting them failed with a line of programmer's English — "ids: Too big: expected array to have <=200 items" — and changed nothing. Each of those is sent to the server in batches now, so a selection of any size goes through, and the notice afterwards still counts everything that changed and everything that was skipped. If something goes wrong part of the way, it says how many had already been changed rather than pretending none of them were.
- When somebody publishes a story, a card about it appears on everyone else's home page, alongside the notes, albums and family-tree entries already there — the one thing somebody actually sat down and wrote was the one thing the front page never mentioned. Drafts are never announced, and the home page still doesn't report your own doings back to you.

## 3.57.0 — The better copy of the same photograph

- A photo's file can be replaced without losing the photo. Open it in the viewer and choose Replace file: the high-resolution scan goes in over the low-resolution one catalogued years ago, and everything stays with it — the stories and albums that show it, its tags, the people tagged in it, its date and place, who has liked it. Deleting it and uploading the better copy could never do that: it makes a new photo, and everything pointing at the old one is left pointing at nothing.
- The date deliberately does not move. A replacement is the same picture with better pixels, so it keeps the place in the timeline the family already knows it by — a fresh scan of a print usually carries no capture date at all, and taking the new file's own date would file a 1974 photograph under today.
- The file that was there is kept rather than overwritten. It moves into a "replaced" folder beside the Recycle Bin, so a wrong file can be put back by hand — this is the one thing the app does that would otherwise destroy the only copy of something.
- It has to be the same kind of thing: a photo for a photo, a video for a video. The new file may be a different format — a jpeg replaced by a tif — and the photo follows it.

## 3.56.0 — Whose story it is

- A story can be signed. Story details → Written by puts a name under the title on the cover and again at the very end, after the last chapter — where you look when you have just finished reading and want to know whose it was. It is free text on purpose: your own name, a pen name, both your names together, or the name of somebody who is no longer here to type it. It offers the names you have signed with before, your account's name first, so the second story is one click. Leave it empty and the story stays unsigned, exactly as every story is today. Guests reading a shared link see the signature too.
- Writing text is easier. A text block now has a small row of marks over it — bold, italic, a heading, bulleted and numbered lists, a quote, a link — acting on whatever you have selected, and pressing the same one again takes the mark off. Ctrl+B, Ctrl+I and Ctrl+K (Cmd on a Mac) do the three you already know from everywhere else. What it writes is still the same plain text underneath, so anybody who was happily typing the marks by hand can carry on and ignore the row entirely.
- Everything you do to a story is one group of buttons at the top of the editor: leave, publish (or put it back to a draft), send, delete. They were in three places at once — the way out in the sidebar, the rest under the chapters, and a different arrangement again on a phone. They are icons now, each naming itself when you point at it, and the page you are writing starts directly underneath instead of below a row of chrome. The sidebar holds the story's shape and nothing else.
- Every section's sidebar now begins where the main one does. Moving from Home into Gallery, Stories, the control panel or your profile, the first row of the menu jumped up and sat against the app's name; it stays put now.

## 3.55.1 — The same story, however it is read

- Every story is read the same way now. The last release's reading view — the page as a sheet, with the story's chapters in a column beside it — only reached stories that had chapters, so a review or a single note kept the old bar across the top and opened with bare text on white, its cover unshown even when that cover was the book's own artwork. A story of one page is no less a story: it opens on its cover like the rest, and sits in the same sheet with the same buttons beside it. It lists no days, because it has none.
- A guest link opens the story the way the family sees it. A shared story arrived in the narrow card every share page uses — right for one photograph or one book, a phone-shaped column for a story with four days of pictures in it. Guests now get the same sheet and the same list of chapters, with everything a guest has no business with left out: no way into the app, no Edit, no Send.
- In the editor, Publish, Send and Delete have moved from the bar across the top into the sidebar under the chapters — where the reading view keeps the same kind of thing, and where they are no longer a row of buttons sitting over the page you are writing. On a phone, which has no sidebar, they stay along the top.
- The read and edit buttons on a story's card have moved off the cover photograph to the foot of the card, across from its tag, where they wear the card rather than a shadow over somebody's photograph.
- A chapter's cover reached neither edge of the page while the front page's reached both. Both fill the page now.

## 3.55.0 — Knowing where you are

- The story editor opens on Overview, which is now one page rather than two. The cover, the name, the subtitle and the opening lines are still edited where they sit, and everything a reader never sees — what this story calls a chapter, the shelf it sits on, its rating, its tags — folds away underneath in a Story details card. They used to be separate panes, and the sidebar's first row, the one that opened the front page, was labelled Home under a house icon: the row that everywhere else in the app leaves for the app's own home page. A story this small has one page about itself, not two.
- That row is Exit edit now, and it leaves the way you came in. Open the editor from a story's page and it returns you there; open it from a collection's Add story and it returns you to the shelf you were building. Moving between the editor's pages no longer stacks up entries in the browser's history either, so Back leaves the editor rather than walking you back through the chapters you just edited.
- Story details wears the same folding card as a chapter's settings, in the same place — directly under the words that open the page. Two cards that hold the same kind of thing now look like the same card.
- Chapter settings is laid out in the order the questions come. The two dates sit side by side with "the date is approximate" underneath them, where it belongs, and everything about the place — its name, its pin, and using the map as the chapter's cover — is gathered under one Location heading instead of a field and a loose row of buttons. Removing a location removes it, name and pin together.
- Every story on the Stories page carries two small buttons in the corner of its cover: one opens it to read, the other opens it in the editor. The pencil only appears on stories you can change.
- A story with chapters now reads as a page with its own navigation beside it: every stop on the journey, with the photograph it opens on and the day it happened, staying in view while you read. The row of chapter names across the top could only ever show names, and on a long trip it scrolled out of sight. Underneath the list sit the things you can do with the story. On a phone, and for a story that is one plain page, the row across the top is still what you get.
- The map of the journey comes before the list of days rather than after it. It is how a reader gets their bearings before choosing where to start, and a list of days was a long thing to scroll past to reach it.
- Handing a story on is one door: Send, on the story and in its editor, holding both the people here and the guest link. Share link was a second button doing half the job, which everything else in the house stopped having a year ago.
- Tags are edited with the same field everywhere — on a story, on an album, on a book, on a person — chips and the box that adds them in one frame, with matches dropping down as you type. Stories and albums had a different one. The suggestions are also the right ones now: tagging a story offers the tags other stories use, rather than every tag in the house including a few hundred subject headings that came in with public-domain books.
- A map no longer floats over a dialog opened on top of it. Maps insist on being drawn above almost everything, so a dialog opened on a page showing one came up underneath it.

## 3.54.2 — Room to change your mind

- Every block can have its content changed, not just its heading. A photo, an album, a person, a book — the thing the block actually shows — could only be set when the block was made, so fixing a mis-picked photo meant deleting the block and adding another in its place, losing its heading, its caption and its position. The block's menu now opens with "Change the photo", "Change the album", "Move the pin" and the like, in the same chooser that picked it, already showing what is there.
- The dialogs opened from Add block came out the size of the button that opened them. The button centres itself with a technique that quietly makes it the frame every dialog inside it is measured against, so the map — the one that needs the most room — arrived as a small box in the wrong corner and was close to unusable. They open over the page again.
- The map dialog is much bigger, and the map fills it. Placing a pin is the whole job of that dialog and it used to be a 300-pixel strip under a search box.
- Add block is a dialog of the nine kinds, each with a line saying what it puts on the page, instead of a list of nine bare names.
- The tag on a story's card was as wide as the card, which made it read as a banner across the bottom. It is the size of its own words now.

## 3.54.1 — Covers that fill themselves in

- A review wears the cover of the book it is about. A review is about a book and a book already has a face, but a story's cover could only ever be a photograph — so writing one meant going off to find a picture of a book. Choosing the book in New story now sets its artwork as the cover, and Edit cover offers it, there and in the editor afterwards, for any story that shows a book at all. Choose a photo instead at any point and the photo wins.
- A chapter with no cover of its own wears the story's. Chapter pages used to open on a blank band until somebody found each one a photograph, on a story that already had a perfectly good cover. Nothing is stored: setting the story's cover fills in every chapter that hasn't chosen one, giving a chapter its own still affects only that chapter, and the editor says whose picture you are looking at — a borrowed cover is labelled, and has nothing to remove.
- The Add block button on an empty chapter sat on top of the line telling you the chapter was empty. It sits under it now.

## 3.54.0 — One chapter at a time

- Writing a story happens one page at a time now. The editor used to be a single scroll holding everything at once — the story's settings, then every chapter stacked underneath, each wearing its own row of nine buttons. The sidebar now lists the story's front page, its details and every chapter, and you move between them; each is a real address, so the Back button, a new tab and a link you paste to yourself all work the way they should.
- Chapters are put in order by dragging them in that list, instead of nudging one up or down a place at a time from whichever chapter you happened to be looking at.
- Words are edited where they sit. Point at a chapter's title, its opening line or a paragraph and a small pencil appears: click it, type, click away. There is still no Save button anywhere — Enter finishes an edit and Escape abandons it. Everything that can't be written into the page itself, the dates and the pin and the note, folds into one Chapter settings card underneath.
- Every block is a card of its own, with a handle to drag it into place, a heading if it wants one — "Photos from Day 1" — and a menu holding the rest: move it up, move it down, move it into another chapter, delete it. Those headings show up for readers too, and on a guest link. Add block sits under each card and puts the new block exactly there, rather than at the end of the chapter.
- A chapter pinned on the map can wear the map as its cover, for a day whose photograph never quite existed.
- A cover is changed on the cover. The button sits on the picture itself, in the editor and in the New story dialog alike, instead of in a form somewhere below it.
- New story is the story's front page before it exists: the cover band, then the name and the subtitle in the type they will be read in, over one card asking whatever the kind of story needs to know. The small preview card that used to sit beside the form is gone — the page you are filling in is the preview.
- A chapter known only by its date says so in your own language — "Jan 6, 1998" rather than "1998-01-06" — in the editor, on the story's pages and on its card.
- On a phone, where there is no sidebar, the same destinations run along the top of the editor as a strip, so a story with chapters can still be written from the sofa.

## 3.53.2 — A patched part

- A small piece of the web server — the part that reads the addresses inside the rules describing what a valid request looks like — has been updated to a repaired version. Four flaws had been reported in it: given a carefully malformed address it could be talked into reading one address as another, or into treating an address out on the internet as one inside the house. Nothing here ever hands it an address that came from a visitor, so there was nothing to exploit, but the fix costs nothing and the warnings are now clear.

## 3.53.1 — The guides have pictures again

- The help guides show the screens they describe. Fifteen screenshots are back: the first-run form, storage before and after it is set up, all three steps of the Add-library wizard, the libraries list, each of the three kinds of library, the family tree and the email settings. They were taken out last month because they had been captured on a real library and showed a real person's name in them. These were captured on a library built for the purpose — public-domain books from Standard Ebooks and Project Gutenberg, LibriVox recordings, openly licensed photographs — so there is nobody's private material in them. The pictures are fetched over the network rather than bundled for offline use: a guide read with no connection still reads, it just reads without them.
- The line under the app's name in the sidebar is translated. It had been written straight into the page instead of being looked up like every other piece of text, so it stayed in Russian no matter which language you had chosen — the one Russian sentence on an otherwise English screen.

## 3.53.0 — One way to share

- Every place that decides who can see something now uses the same panel. Libraries, story collections and family-tree branches each had their own — three lists that granted the same kinds of access to the same people and groups, and looked and behaved differently doing it. There is one now: the same rows, the same avatars, the same coloured roles, and a short glossary underneath saying what each role actually allows. Everyone sits in that list as a group like any other, at the top where the widest grant belongs, instead of being a banner off to one side — so you can see that the whole household already has access before you go granting it to somebody individually.
- A collection is edited in the same dialog that created it. Renaming a shelf used to mean typing over its title in the header, and its description was a box sitting under it — nothing said those were edits, or that they saved. Edit now opens the New collection form with everything filled in, cover included, and Delete lives there too, since deleting a shelf is a change to the shelf rather than an action on the page you are reading.
- The collection page tells you what is on the shelf: its description, the span of dates its stories cover, and how many there are. An empty frame closes the timeline where the next story will land, so adding one no longer means going back up to the header.
- Adding a story to a collection offers the whole New story form — the kind, dates, place, the book being reviewed, a cover — instead of asking only for a title. A story born on a shelf deserves the same start as one born anywhere else; the only difference is that the shelf is already chosen.
- Reviews can tell an audiobook from an ebook. The book picker always searched both shelves, but nothing on screen said which was which, so a title held in both formats appeared twice, identically. Each row now carries its format, and the list can be narrowed to one.
- Collection cards on the Stories page are the size they should be. A cover shot in portrait — a phone photo, most of them — stretched its card to nearly three times its height and dragged the whole row with it.
- Those cards also show the collection's description now, and the date span of what is on the shelf.

## 3.52.1 — A filter you can see

- Opening a photo's folder from the home page no longer leaves the rest of the Gallery filtered. That link has to say which library the folder belongs to — folder names repeat between libraries — but the library it named then stayed behind as a filter you never chose, so coming back to the timeline showed a slice of your photos with nothing on screen to explain it. The library now holds only for as long as you are in Folders; a library you pick yourself still stays picked.
- A filter that is in force is now visible on every page it narrows. Folders, Memories, People and the Map show the same chips the timeline does — each listing only the filters that page actually applies, so a year chosen on the timeline never turns up on a page that ignores it, and a page that looks empty always says why.
- People has a Filter button again. Which libraries the faces are gathered from is the one thing that narrows that page, and there was no way to set it there — a People page emptied by a filter looked exactly like having no people at all.

## 3.52.0 — Nothing waits forever

- A library could get stuck saying it was scanning and never stop. If the server was restarted or killed at the wrong moment often enough, the scan was abandoned — correctly — but the library was never told, so it wore the scanning notice for good, with nothing on the Tasks page to explain it. Worse than the notice: the nightly scan skips any library that says it is already scanning, so that library quietly stopped being cataloged, and new photos or books in it never appeared. An abandoned scan now releases its library and writes a line in the log saying so, and every restart sweeps up any library still claiming to scan with no task behind it.
- Audiobook scans recover the way the others always have. An interrupted one used to sit still for half an hour before picking itself back up, and one that had used up its retries could sit as a running task forever — which mattered more than it sounds, because library and photo scans run strictly one at a time, so that single stuck task quietly blocked every scan of every kind, indefinitely. Both are gone: interrupted scans resume at once, and one that is truly finished with gets out of the way.
- The Tasks page now tells you when work has stopped moving. A running task that has gone quiet for too long is marked as possibly stuck — in amber, with how long it has been silent — instead of looking exactly like a task that is merely slow. How long is too long depends on the job: a catalog scan reports every couple of seconds, while a video conversion can legitimately spend an hour on one long clip.
- And a queue that is not moving now says why. Library and photo scans run one at a time, so several queued scans and nothing starting used to read like a broken server; the page now names the task holding the queue and counts what is waiting behind it — and if that task has gone quiet, it says to cancel it to let the rest through.

## 3.51.0 — All together now

- The Gallery's People filter could only ever ask for any one of the people you picked — pick three and you'd get everyone who appears in at least one photo, not the photo where they're all standing together. Pick two or more people now and a switch appears under the filter: flip it on and the gallery narrows to only the photos carrying every one of them at once.

## 3.50.2 — Right where you left it

- Load more in the Gallery could quietly snap back to the first page while a library was still scanning — click through a few pages, look away, and you'd find yourself back at the top, as if nothing had loaded. Browsing during a scan now keeps every page you've already opened instead of throwing them away every few seconds.
- Nothing else changed.

## 3.50.1 — The fine print

- The Stories guide caught up with the last release. It now explains the way back from deleting a story — the Recycle Bin, who can restore it and until when, what happens to its guest links in the meantime — and spells out the one thing worth knowing before deleting a restricted collection: the restriction leaves with it, and its published stories become visible to the whole family. Help → Stories, as always, inside the app and off the network.
- Nothing else changed.

## 3.50.0 — Nothing is lost

- Deleting a story is no longer forever. It goes to the Recycle Bin — the same one your deleted photos wait in — and until its time runs out an administrator can bring it back exactly as it was: chapters, text, tags, stars, guest links, all of it. While it sits there it truly sits there: it leaves every page, its guest links stop answering, and nobody stumbles over it. Restore it and everything wakes up again. Like everything in the bin, it keeps the retention window it was given on the day it was deleted, and leaves on schedule with the rest.
- In the bin itself, a deleted story looks like everything else: a tile with its cover, when it was deleted and by whom, and when it goes for good — with the same restore and delete-forever buttons as any photo. The library filter gained a Stories entry, so digging one story out from under a big photo cleanup is one pick. Restore all and Empty bin now mean the stories too, and the size figures still count only real files — a story weighs nothing.
- And deleting a restricted collection now says the quiet part out loud. Removing a members-only shelf never deleted its stories — they became standalone — but standalone published stories are visible to the whole family, which the old dialog never mentioned. It does now, in bold, before you press the button.
- The story delete dialog tells the truth about all this too: to the Recycle Bin, not into the void.

## 3.49.0 — Pick your own cover

- Starting a story or a collection now lets you choose its cover on the spot — the same photo picker as everywhere else, right there in the creation form, with your choice showing in the live preview before you even save. Skip it and nothing changes: a story still falls back to its first photo, a collection to its fullest shelf, exactly as before.
- The Collections shelf reflows into an even row of cards instead of one oversized feature — each with its own cover, its story count, and the dates it spans — and past six it steps back behind a View all, so a growing archive doesn't crowd out the stories underneath it.
- Story cards on the index carry more at a glance now: published or draft shows right on the cover, and a story that lives on a shelf names it alongside its dates, stars and places. The grid opens nine at a time with a Load more underneath, so a long shelf still opens fast.
- Search, sort and the grid/list switch moved up to sit together above the shelf — the same place you'd look for them on every other library page — instead of squeezed into a heading that could wrap mid-word.

## 3.48.1 — Steadier on its feet

- A safety net under the whole server. If something deep inside ever fails the way a damaged photo once did — an error surfacing minutes later, far from any page or scan — the server now writes down exactly what happened and carries on serving, instead of going dark until someone restarts the container. Starting up is unchanged on purpose: a server that cannot boot still stops loudly, so a real configuration problem is never papered over.

## 3.48.0 — The front page

- The Stories page was rebuilt into a proper front page. Your collections lead it — the fullest shelf as one wide card with its cover behind it, the rest alongside — and the stories follow as richer cards: the cover carries the draft flag and where the story begins, the line beneath gives its dates, its stars, and how many places it visits, and the story's kind wears a small tag. There is search now, sorting — by freshness, by date, by title — and a list view for reading the shelf as lines instead of tiles.
- Stories can be favorites. Every card grew a star; press it and the story is yours to find again under Favorites in the menu. The star is personal — each member keeps their own — and it follows the story wherever its card appears.
- The menu on the left grew up with the page. All stories, drafts, published, favorites; then the kinds — travel blogs, memories, reviews; then your collections — each line with its count, and each one a real address you can bookmark or open in a new tab.
- Starting a story now asks the questions that fit its kind. A memory asks when and where it happened. A travel blog asks from when to when — give it the dates and it lays out a chapter per day before you type a word. A review asks which book, and can borrow the book's name if you leave the title blank. Everything is skippable, and nothing chosen here is ever locked in.
- And the Back button finally behaves. However many chapters you wander through, a story counts as one step — Back returns you to wherever you came from, not backwards through every page you turned.
- One repair below decks: a photo with a damaged information block could, on rare occasions, take the whole server down mid-scan. It is now skipped with a shrug like any other unreadable file.

## 3.47.0 — The guest gets the good seats

- A story shared by link now reads the way it reads at home. A guest opening a chaptered story lands on its front page — the cover, your introduction, the stars if you gave any, and a card for each day — and each chapter opens as its own page, with its photo and opening line up top, the photos of that day gathered at the bottom, and a way to the day before and after. The address changes as they go, so a guest can send someone a link straight to Day 3. Everything a guest can see is still exactly what you can see, checked the moment they open it, and still nothing on their page leads into the app.
- Stories and collections can now be given a cover by hand. A story's cover is chosen in its editor; a collection's right on its page. Both fall back as before — the first photo in the story, the first story on the shelf — so nothing changes until you choose, and choosing is one photo picker away. The cover fronts the story's page, its card in the index, and what a guest sees first.
- A small repair that came out of choosing covers: a collection's title, typed right on top of a dark cover photo, could be almost unreadable while editing. It sits on its own quiet backing now.

## 3.46.1 — The manual, at last

- Stories grew fast over the last three releases and never had a page in Help explaining themselves. Now they do: a guide covering the whole of it — starting a story and what the four kinds mean, chapters and their pages, every block you can place, recording narration and where those recordings live, collections and exactly what restricting one does, reviews and the Write-a-review button, and guest links. It's on the Help page under Your libraries, and like every guide it lives inside the app, so it describes the version you're running and needs no internet.
- Nothing else changed.

## 3.46.0 — The family shelf

- Stories can now live in collections — shelves with a name and a cover, like “Family Story” or “Trips”. A collection's page lays its stories out year by year, and the years come from the stories' own chapter dates, so a shelf built over time reads as a timeline without anyone arranging one. Stories that belong to no shelf carry on exactly as before.
- A collection can be private. Its manager decides who sees it: leave it open to everyone, or restrict it to the people and groups on its list — viewers who can read, contributors who can add their own stories, managers who can tend to all of it. A restricted shelf keeps its stories out of sight properly — not just off this page but out of search, tags, book pages and sharing — for everyone except its members. Your own stories you always see, wherever they are shelved: nobody's access decision can take your writing away from you.
- Anyone can start a collection, and a new one starts open — restricting it is a deliberate act, one switch on its Access panel, and the panel says in plain words what the restriction does before you make it.
- Creating a story now asks one small question first: what kind? A plain story, a memory, a travel journal, or a review. It shapes the start — a travel journal counts its chapters as Day 1, Day 2 from the first keystroke — and shapes nothing after: any story can still become anything.
- And book pages grew a “Write a review” button. One press starts a review of that book — the book's card already in place, the star rating a field away, the title prefilled and yours to change. Finished reviews were already finding their way onto book pages; now starting one is just as short a trip.
- This closes out the stories rework that began three releases ago: the site view, the recordings library, book cards and ratings, the cross-links, and now the shelf to keep it all on.

## 3.45.0 — For the record

- A story can now hold a book. Next to photos, albums and people there is a Book block: pick anything from your shelves — audiobook or ebook, one list, searchable — and it sits in the story as a card with its cover, its author, and a way straight to the book itself. “We read this aloud that summer” finally has somewhere to point.
- Stories can carry a star rating, one to five, set in the editor and shown wherever the story appears. It is there for reviews — of a book, a film, a restaurant on the trip — but nothing stops you rating the family holiday.
- And this is the part that makes reviews real: a story that mentions a book now shows up on that book's page, under “Reviews & stories”. It works across editions — write about the audiobook and your review is there on the ebook's page too, with a small note saying which one you actually read. The books already knew their editions belong together; now the reviews do.
- The same thread runs the other way everywhere. A person's page in the family tree lists the stories they appear in. An album or a slideshow says which stories it appears in. Stories have always pointed at the things in the house; now the things point back.
- None of it needs anything new from you — the connections come from what stories already reference. The sections simply aren't there until there is something to show.

## 3.44.0 — A place of its own

- A story now reads like a small website of its own. Opening one leaves the app behind — no menus, no library chrome, just the story's name, its chapters, and a way back. A story told in chapters gets a front page: the cover, a few opening lines you write for it, the span of dates and the place it mostly happened, and a card for each chapter. Each chapter is now its own page, with the date and place over its chosen photo, a line that sets the scene, and at the bottom everything that chapter showed, gathered into one strip — plus a link to the day before and the day after. A story that is just one plain page stays one plain page.
- You can tell a story what to call its chapters. Write “Day” and they become Day 1, Day 2; write “Stop”, and a road trip counts its stops. It is your word, in your language, on your story.
- Chapters can be pinned to the map. Give each one a place and the front page draws the journey: numbered pins, one per chapter, and clicking a pin opens that day. A chapter's own page shows its spot too.
- The Play button on stories is gone. Watching a story run itself full-screen sounded better than it was — the pages themselves are now the presentation, made to be read and handed round. Slideshows inside a story still play exactly as before, music and all.
- Recordings made for a story — someone telling their part of it — now live in your photo library like everything else, instead of in a drawer of the app's own. An admin picks which gallery library they go to, once, under Settings → Stories; until then the record button simply isn't offered. Recordings made before this change keep playing from where they are, and the same settings page has a button that moves them into the library — after that they are backed up with your photos, appear in the gallery, and outlive their story.
- The gallery itself learned to hold sound. A voice memo or any audio file in a gallery folder is now catalogued like a photo: it gets a tile, plays right in the viewer, and Audio joined Photos and Videos in the filter. No library picks this up on its own — audio file types are added per library, and choosing a recordings library adds them for you. Slideshows, memories and the year's film keep politely ignoring audio, since none of them can show it.
- Under the floorboards, the database learned to rebuild a table in place — the first release to need it. If an upgrade takes a breath longer than usual on a big gallery, that is what it is doing.

## 3.43.1 — The engine room

- Housekeeping under the surface, and nothing changes on any page: the server now runs on a newer Node — the engine everything else sits on — and the bundled libraries moved to their current releases. Everything should behave exactly as it did before.
- The two-factor codes were given a proper check while one of those libraries was moving, because that library has form: an earlier version of it changed the unit it counted time in, and the codes an authenticator app produced stopped being the codes the house expected. They are now measured against the published reference values every authenticator follows, rather than only against themselves — which is the difference between knowing they are right and knowing they agree with us. Nobody needs to re-enrol.
- A stored secret too damaged to be one — a truncated setting, a half-written value — is now turned away at the door rather than handed to the decoder in pieces.
- It goes out on its own rather than riding along with the next set of features, because a change this deep in the machinery is only easy to trace back when it is the only thing in the release.

## 3.43.0 — The way you’d tell it

- Stories are a new way to keep something that happened. A story is a page you write: your own words, with photos and videos, whole albums and slideshows, maps, people from the family tree and quotes, dropped in wherever they belong. Nothing is copied — a story points at what is already in the house, so the photo in a story is the photo in your gallery, and it follows whatever you do to it there.
- A story can be told in chapters, each with a date and a place. Exact if you know it, a year if you don’t, a range if it took a fortnight, and “around 1998” if nobody is quite sure — the same kind of date the family tree has always taken. The date and place sit above the chapter the way a dateline would. A story that needs none of that stays one plain page with no chapter headings at all.
- Writing is Markdown: a heading is a line starting with #, bold is **like this**, a quote is a line starting with >. There is a preview button, and what it shows is exactly what a reader gets.
- Sharing sends the whole story at once, instead of the album and the slideshow and the photos separately. A guest link opens it in any browser with no account, and stays up to date — whoever opens it sees the story as it is now, not as it was the day you sent it. Because a story can carry a whole album, the link asks something the other links don’t: may a guest open that album in full, or only the photos the story actually shows? It is off unless you say otherwise, and off means the rest of the album genuinely cannot be reached through that link.
- Press Play and the story runs itself, full screen. Chapter cards, your words at a size that reads from across the room, the photos, the maps. An album plays all the way through rather than the handful the page had room for. Prose is given time to be read rather than a fixed few seconds, and a video or a recording is never cut off — the show waits for it to end. It works from a shared link too, which is rather the point: a link sent to a phone is a story that can be handed round a table.
- A story can also be told out loud. Record someone telling a part of it, right there in the browser, or upload a recording you already have — the voicemail nobody could bring themselves to delete. It plays inside the story, travels with a shared link, and takes the screen during the show.
- Tags now go on albums and slideshows, not only on photos. That is what lets one tag gather everything about a single summer — the photos, the album, the story, and the people in it — onto one page. Tagging a story puts it there beside them, and while you are building a story the pickers offer anything that shares its tags first.
- Where a slideshow’s finished movie is filed is now that slideshow’s own choice. Before, a single setting took every movie in the house into the same library; nobody had asked for that, and it could not be pointed anywhere else. Each slideshow now says where its movie goes — or that it should not be saved to a library at all, which is the new default. If the name is already taken it asks once and remembers the answer, because a re-render happens in the background with nobody there to ask.
- A slideshow will not try to file its movie into a folder it cannot write to. That used to fail at the very end, after the encoding was done; it is now checked up front and says which library is read-only.

## 3.42.0 — After the credits

- Tagging photos meant opening them one at a time. A folder of forty from one holiday, all of which should say “Crete 2019”, was forty trips through the viewer. Selecting photos now offers Tags next to Album and Place: type a tag, and it goes on everything you have selected. Tags already in use in your gallery are suggested as you type, and sit under the box as a row you can click.
- It adds rather than replaces, so a photo keeps whatever tags it already had. The same dialog will take a tag back off a selection, which is how a batch tagged by mistake is undone — switch it to Remove and name the same tag again.
- A slideshow’s clip now plays after the closing card instead of before it — the bit after a film’s credits, rather than an interruption between the last photo and the words. The card and the clip are two separate endings: have one, or the other, or both, or neither. With both, the card plays first and the clip follows it, and the music still fades out under the card so the clip arrives in its own voice.
- The clip that used to play at the very start of a movie has been retired. Opening on a home video was the wrong shape for a film, and the same clip does the job properly at the end. If you had chosen an opening clip for a slideshow, that choice does not carry over — there is nowhere left for it to play, and the closing slot is now where a clip belongs.
- Fixed: a finished movie could fail at the very last step with an “operation not permitted” error, throwing away several minutes of encoding, because something else on the server — a virus scanner, a backup or sync agent, the file indexer — happened to be holding the previous movie open for a moment. That last step now waits a few seconds for whatever it is to let go, rather than giving up on work it had already finished.

## 3.41.1 — Where you had got to

- Browsing deep into the gallery and then liking a photo undid the browsing. Every “Load more” you had pressed was quietly thrown away — the page went back to the first hundred or so photos — and if the photo you were looking at was one of the ones further down, the viewer closed itself as the list shrank underneath it. Liking now changes the heart and nothing else: the viewer stays open, and every page you loaded stays loaded.
- Deleting a photo takes that one photo out of the grid and off the count, rather than starting the whole page again — so the viewer moves on to the next photo with the rest of what you loaded still there.
- The changes that really do redraw the grid — rotating a photo, editing its date, tagging someone in it — still reload, but they now bring back everything that was on screen instead of only the first page. The same is true of liking or deleting a whole selection at once. Both the timeline and the folder view were affected, and both are fixed.

## 3.41.0 — Look what came in

- Photos arriving in the gallery never announced themselves. Books did — a scan that brought twenty of them in put a card on the home page saying so — but a phone emptied into the house on Sunday left no trace on the page you open first, and you found the photos by remembering to go and look. New photos now has a card of its own: the newest few, the number that came in, and a tap that opens the viewer on all of them rather than the four on show.
- It covers the past week and nothing further back, and in a week when nothing arrived it is simply not there — an empty shortcut to the gallery is not worth a place on the page. It is one card for the whole week rather than one per day: a camera unloaded across three evenings is one arrival to a person, not three. Like everything else in the feed it settles as it ages, opening under the day’s memories and sinking below the week’s conversation.
- “View all” opens the gallery ordered by when things arrived rather than when they were taken, which is the order the card was showing. The timeline’s sort menu always offered that; now a link can ask for it.

## 3.40.2 — The folder you clicked

- Searching for a folder in the photo picker and then clicking the folder you found dropped you back at All folders, with the search box emptied and the folder you picked nowhere in sight — you had to go and find it by hand, which is what you were searching to avoid. Clicking a result now opens that folder, as it always should have. Clearing the search yourself still takes you back to the top, and you can search again from wherever you have got to.
- It showed up in “Add photos to this event” on the family tree, but the same picker is what the gallery and the slideshow title card use, so it was the same everywhere and it is fixed everywhere.

## 3.40.1 — A line that could stop the house

- A fix worth going out on its own: looking up a person could have hung the whole server, and not by anything you did. The tidy-up that trims a repeated year range off a Wikipedia one-liner — turning “English novelist (1775–1817)” into “English novelist” — could be made to run for minutes on a single short line of text, and while it ran, nothing else in the house was served. Anyone can edit a Wikipedia page, so the line that triggers it was never yours to control. The same tidy-up now finishes in under a millisecond on text a thousand times longer.
- Biographies and blurbs from the online sources also stopped inventing punctuation that was never in them: a source that wrote an escaped angle bracket had it read back as a real one. It never became markup on the page — these are always drawn as plain text — but a biography should say what its source said.

## 3.40.0 — Only what you searched for

- Metadata Lookup used to answer a title with everything loosely related to it. Searching “The Hobbit” brought back Frankenstein, The Housemaid and the King James Bible, because every source behind the dialog runs a keyword search and hands over whatever shares a word. It now returns only results that carry every word you typed, ranked so the closest titles come first — across all sources at once, rather than eight from one and then eight from the next. If a search comes back empty it says so and suggests a shorter query, which is a better answer than a page of wrong books.
- The search box opens with the title alone rather than the title and the author. An author sitting in the box is another word every result has to match, and sources spell names differently enough (“Leo Tolstoy”, “Лев Толстой”) that it quietly ruled out the right book. Type one in yourself when a common title needs narrowing.
- Applying a result is now yours to shape. Instead of “update details” and “update cover”, there is one tick per field a result can fill — cover, title, authors, narrators, year, publisher, language, ISBN, ASIN, tags, description — all on by default. Untick the year and the year you already have stays, while the narrator you were actually after still arrives. A source that is right about one thing and wrong about another is no longer all or nothing. Details lays the two side by side and greys out whatever you excluded, so you can see what applying would do before you do it.
- Applying a match that carried new cover art appeared to do nothing to the cover. The art was fetched and stored correctly — the page simply kept showing the copy your browser already had, because the address of a book’s cover never changes when the picture behind it does. Covers now change address whenever they change, so a new one shows up the moment it lands, in the grid as well as on the book.
- FantLab joins Find info as a source for the people behind your books, alongside Wikipedia and Open Library — which between them know little about Russian authors and nothing about Russian narrators. It answers with a biography, dates, country and a portrait, in Russian. Narrators are covered too: they are a separate kind of record there, and pasting either a fantlab.ru/autor… or a /dictor… link works. Its portraits show up in the photo picker as well.
- Fixed: portraits from Wikipedia were blocked from loading in the Find info results by the app’s own security policy — visible only on a real deployment, never in development.

## 3.39.0 — A line about the person

- An author or a narrator had a biography and nothing else — several paragraphs, or a blank space, with no middle ground. The people behind your books now carry the short facts that belong above one: when they were born, when they died, where they were from, and what they did. A page opens with "American novelist and journalist · 1899 – 1961" under the name, which is usually the thing you actually wanted to know, and the biography follows for when you want more than that.
- Dates are written the way people know them rather than the way a date picker demands. A bare year is a complete answer for someone born in 1775, and typing one no longer means inventing a month and a day you do not have — the same convention the family tree has always used. Sources spell dates every way imaginable, and whatever they hand over arrives tidy or not at all: nothing half-read gets stored.
- Find info is where most of these will come from, and it has been rebuilt as the same search the books already had. A source to narrow to, a search box, checkboxes for what to take, and a row for pasting a page you have already found. Results arrive as cards with a photo and the facts on them, each with Apply and a Details view that lays the current values beside the found ones and marks what would change. Nothing is written until you press Save, so a result you applied and thought better of costs you a Cancel.
- That search box being editable fixes something that had simply never worked: the old dialog searched the stored name verbatim, so anyone filed as "Twain, Mark" could never be found at all. Now you fix the spelling in the box and search again.
- Narrators get all of this too, and one thing more. The automatic lookup that runs during a scan checks that a page is about the right kind of person before trusting it — and its list of occupations was written for authors, so narrators described as plain "actor" were being skipped without a word. They are not any more, and the check still throws out the same-name stranger who turns out to be an Irish sportsperson.
- The whole editor now matches the one you get for a book's metadata — the same tabs, the same two-column fields, a photo tab where a book has its cover, and a window that stays the same size whichever tab you are on instead of jumping about as you switch. Editing a book and editing the person who wrote it should not feel like two different applications.

## 3.38.0 — The whole branch at once

- Family tags are what decide who may edit which part of the family tree — give a cousin editing rights on a tag and they can maintain everyone carrying it. But tags could only be put on one person at a time, from inside that person's own edit form, so handing somebody their side of the family meant opening every profile in it and typing the same word again. There are now two places to do it to a whole group at once, and a family of thirty is one pass.
- The Families page is the obvious one: every family card carries a tag button, and it opens with that family's members already gathered. The People page is for a branch that isn't one surname — Select turns the grid into checkboxes, All takes everyone the current search and tag filter have left on screen, and Tags acts on what you ticked. Tagging one person on their own still works exactly where it did.
- Add relatives is the part that does the real work. It grows the selection along the tree itself — partners, children, parents, and onwards through theirs — instead of by surname, because a name is a poor guide to a family: a wife who kept her own belongs to the branch without sharing it, and a stranger who happens to be another Ivanov does not. Anyone who doesn't belong comes off the list with a click before you apply anything.
- Tags add up rather than replace. Someone can sit in two branches and carry both, and a bulk add never disturbs what a person already has — which the single-person form, working on a whole tag set at once, could not promise. Each tag has three states rather than a checkbox: give it to everyone in the selection, take it from everyone, or leave each person as they are. A tag nobody has touched says what is true of the selection instead of describing a change that isn't there.
- Assigning tags is still administrators only, for the same reason as before: if editors could tag, they could pull any person into their own branch and hand themselves rights over them.

## 3.37.0 — One place to share

- Sharing something was two dialogs pretending to be one. Send to listed the family and let you tell one of them about a book; choosing "share link" closed it and opened a second dialog, built on the same machinery, which made guest links on one tab and listed who already had access on another. So "who can see this?" had two answers in two places, and changing your mind halfway meant going back out through a menu. There is one dialog now, and everything finishes inside it.
- It opens on the three ways to share, side by side: people, a link, your e-reader. Choosing one changes what is underneath rather than sending you somewhere — links are made, listed and revoked on the spot, and the list of who already has access, with the button that takes it away, sits at the foot of the people list where it belongs. The old dialog is gone entirely.
- You can now pick several people at once. Tick as many as you like and write one line for all of them; if any of them can't open it yet, the dialog says so before the button changes to "Give access and send", and access is given to exactly those who needed it. And if the server couldn't reach somebody after all, it says who, instead of reporting a clean success.
- People in the list carry a coloured initial and their email address, which is the only thing that separates two members of a household who share a first name. Past five of them the list grows a search box.
- Guest links still show their address exactly once, when you make them — only a fingerprint of the link is stored, so nothing can print it again later, and the dialog now says as much where you would look for it. Each link keeps its label, its expiry date and its own Revoke.
- The photo gallery's albums keep their own link flow, since an album link is a snapshot of what was in the album at the time and is not the same animal as a link to one book.

## 3.36.0 — Which one is your author?

- Find Info used to pick one page and hand it to you as the answer. It searched Wikipedia and Open Library, took the first thing that looked plausible, and if that turned out to be a different person with the same name — which happens far more often than you would think — nothing on the screen said so, and there was no way to reach the right one short of hunting down the address yourself. It now brings back everything it found, and you choose.
- The matches sit in a list down one side: a photograph, where it came from, and a line saying who this is, which is usually all it takes to tell two people sharing a name apart before you take anything of theirs. Choose one and it opens beside your author's current biography and photo, side by side, exactly as it always did — the comparison has not changed, only what it is comparing. A match can be expanded to read its whole biography without leaving the list, or opened at its source in a new tab.
- Searching a writer's name also turns up the books written about them and the ideas named after them: Ayn Rand came back with a biography by somebody else and with Objectivism, neither of which is a person you can put in an author profile. Those are gone. Each page is now checked against Wikidata for whether it describes a human being at all, which reads the same in every language — the guard it replaces only ever recognised English job titles, so it did nothing for a Russian library.
- Folded under each match is what settles a tie when the description does not: the language of the page it came from, birth and death dates, what the author is best known for, how many works are on record.
- The tab also opens on something plainer. Two ways in, weighted honestly and side by side — search the web, or paste a page you already have in hand — instead of one button standing next to an input box you had to read twice to work out which was which.
- Fixed: the count of changes waiting to be saved followed whichever match you were looking at, so taking a biography and then glancing at another match made your own change appear to vanish. It counts what you have changed now, and stays put.
- New: authors can be created by hand. The Authors page has a New author button, the way Narrators has had one all along — for the writer whose books have not arrived yet, or the one your files never named properly. A name is enough; a sort name and a biography if you have them. It opens their profile straight away, ready for a photograph.

## 3.35.0 — Who's at the door

- The control panel had two pages answering the same question. Overview had a Sign-ins page, and the Dashboard had a Logins view, and both drew the same chart of successful and failed sign-ins over the same events — but only one of them could tell you where a sign-in came from, and only the other one listed the attempts one by one. They are one page now: Sign-ins is what the Dashboard opens on, and it kept everything both of them did.
- Which means the attempt-by-attempt list finally narrows with the rest of the page. Filter to one country, one address or one person and the raw attempts follow, where before they always showed the whole house no matter what the panels above them were describing.
- What is signed in and what happened now share one card, with a switch between them, because the answer to "who is at the door" is both of those things and you should not have to scroll past fifty sessions to reach the second half. Each side carries the graph of its own shape: sign-ins over time, and — new — a bar per person of the devices they are signed in on, which is how you find whoever has quietly accumulated forty of them.
- The list of attempts also stops overstating itself. It holds the newest few hundred, and it now says so plainly, with the true total for the window on the tab beside it and the rest where it always was, in Logs.
- Every link to the old addresses still works, including a shared drill-down with its country or address still attached, so nothing anybody saved has gone stale.
- The Dashboard's Libraries page rearranged its four lists into two pairs: who wrote and who narrated on the top row, what is heaviest and where the photos pile up below. That last one is new — the folders holding the most photos, counting the folder each photo actually sits in rather than rolling everything up into the library it is somewhere inside, so it names the place to go and not the place you started.

## 3.34.1 — Nothing to see here

- Housekeeping under the surface, and nothing changes on any page: the engine that finds and recognises faces in your photos moved to its current release, along with a couple of bundled libraries that had patched versions waiting. Face grouping should behave exactly as it did before.
- It goes out on its own rather than riding along with the next set of features, because a change this deep in the machinery is only easy to trace back when it is the only thing in the release.

## 3.34.0 — A library of quotes, not a list

- The quote of the day now opens the home page. It is the one card that is the same for everyone in the house and changes every morning, so it sits at the top instead of drifting down as the day's photos and arrivals pile up above it.
- It also stops offering you every category at once. A library with thirty of them made a wall of chips; the card shows eight, and that selection moves along a little each day so everything comes round in time — the same eight for everyone, like the quote itself.
- Or tell it what you like. The card has its own preferences now: a language, so you can read the app in Russian and still get English quotes (or the other way round), and the categories you actually care about. Pick some and they become your card's whole switcher, with the quote drawn from all of them together. Pick none and it draws from everything, as before.
- The Quotes page can cope with thousands. It searches as you type — across the words, the author, the source, who said it and the note — and it searches properly in Russian, where "цитата" now finds "Цитата" instead of nothing at all. It loads fifty at a time as you scroll and says how many there are, and the category filters carry counts that follow whatever you have searched for.
- Adding a quote is one screen again. The form had grown to ten fields in a narrow column; it is wider now and split in two: the quote, its source, a note and who may see it on the first tab, and the family member who said it, categories, language and dates on the second.
- Fixed: portraits in the family tree were cropped down the middle, which took the top off almost every head — a service portrait or any photo framed with the face high lost its crown. They crop from the top now, so the face survives and it is the shoulders that go.

## 3.33.1 — Tabs that mind their own branch

- Fixed: the control panel's tab row listed every page in a group, so opening Utilities › Widgets › Quotes put "Duplicate cleanup" and "Missing photos" beside it — pages that have nothing to do with quotes. The row now shows only the pages in the branch you're standing in, and a branch holding a single page shows no row at all, so Quotes reads as the page it is. Moving between branches is what the left nav is for, and Gallery's two pages still sit side by side exactly as before.
- The Widgets branch also has its own icon now instead of borrowing the one the Quotes page already wears.

## 3.33.0 — Second thoughts

- Quote packs are managed from the control panel now, under Utilities › Widgets › Quotes. Bringing one in decides what the whole house reads, which is why it was already something only an administrator could do — so it sits with the other administrative tools rather than on the Quotes page, which is where everyone reads and writes their own.
- More to the point, an import can be taken back out. Every pack you bring in is remembered as the event it was — the file it came from, when it arrived, and how many of its quotes are still here — and each one has its own Delete that removes that pack and nothing else. Quotes you typed in by hand, passages you highlighted while reading, and other people's quotes are all left alone, and the file can always be imported again.
- The list counts what is left rather than what arrived, so a pack you have been weeding by hand reads honestly: "12 of 40 quotes left".
- This is what makes a quote pack off the internet worth trying. Import a few hundred, see what they do to the quote of the day, and if they are not what you hoped, one button puts things back. There is also a blunter "delete all imported" on the Quotes page for everything that ever came from a file.

## 3.32.0 — Words worth keeping

- Quotes grew up. What was a private list of passages you'd highlighted while reading is now the family's own book of sayings — the line from a novel, the toast someone makes every year, the thing your four-year-old said at breakfast that everyone still repeats. Mark a quote as shared and the whole house sees it on the Quotes page, with a note of who saved it; keep it private and nobody else ever will. Every reading highlight stays private unless you say otherwise.
- The home page carries a quote of the day. Everyone in the house sees the same one, all day, and a new one the next morning — and it works its way through the whole collection rather than repeating at random. It prefers quotes in the language you read the app in, and each person can point their own card at a category: one of you reads only the funny ones, someone else takes whatever comes.
- Some days it isn't a quote of the day at all. If something was said on this date in an earlier year, that is what the card shows — "7 years ago today", above the words and whoever said them. Writing down when a saying was said is what makes it come back.
- Quotes can belong to people. Attach one to someone in your family tree and it appears on their page under a new Quotes tab, with the date and the circumstances you wrote down. Rename them and their sayings follow the new name; remove them from the tree altogether and the sayings stay put, still in their name rather than going anonymous.
- Categories are yours to invent — Funny, Kids, Wisdom, Toasts, Grandma. A quote can wear several, the editor suggests the ones already in use so the family settles on a handful instead of fifty near-duplicates, and only categories that quotes actually wear are ever offered back to you.
- Administrators can bring in a whole collection at once from a JSON file; public-domain quote packs are easy to find online, in any language. Choosing a file only checks it — you see how many are new, how many you already have, and which lines couldn't be read, before anything is saved. Importing the same pack twice is harmless, and one bad line never spoils the rest.
- Quotes go into collections now, alongside books and photos, so "Things the kids said" can be a real shelf. There is a new guide for all of it under Help & guides → Quotes.
- Fixed: links inside the built-in guides that pointed at a particular section opened the right guide but left you at the top of it. They jump to the section now.

## 3.31.1 — Audiobooks and Ebooks catch up

- Fixed: Audiobooks and Ebooks were left out of 3.31.0's Russian translation — the browse pages, authors, narrators, series, categories, tags, and the library-creation wizard in the control panel all still spoke English while the rest of the app had switched. They're translated now, along with the Audiobook/Ebook/Gallery badge shown wherever media types mix, and the "N selected" count on every browse page's toolbar.

## 3.31.0 — Speaking your language

- iSputnik now speaks Russian, top to bottom — not just a few headline screens, but every menu, button, and message across browsing, the audiobook and ebook readers, the family tree, galleries, the control panel, and your profile. Pick it from Profile → Appearance (English / Русский); it applies immediately, is remembered on your account, and is mirrored to this device too, so the sign-in screen and the offline app already know your language before a session even exists.
- Counts read correctly in either language — «1 файл», «2 файла», «5 файлов» — instead of a single English-shaped plural stretched over every number.
- The messages you actually read when something goes wrong are translated too, not just the menus around them: a mistyped password, an expired two-factor code, an email address already in use — these speak your language now instead of switching back to English the moment something fails.
- Left in English on purpose: past release notes on this page, and the open-source credits below them — those are a historical and legal record, not app copy, so translating them after the fact would mean inventing new text for something that already happened. Your own titles, folder names, and photo captions keep whatever language you gave them.

## 3.30.0 — Minimalist by default

- There's a new theme, and it greets everyone at the door. Minimalist is platinum grey and black ink in the spirit of a certain beige computer — near-white windows on a warm grey desktop, a monochrome accent ramp, the primary button in classic black-with-white-type, and no scene artwork anywhere. A fresh install now starts on it: the sign-in screen, the first admin account, and every invited member wear Minimalist until someone chooses otherwise. Existing accounts keep whatever they picked.
- The Expanse theme is retired, but its colours live on: Plain Dark now wears the whole Expanse palette — cyan accent, copper highlights, deep blue-black canvas — without the station backdrops, which is what Plain always promised. Accounts that had Expanse (and an install that had it as the default) move to Plain Dark automatically, so they land on the same colours they chose.
- The sign-in screen got a proper welcome. The big title now introduces the house — "Your personal hub for stories, knowledge, and imagination" — the panel carries a small service emblem, and phones finally see the hero instead of a bare form. The sign-in button is the mission control piece now, stars and all. The QR code is gone: "Link a TV or display" already does that job properly, and now sits behind a clean «or» divider.
- The big title also stopped wrapping mid-word. "isputnik" used to break into "isputni-k" on tablets and smaller desktop windows; the title now scales with the room the panel leaves it, at every width.
- The Night theme's pop-out player flies past a new backdrop — a rocket climbing through the dark — and the Light theme's player shares the same artwork in daylight tones, so the two read as the same instrument panel on different shifts.
- Spring cleaning behind the walls: dead styles from the long-retired System tab, a never-rendered metric tile, and a handful of colour variables nothing referenced anymore are gone.

## 3.29.1 — The sky holds still

- The scene behind every page is pinned to the screen now. On a long page — a library of hundreds of books, a deep photo timeline — the backdrop used to stretch itself across the entire scroll height, blowing the artwork up into a blur and dragging it along as you scrolled. Now the sky is exactly one screen tall and stays put: the page scrolls, the stars don't.
- The Night theme's warm glows got the same anchoring, so they no longer smear across a long page either. Every scene surface benefits — home, the control panel, and the Expanse theme's stations alike.

## 3.29.0 — Night theme with a space program

- iSputnik Night is a different place now. The old soft teal made way for a retro cosmos: a near-black sky behind everything, lettering in warm cream and brass, and one deep signal red for whatever matters most on screen. Text sits in a typewriter face, the whole window wears a thin brass frame with a faint star chart behind it, and the sidebar opens with the ship's plate itself — a red star and «ВАШИ ИСТОРИИ — НА ОРБИТЕ».
- The Home page reads like a mission console. Feed cards became riveted panels with an inner frame, progress bars glow launch-red, resume buttons turned into brass instrument knobs, and the little red star marks each card's eyebrow. Navigation rows light up with a red indicator edge when you're on them.
- The audiobook player got the full instrument-panel treatment: the big red launch button now says what pressing it will do (Play or Pause, right on the button), the seek bar became a ticked gauge with a mint thumb, volume and speed live in their own console cluster, and the chapters list opens as a framed overlay panel instead of swallowing the screen.
- Only Night changed — Light, Plain and Expanse are exactly as they were, and the theme picker's swatches show the new palette honestly, so you know what you're choosing before you choose it.

## 3.28.2 — One photo picker, everywhere

- Choosing photos — for an album, a slideshow, a family member, an event, a portrait — is now one dialog everywhere, and it grew real ways in: browse by folder as before, or flip to People (everyone the face scan knows, biggest named people first, each with their photo count), to Tags, or to All photos with a proper text search. One search box adapts to whichever tab you're on.
- What you pick stays picked as you move around. Gather two photos from a folder, three of Grandma from People, one from a tag — the selection rides along the bottom as a row of little thumbnails, each with its ✕, and one Add button takes the lot. The people and tag rows stay put while the photos scroll, so you always know whose photos you're looking at.
- The family tree now uses the same picker instead of its own copy. Its special powers came along: a linked person opens with their face matches already showing, the Upload tab still lands new files in the tree's chosen library and attaches them in one step, and picking a portrait is still one tap. What it gained is everything it never had — tags, text search, other people, the whole timeline.
- Fixed: opening "On this day" from the Home page and pressing Next could wander into photos from a day or three away — days the card itself had deliberately left out. The viewer now browses exactly the day the card shows, and only widens when the day itself is thin.

## 3.28.1 — The memory card earns its place

- "On this day" picks its four photos with intent now. Every year gets a place before any year gets a second one — a single year with many photos can no longer crowd the others out — and within a year, photos with a person in them come first. Four covers chosen for variety beat the first four in date order.
- The card also stays honest about what "this day" means. Widening the match by a few days exists to rescue scanned photos dated slightly off, and it now only happens when the day itself is thin — a date with plenty of its own photos shows exactly those, not neighbours dressed up as anniversaries. The Memories page keeps its wider net, where each year labels how close its match is.
- Opening a photo from the card now gives you the same viewer the gallery has, powers included: rotate, delete, editing the description, date, location, people and tags — each appearing exactly when your library permissions allow it — plus the guest-link option when sending, and a folder name that clicks through to that folder. It used to be a look-but-don't-touch copy.
- Tapping the third photo in the strip opens the third photo. It used to open the first photo of that photo's year, which is only the same thing by luck.
- Fixed: on a desktop browser, pressing play on "pick up where you left off" swallowed the whole page with the phone player. It now opens the small player window, like every other play button on desktop — the page you were reading stays where it was. Phones and the installed app keep the full-screen player, which is where it belongs.

## 3.28.0 — A home page that is different every day

- The Home page is a feed now. Instead of the same fixed rows in the same fixed order — rows that looked identical on Tuesday and on Monday unless somebody added a book — the page is one column of cards, ranked by what deserves your attention today, and it simply ends when it runs out. What kind of thing a card is decides how long it stays: some leave when you act on them, one lives exactly a day, most fade away over a couple of weeks.
- Something a family member sent you sits at the very top, above everything else, and stays there until you decide — it never drifts down the page as other things happen. And deciding no longer means going somewhere else: Like and Not now are right on the card.
- "On this day" became a strip of actual photographs, each stamped with its year, opening straight into that year's photos full-screen. It is gone at midnight and tomorrow's day takes its place — the reason the page is worth glancing at even on a day nobody added anything.
- New books arrive as one card per day they came — "14 books joined the library on Sunday", a fan of covers, and the rest a tap away — instead of ten loose tiles saying the same thing ten times. What everybody else has been up to — a note left, an album made, someone added to the family tree — appears the same way, each event its own card, written as a sentence.
- When you finish a book in a series and the next one is already on the shelf, the feed says so: "You finished Foundation — Foundation and Empire is on the shelf." One suggestion at a time, rotating daily rather than nagging, and only ever a book you haven't opened.
- Pick up where you left off — the one-tap resume card phones have had since the mobile home — now sits pinned above the feed on every screen, with a quiet count of what else is in progress. The four statistics tiles that used to open the page are gone: numbers that change by single digits a month were furniture, not news.
- The "Around the house" page in the profile menu is retired along with its menu entry — the feed is where the household's doings live now. Nothing is lost when a card fades: the notes themselves stay on the books and photos they were written about, where the next person to open them will find them.

## 3.27.0 — Your year, cut from the photos you liked

- Slideshows opens on a year card now — "2025 in review", and the year before it — built from the photos and videos the household liked over that year. Nothing is saved until you open one and keep it: it arrives in the ordinary slideshow editor with the music, the transitions and the title card all still yours to set. The year still running is honestly labelled "so far" rather than pretending to be finished.
- A year film is cut by the calendar first and by the likes second. Sorting a year by likes and taking the best sixty gives you a film about the one week everybody happened to be tapping — usually the summer trip — and nothing else. So every month that has photos in it is guaranteed a place, months you were busiest in get more of them, and the ranking only decides what fills the places. Thirty frames of the same sunset fold down to the best one, and no single face is allowed to carry the whole reel.
- The heart moved onto the photograph. Every tile — Timeline, Folders, Albums, People, Memories — carries one in its top-left corner, so liking a photo as you go past costs a single tap instead of opening it, liking it, and coming back. In the full-screen viewer, F does the same thing: arrow through a trip and press F on the ones worth keeping, without the hand leaving the keyboard.
- The gallery filter learned about likes: show only what you liked, only what anyone in the house liked, or only what nobody has yet. The middle one is exactly the signal a year film is built from, so it is also how to see what next December will have to work with — and what it won't, while there is still time to go and tap some hearts.
- Favorites is called Likes now, in every place it appears: the sidebar, the page, the heart on a book, the heart on a photo, the player. "Favorite" and "like" mean the same thing to anyone reading them, and having the app print one word while the house says the other was a small tax on every conversation about the feature. The heart itself is unchanged, and old /favorites links still open the right page.
- Fixed: the Likes page counted photographs as books — "1 book" underneath a photograph — and its empty state told you to go and open a book. It has held photos and videos ever since the gallery got its heart; it now says so.

## 3.26.0 — Slideshow movies open like films now — and end like them

- The title card's words can be set in one of five faces — Classic, Serif, Bold, Script and Typewriter — at three sizes, chosen from a row of buttons each drawn in its own lettering. Every face covers Russian as well as English, the preview above redraws with the real thing, and a slideshow that never touches the setting keeps rendering exactly the card it always did.
- A movie can end on a closing card: "The End" (or anything you write instead) with up to six lines of credits underneath — filmed by, the music, who it's for. Same backgrounds as the opening card, same lettering, its own length. It's off until you turn it on, so existing movies end as they always have.
- With music set, the soundtrack now fades out underneath the closing card — the photos end at full volume, the credits play the music down, and the movie ends in silence — instead of the flat two-second dip every movie used to end on. The opening card's "my own line" also grew up: it takes several lines now, not one.
- A movie can open on a clip — a bit of video that plays before everything else, like a studio ident before a film — and can carry a second clip after the last photo, before the credits. Any video in your galleries qualifies, chosen through the same folder browser used for adding photos; up to twenty seconds of it plays.
- A clip brings its own sound, unless you switch that off. While it plays the music pauses — properly pauses, picking up afterwards from where it left off rather than skipping ahead — so a recorded greeting or a toast opens the movie in its own voice and the song carries on underneath the photos. A clip whose file has no sound simply leaves the music running.
- The Title card dialog became Title & credits: the card's picture on the left with what it says right underneath, every setting on the right, and an Opening/Closing switch across the top. The picture never scrolls out of view while you adjust things — choosing lettering you can't see would be guesswork.
- Fixed, found while proving the clips: a video anywhere in a slideshow — not just these new clips — cut the rendered movie short at that video's last frame whenever transitions were on. A photo can hold its final frame through a cross-fade; a video's file simply ends, and everything scheduled after it was silently lost. Videos now hold their last frame through the transition the way photos always have, and the movie runs its full length.

## 3.25.1 — Emptying the bin now has to be meant

- Fixed, and this one had teeth: narrowing the Recycle Bin to a single library and pressing Empty emptied the entire bin — every other library's deleted files went with it, and nothing on screen suggested they would. Empty now follows the library picker exactly as Restore all beside it always has, and the dialog says which of the two it is about to do.
- Emptying the whole bin now asks you to type the number of items back before it will go ahead. It is the only action in the app that destroys many files at once with nothing left to restore from, so it is the only one that asks. Emptying a single library — bounded by a library you deliberately chose — still asks in the ordinary way.
- Both dialogs now open by saying exactly what is about to be lost: how many items, how much disk, how many files, and how many of those were still inside the retention window they were given and would not have gone on their own. The old wording said only "every item in the bin", which reads the same whether the bin holds three or three thousand.
- The counts in those dialogs are now the ones that will actually happen. The search box and the filters narrow the tiles, but Empty and Restore all work on the whole library you picked — so "Restore all 3 items" could quietly put back forty. Both now count what they reach.
- The Empty button is switched off while there is nothing to empty, rather than opening a dialog about nothing.

## 3.25.0 — The recycle bin stops emptying itself

- Fixed, and it is the reason for this release: a scheduled task named "Empty recycle bin" shipped switched on, and it did exactly what its name said — once a week it emptied the bin completely, whatever the retention window sitting beside it promised. Something deleted on Saturday could be gone for good on Sunday, with no warning, having never looked close to expiring. Nobody chose that schedule; it was simply on. It has been removed, and the removal reaches installs that already have it.
- In its place, running nightly, is "Purge expired recycle bin items". It takes only what has outlived the window it was given at the moment it was deleted — so 30 days now genuinely means 30 days, and an item still inside its window is never touched. Clearing the bin regardless of retention is still available, as the Empty button on the Recycle Bin page, where you can see what you are about to lose before you lose it.
- The task reports what it actually did, rather than a bare count: that nothing was due, or how many it removed — or, when a library's disk is offline, how many it had to leave for the next run rather than orphaning their files somewhere it could not reach.

## 3.24.0 — Author pages, rebuilt — with a website, a location, and an editor that says what it will do

- An author or narrator's page now looks like every other detail page in the app: a round portrait beside their name, the Back and action buttons together at the top, and an Overview / Books / Audiobooks tab strip under it. Their titles are listed properly too — bigger covers, no box drawn around every entry, and the narrator, running time and year each on their own line.
- Authors gained a website and a location, shown beside their biography and edited like any other field. A bare address is fine: type "agriddle.com" and it displays exactly that while still linking out correctly.
- Editing a person is one dialog with three tabs. Details holds the name, sort name, website and location beside the photo; Biography is the long text on its own; Find Info looks them up online. Choosing a picture opens its own box, offering a file from your computer — dragged straight onto the photo, if you like — or one found online.
- Find Info used to open on two similarly-named buttons either side of a box, with nothing to say which one you wanted. It now opens with a single Search button and states plainly that nothing changes until you press Save changes. Each result says what it did — "Added to the form", "Ready to save", "Already saved" — and a line at the top counts what is waiting to be saved. Pasting a link to a specific page is still there for when the search finds the wrong person, folded away until you need it.
- That promise now holds. Taking a biography filled the form and waited for Save, but taking a photo wrote it to the server immediately — so Cancel could not undo it, and nothing warned you. Both are now applied together when you save.
- An author's photo can be removed again, which was never possible before.
- Fixed: uploading a photo for an author had never worked, and was refused before it began. Finding one online still worked, which is likely why it went unnoticed for so long.
- Fixed: the Back button on a person, series, category or tag page now returns to wherever you actually came from, stepping back through your history rather than always jumping to the top of the list. Opening one of those pages from a bookmark or a new tab still falls back to the list, as it must.
- Fixed: a family member's portrait had been quietly drawn as a rounded rectangle instead of a circle.

## 3.23.0 — Lock a folder, and nothing inside it can be deleted from the app

- In the gallery's Folders view, an admin looking at a folder — with the filter narrowed to one library — now has a Lock folder button beside Rescan. Locked, that folder and everything below it refuses deletion outright: a photo picked by hand, a whole selection, an audiobook whose folder happens to sit under the locked path — the server says no whoever asks, until the same button unlocks it. Locked folders wear a small padlock on their tile so everyone can see they're protected.
- The lock stops exactly one thing: deleting. Viewing, uploading into the folder, editing dates and places, rotating, tagging and rescanning all carry on as before. It's a guardrail for the folders that must survive a careless moment — the wedding photos, the scans of the old albums — not a read-only switch. Protecting a whole library remains the library's own setting, as ever.
- Duplicate cleanup understands the lock the way it already understands a read-only library. A copy in a locked folder is shown but never offered for removal — it wins the keeper contest instead, so the copies elsewhere are the ones proposed to go. A folder with a lock anywhere inside it is never offered for clearing out, the wizard's Clear choice is greyed for locked folders with the reason on hover, and locking a folder after a cleanup has already scanned makes its affected offers refuse cleanly rather than fail halfway.
- If a selection mixes locked and unlocked items, the unlocked ones still go to the Recycle Bin and the message says how many were left behind because of a lock — distinct from items skipped for lack of permission, so the outcome reads as what actually happened.

## 3.22.0 — A video filmed sideways can be turned upright, just like a photo

- The rotate buttons in the viewer now work on videos. Turn a clip left or right and it rights itself there and then — it keeps playing while it turns — and its thumbnails everywhere in the gallery turn with it. Old phone videos that came in lying on their side can finally stand up.
- As with photos, the file on disk is never modified: the turn is remembered by the app and applied wherever the video is shown. Which also means a downloaded original still plays the way the camera saved it — the turn belongs to the gallery, not to the file.
- While a video is turned, the player wears the app's own control bar — play, seek, mute — instead of the browser's built-in one. The browser draws its controls inside the picture, so they would have lain on their side along with it. Turn the video back upright and the familiar controls return.

## 3.21.0 — Tell the app which machine your proxy is, and forged addresses stop being possible

- A new setting, TRUST_PROXY, takes the address of your reverse proxy itself — an IP or a range, like 172.18.0.0/16 for a Docker network — and the app believes a forwarded client address only when the machine that passed it along is actually on that list. The old TRUST_PROXY_HOPS counted proxies without checking who they were, which works, but rests on nothing but the promise that the app can't be reached any other way; if it ever can be, a visitor can put any address they like in the forwarding header and be believed. Named addresses close that: a forged header from anyone not on the list is simply ignored.
- Nothing changes for existing setups — TRUST_PROXY_HOPS keeps working exactly as before, and if both are set, the addresses win. The ranges use the same notation as trusted networks, IPv6 included, and a typo in the list is reported at startup and left out rather than trusted by accident.
- Everything that keys on knowing the real client honors the new setting the same as the old: trusted home networks, the skip-two-factor-at-home rule, and TV linking. The Security overview shows which form of trust is in effect, and its advice — along with the hosting guide, the Docker examples and the Unraid template, which gained a "Trusted Proxy Addresses" field — now points at the address form first.

## 3.20.2 — A backup that takes its time is no longer reported as a failure

- Creating a backup from the Maintenance page held the browser's request open for the whole time the archive was being written — minutes, on a library of any size. Anything between your browser and the server that won't wait that long (Cloudflare gives up after about a hundred seconds) then reported an error for a backup that was in fact completing fine on the server. Now the server confirms the backup has started right away, and the page watches the list until the finished file appears — then says so, or shows what actually went wrong if something did.
- While it's being written, the backup shows in the list as "Backing up…" with its size climbing, and holds back its Restore, Download and Delete buttons until it's whole — a half-written archive is not something to restore from. Pressing Create again during a run politely refuses rather than starting a second one, and a scheduled backup that comes due mid-run is skipped for the day, since the running one is that day's snapshot.
- A backup that fails now says so in two places: on the page, with the reason, and in the activity log — including scheduled runs that fail overnight, which previously had nowhere to report to.

## 3.20.1 — The reverse-proxy setting keeps meaning what it says

- The web framework this app is built on dropped support for the way TRUST_PROXY_HOPS was passed to it: a hop count, which used to mean "trust this many forwarding steps", is now quietly ignored — trust nothing. Left alone, that would have made every visitor behind your reverse proxy look like they came from the proxy's own address, and everything that works per-address — rate limiting, failed-sign-in lockout, IP blocks, trusted home networks — would have treated the whole household, and the whole internet, as one client. The app now applies the hop count itself, with exactly the meaning it has always had. Nothing to reconfigure; if you never set TRUST_PROXY_HOPS, none of this concerns you.
- The framework changed this for a defensible reason: counting hops can't tell a real proxy from a liar, so the setting is only safe when the app can't be reached except through the proxy. That has always been the rule here — it's in the hosting guide, and the app already warns when the setting doesn't match the traffic it sees — and it is unchanged.
- Under the surface, this release also carries the usual round of library updates, including new major versions of the library that builds zip downloads and the one that keeps offline listening data on your device. No behavior changes; downloads and offline playback work as before.

## 3.20.0 — A person's relatives read as a family tree, and every one of them is named

- A person's Relationships were five labelled lists — Parents, Siblings, Grandparents, Partners, Children — which say who somebody is related to but not how. Which parent goes with which, which siblings share which parent, which children came from which partnership: a second marriage was unreadable in that shape. The same cards are now laid out by generation, oldest at the top reading down to the children, with the person themselves marked in the middle row beside their partners and siblings, where a pedigree puts them. Everything the lists could do is still there — edit a relationship, remove a child, add a relative.
- Grandparents are grouped by the parent they came through. Four names in a line say 'these are your grandparents'; two pairs, each under the parent they belong to, say which side of the family each one is, which is the question anybody actually has when they look.
- And every card says what that person IS to you: Father, Mother, Grandmother, Brother, Sister, Son, Daughter, Wife, Husband. The shape of a tree implies the relation; a word states it, which is the difference between a chart you read and one you work out. Where the record does not say a gender the neutral word is used — Parent, Sibling, Child — never a guess.
- The page's own controls moved to where every other page keeps them. A book and a photo carry their actions in a bar at the very top; a person carried the same four a third of the way down, under the birth dates, while the bar above held only Back. The same controls now sit in the same place whatever kind of thing you are looking at, and the back control matches the one those pages use.
- Somebody with no relatives recorded gets a sentence and a pointer at Add relative, rather than a tree of one person. And the little stem that joins one generation to the next is no longer drawn under somebody who has no children — it used to hang there pointing at nothing, for anybody childless, however full the generations above them were.

## 3.19.0 — The household can pass things to each other, and talk about them where they are

- Anything in the library can now be passed to somebody in the household. On a book, a photo or a person in the family tree, one **Send to** button opens a list of names; pick one, add a line if you want, and it arrives for them. What travels is a pointer, never a copy — no file is mailed, nothing is duplicated, and they open it in their own account with their own progress.
- It replaced two buttons rather than adding a third. "Send to e-reader" and "Share" were separate entries in separate menus that both meant get this thing to somewhere; both are now destinations inside the one sheet — a person, your own Kindle or Kobo, or anyone at all through a guest link. The e-reader row only appears on books, and when no device address is saved it reads "Set up my e-reader" and takes you there, which is the first time that feature has been visible from outside Profile.
- Giving somebody access stopped being a separate errand. The names list has a second half — Doesn't have access yet — holding the people who can't open the thing because it lives in a library they were never given. Picking one grants them read access and tells them in a single press, with the button reading "Give access and send" so nothing happens quietly. Before this, the answer to "why isn't Mum in the list?" was a different dialog. Someone with only viewing rights still sees who is missing, greyed out, and cannot be the one to widen it.
- Sending a file to another person's Kindle is deliberately not offered, even though the server knows the address. It lands in their Shared with me instead, and they send it to their own device if they want it.
- Shared with me absorbed the things people send you, so there is one page rather than two lists reporting the same event twice. Anything still undecided sits at the top under Waiting for you, with who sent it and what they said, and two buttons: Save puts it in your list, Not now clears it away without telling anybody. Acting on a card drops it into the shelf below with everything else you can open.
- A dot on the Profile button means there is something you have not looked at. Opening the page clears it whether or not you decided anything, so nothing accumulates into an unread count that has to be dealt with.
- None of it sends email unless an administrator turns it on, under Settings → Notifications, and that switch is separate from the existing one for shares: a household that wanted share notices has not thereby agreed to be mailed every time someone passes a book along.
- Notes arrived at the same time: a box under a book, a photo or a person in the family tree that says Add a note, and what gets typed stays under that thing for good. They are flat — no replies, no reactions, no counts — and plain text, stored and shown exactly as typed. Anyone who can see a thing can write on it, including view-only accounts: refusing a note to somebody already allowed to send you that book with a message would be incoherent, and the accounts it would silence are the children's.
- You can take your own note back, and an administrator can take back anyone's; it stops being listed either way. On a person, the tab that held their life story was called Notes and is now called Biography, so the page has only one thing by that name.
- Albums and slideshows can be sent too, which is usually what somebody means anyway — 'look at Summer 2019' more than any one photo of it. An album carries the same destinations as anything else, and picking somebody who has never been given it grants them the album as it tells them; the album's own Share dialog kept the list of who has access and the guest link, and stopped being a second way to hand it out. A slideshow is send-only: it is visible to whoever can see the photos in it, exactly like an album, but there is no way to hand one out, so there is nothing to grant and no link to make.
- Both became addressable while that was done — an album and a slideshow now have their own web address. Back, reload and open-in-a-new-tab work on them, and a sent album lands on the album rather than on a list of thirty.
- The button on a card says where the thing goes: Favorite, not a vague Save that left you wondering. Things with nowhere to be saved to — an album, a slideshow, a person — get a single Done instead, because 'Not now' reads wrong once you have looked at it.
- Anything sent to you now shows on the Home page, first, under 'Sent to you' — with the cover, who sent it and what they said. It was previously behind the profile menu under a small dot, which is findable by somebody who already knows it is there and by nobody else. The row disappears when there is nothing waiting.
- And it says what is actually being asked. 'Dad wants you to listen to this', 'Mum wants you to see these photos' — read, listen, watch or look, depending on what the thing is, rather than the same 'sent you this' for everything. If they wrote a line, their line is shown instead.
- Send to on a book carries its name beside the icon rather than only in a tooltip. It is the one action in that row somebody has to come across rather than go looking for.
- And a second row, Around the house, for what everybody else has been doing — notes left, albums and slideshows made, people added to the family tree — written as sentences rather than cards: 'Anna left a note on Dune', with what she actually wrote underneath. Six on the Home page, the rest on their own page.
- It leaves things out on purpose. Your own doings are not listed, because you know about those and at five people they would crowd out everybody else's. New books and photos are not either — the Recently added row already says that. Anything about a thing you cannot see never appears at all.
- A note can carry an emoji, and now there is a button to find one with: forty of the ones a household actually uses, inserted where the cursor is. Emoji always worked — they are plain text like the rest of a note — they were just hard to reach at a desk. Notes stay plain text on purpose: rendering formatting is exactly what would turn a note into something that has to be made safe before it can be shown.

## 3.18.0 — The same settings never score lower at home than on the internet

- The protection level used to grade a home-only server on a shorter exam, so one medium setting cost more of the score there than it did on the internet — the same settings could read 88 at home and 94 on the internet. Both now sit the same exam. A home-only server has the four questions that only matter against strangers waived — proxy trust, a second factor from outside the house, deletion protection and IP reputation are credited in full whatever they are set to — and sign-in alerts and device linking count half. Identical settings now score identically, and at home they can only score higher.
- The card names the waived settings instead of just counting them, and counts them as active, so the counters agree between the two gradings.
- When the proxy in front of the server is already trusted, the card's reminder to switch the grading is a single quiet line; the louder warning is kept for a proxy the app has not been told about.

## 3.17.1 — A home-only server is graded only on what matters at home

- The protection level for a server on the home network only now leaves out four settings entirely rather than counting them for a little: proxy trust, a second factor from outside the house, deletion protection, and IP reputation. None of them has anything to do when there is no outside — there is nothing to front, nobody outside to ask for a second factor, no outside to refuse deletes from, and no strangers' addresses to score. The card says how many settings are set aside. An internet-facing server is graded as before.

## 3.17.0 — Security grades itself — a protection level, and a policy table that says what's weak

- The Security overview used to restate the settings as cards and call the server "Protected" no matter what. It now opens with a protection level: a ring around a shield, a word — Strong, Good, Fair, Weak or Critical — and a score out of 100, with counters for how many policies are active, optional, off, or have an issue (on, but unable to work: an alert with no email set up, a proxy that is there but not trusted).
- The score depends on one thing only you can tell it: whether the server is home network only or reachable from the internet, chosen with two buttons on the card and remembered. A home-only server is graded gently on the defences that only matter against strangers — a second factor from outside and IP reputation aren't counted at all, and a reverse proxy, sign-in alerts and deletion protection count for little. An internet-facing server is held to all nine, with proxy trust, the second factor and sign-in alerts counting most: they are how strangers are kept out and how you hear about the ones who got close. If requests are arriving through a proxy while the card says home-only, it says so.
- Under the card, a Policies table: one row per protection — proxy trust, lockout, auto-block, two-factor outside the house, sign-in alerts, deletion protection, device linking, the password policy, IP reputation — each with its current value, a Strong, Medium or Weak grade, and an arrow to the setting that owns it. The password policy grades Strong only when passwords must be eight characters and mix three of lowercase, uppercase, numbers and symbols; a direct connection grades Medium, because a trusted reverse proxy in front is a layer of its own.
- Blocked IPs learned to tidy itself: chips above the list count and filter running, permanent and lapsed blocks, and Clear lapsed removes the automatic blocks that have already run out in one confirmed click. The AbuseIPDB check moved off the row and into the opened record, as on the Logins table; the arrow at the end of a row opens that address's Sign-ins page. Trusted networks shows how many live sessions sit inside each range, and both tables fit their page without scrolling sideways. The Policies tab's cards are ordered by how much they matter.
- Grades and statuses are now drawn in colours that mean the same thing in every theme — green, amber, red — rather than in a theme's accent, which in the plain themes had turned "good" blue.

## 3.16.0 — Logs you can narrow, sort, open and export — and Tasks joins the dashboard

- The Logs page was hiding most of what its server could do. It now opens with a date toolbar — All for the whole archive, or the same hour-to-month presets and custom range the dashboard uses — and every column heading sorts. The event filter lists each event by its full name, so "auth.login_failed" is a filter of its own rather than a corner of "auth"; the list is searchable, so typing a category still finds its events.
- The arrow at the start of a log row opens the whole record underneath it, in the same layout the Logins table uses. A person's name in a row is now a link into their Sign-ins page, and an outside address into its own — the archive and the analytics finally point at each other. Addresses inside the house stay plain text; there is nothing to dive into.
- A download button exports exactly what is on screen — every row matching the window, filters and sort, not just the current page — as a CSV file. It is built by the same query as the table, so the file can never disagree with the screen, and anything that looks like a spreadsheet formula is defused before it is written.
- Tasks moved from its own tab to a view on the Dashboard, beside Libraries. It opens with four cards — what is running, what is queued, how many tasks failed this week, and when the last one finished — and a row saying when the next scheduled run is due, which opens Maintenance › Scheduled jobs. The finished history, once an unfiltered list, can be narrowed to failures only, to one kind of task, or to one library. Running and queued tasks keep their live progress and cancel buttons; old addresses for Tasks land on the new view.
- Both pages show ten rows at a time and sit tighter, and the log table now fits its page exactly — a long detail line is clipped with an ellipsis instead of widening the table past the edge, and opens whole with the row.

## 3.15.0 — A System tab that answers "is the server well?", and Statistics becomes the Libraries tab

- The dashboard's System tab used to list counts — users, sessions, invites, log entries — two database sizes that disagreed with each other, and a health light that could only ever say "Operational". It now opens with four cards about the server itself: uptime with the version and Node release under it, memory in use, free space on the data disk (green until a fifth is left, amber below that, red below a tenth — the one number that can end an evening on a media server), and the database on disk with its file and WAL sizes in one place.
- The counts didn't vanish; they became a short table of doors. Members, signed-in devices, open invite links, log entries and — new — when the last backup was taken, each with its number and an arrow to the page that owns it. The hand-written sqlite3 backup tip is gone; backups have had a page of their own for a while, and the table now says so.
- Statistics was a page behind a media-type switch, with the same Libraries table, size card and biggest-files list drawn three times over. It is now the Libraries tab on the dashboard, beside Activity, and shows every type at once: a card each for audiobooks, ebooks and photos & videos plus the total on disk; every library in one table, biggest first, with its share of the storage drawn beside its size; and three short lists side by side — top authors across both book types (the same person is often on the shelf and in the ears), top narrators by hours, and the biggest gallery files, where one video can outweigh a thousand photos.
- The dashboard's tabs read Logins, Locations, Activity, Libraries, System. Bookmarks to the old Statistics page land on the Libraries tab, and searching for "statistics", "system health", "activity" or "map" from the control panel's search now opens the right tab directly rather than the dashboard's first one.

## 3.14.0 — One Activity tab, with a date range of its own

- The dashboard's Activity, Content activity, and Reading and playback tabs were three slices of one question — what has the household been doing with the library? — and are now one Activity tab that answers it top to bottom: the headline numbers, two charts, the recent events themselves, and what everyone has open right now. The dashboard's row of tabs is down to four: Logins, Locations, Activity, System.
- Activity now has the same date toolbar as Logins. Pick the last hour, seven hours, a day, a week, a month, or a start and end of your own, and the cards, both charts and the events table all follow it together; short windows chart by the hour, long ones by the day. Each card compares its number with the equal stretch before — uploads and downloads up reads green — and storage used is broken down into audio, books and photos.
- A second chart joined the first. Uploads, downloads and deletes were always drawn; what was actually opened — played, read or viewed — was recorded but never charted. It is now, beside the first, so a quiet week of adding things and a busy week of enjoying them look different at a glance.
- The list of what is currently in progress keeps its place at the bottom, unchanged in meaning and labelled plainly as a snapshot of where each person is rather than a history — it does not follow the range above, because a reading position is overwritten as you go, not logged session by session.
- Every table on the tab shows ten rows at a time, the login count left the Activity cards (sign-ins have their own pages now), and bookmarks to the old Content activity and Reading and playback tabs land on Activity.

## 3.13.0 — Sign-ins becomes the one place for devices and sessions

- The Devices page and Members › Sessions were both, at heart, the same list — everything signed in to the house — seen from two doors. Both now live on the Sign-ins page, right under the chart: the familiar counters (so many displays, phones, tablets, computers) sit above the table, and each counter is now also a filter — click "3 displays" and the table narrows to the three TVs, click it again to let go.
- Ending a session no longer means walking to another page. Every device row carries a sign-out button; it asks first, says exactly what it will do — sign that person out on that device, touching nothing else — and the counters update the moment it's done. Your own session is pinned to the top of the list, marked "This device", and has no such button: signing yourself out is what the sign-out in your own menu is for.
- Because the table lives on Sign-ins, it follows your dive: scope to one person and it's their devices; scope to a country and it's what is still signed in from there. It always describes right now, though — a device list bound to last month would be a riddle — and the page says so where the table starts.
- Every table on the page shows ten rows at a time and sits a little tighter than tables elsewhere — six tables deep, it reads as the investigation it is rather than six screens of scrolling.
- Old addresses keep working: bookmarks to the Devices tab or to Members › Sessions land on Sign-ins. The Members section is now Users, Groups and Invite links — the people, not their machinery.

## 3.12.0 — A real map of sign-ins, and a Sign-ins page that answers who, where and from what

- The Locations map is now a real map — the same one the photo gallery uses. Drag it, zoom it, and read actual geography instead of flat country shapes. Countries appear as bubbles sized by how many sign-ins they carried, towns as gold dots when a city-level database is in use, and home as its ring. Clicking any of them still highlights the matching row in the table, and the table highlights the map right back.
- One thing to know about the trade: drawing this map fetches its background tiles from OpenStreetMap, the same place the gallery map already gets them — the only outside address the app permits. Nothing about a sign-in is in those requests, and the addresses themselves are still looked up on your own server, against the database kept with your data.
- The tables under the map grew up. Every country and town now carries its flag, its share of the traffic drawn as a bar beside the count, and a colour-coded fail rate — green for a clean record, amber for some failures, red for an address under attack. Sort by any column, page through ten rows at a time, and the home network keeps its own pinned row at the bottom.
- The arrow at the end of each row opens the new Sign-ins page: pick a country, a town, a single address or a single person, and every panel answers for exactly that — cards, a chart over time, each address with its location, block status and the scanner traffic no other page shows, each person with how they signed in, the devices still signed in from there, and the sign-in names strangers tried that belong to no account here. Every arrow is a further dive, the address bar carries the scope so a view can be shared, and the back button walks the dive back out.
- A Filter button on that page sets the scope by hand: choose everything, a country by name, a town, an address pasted from an alert, or a member picked from the list — for when the thing you want to examine isn't already a row on screen.

## 3.11.1 — Two-factor sign-ins now appear on the dashboard

- If your household signs in with a two-factor code, yesterday's new Logins, Devices and Locations pages were missing almost every sign-in — the cards, the chart, the table and the map counted only sign-ins made without a second factor, while the Logs page listed them all. A sign-in completed with a code is now counted like any other, a rejected code counts as a failed attempt, and both appear in the table with their own labels. Nothing was lost: the events were always recorded, only the counting was wrong, so the corrected figures cover your whole history.

## 3.11.0 — The dashboard opens on sign-ins, with pages for devices and where people connected from

- The control panel's dashboard now opens on Logins. Pick a window along the top — the last hour, seven hours, a day, a week, a month, or a start and end of your own — and everything below follows it: cards for attempts, successes, failures and blocked addresses, each compared with the window before it, a chart of successful and failed sign-ins, and the sign-ins themselves in a table.
- A row in that table opens. It shows the address with the person under it, the sign-in method as an icon you can hover for its name, and the result; the arrow at the start opens the whole record underneath — the event, the logged detail, the exact time, and everything known about the address. Sort by address, person, method or time, and choose 10, 20, 50 or 100 rows to a page; it remembers which you picked.
- With an AbuseIPDB key set under Security, each row also carries a shield whose colour is the signal: green for a clean address, amber for one with some history, red for one the community calls abusive, and a house for your own network. Nothing is sent to AbuseIPDB unless you press Check on an address, and an address inside your own house is never sent at all. The Blocked IPs page now shows the country and network operator alongside the score.
- A new Devices page counts every device signed in to the house — displays, phones, tablets and computers — and lists them: what the device is, whose account it is signed in to, where it last connected from, when it was last seen, and when its sign-in runs out.
- A new Locations page draws a world map of where sign-ins came from, with a table of countries beside it and a line under the map that reconciles the total: how many the map could place, how many came from your own network, and how many no database could place. Countries are worked out on your own server from a database file kept with your data — about 9 MB, fetched with one press — so no address is ever sent anywhere to draw the map.
- That database is yours to choose. For town-level detail, download any city database you like and hand it over by pasting its link or picking the file; towns then appear as dots on the map. And because a home network has no country to look up, you can mark where home is by clicking a map, and your own connections get a dot of their own.

## 3.10.5 — An email address is no longer refused for the space around it

- Signing in with an address that carries a stray space — pasted out of a message, or with the space a phone keyboard adds after the tap — used to be turned away as though the address were misspelt. The space is now trimmed before the address is checked, so "you@example.com " simply works. The same applies when setting the server up for the first time, and when an administrator adds or edits someone. A space in the middle of an address is still wrong, and still refused.

## 3.10.4 — The Listen button stands out, and every icon is freshly drawn

- On a phone, the row of actions along the top of a book, audiobook or photo used to wrap onto a second line. It now holds six icons at most and anything further along drops into the ⋮ menu, so the bar stays on one row. Listen (or Read) is picked out in gold, so the thing you came to do stands out from the icons around it.
- Opening a photo on a phone now matches the book pages: no title across the top, and a back arrow at the left instead of a close button at the right. On a desktop the title and close button are unchanged.
- The interface icons have been updated to the current release of the icon set that draws them. Around sixty are redrawn — the calendar, clock, camera, download arrow and others are a little cleaner and more consistent with each other. Everything still means what it did before; nothing moved.
- Housekeeping under the surface: the library that checks the shape of everything sent to the server moved to its current major release. Wherever it now words a rejection more technically than before, the friendlier wording was kept — a form field you left blank still simply says "Required".

## 3.10.3 — Stronger two-factor secrets — authenticator users need to set theirs up again

- **If you sign in with an authenticator app, you have to set it up again after this update.** Two-factor secrets are now 160-bit, twice the length of the ones this app issued before and the size RFC 4226 recommends; the library that checks your codes no longer accepts the shorter kind at all. Your existing app entry will stop being accepted, and the sign-in screen will say so rather than just calling your code wrong. Sign in with one of your backup codes, then in Profile → Security turn two-factor off and set it up again to scan a fresh QR code. If you're on your home network, you may not be asked for a code at all — sign in as usual and go straight to setting it up again. If you have no backup codes left, an administrator can reset two-factor for your account from Members → Users.
- Anyone receiving their codes by email is unaffected — there's no shared secret involved, so nothing changes and there's nothing to redo.
- Under the surface this moves two-factor onto the current release of the library that generates and checks the codes. The tolerance for a phone clock that runs slightly fast or slow is unchanged at ±30 seconds, and codes with a space in the middle are still accepted.

## 3.10.2 — The System page grows into a dashboard, and the library starts counting what gets played

- Overview → System is now Overview → Dashboard: the same server-health numbers, plus a row of tabs for Activity (logins, uploads, downloads and deletes charted over the last two weeks, plus storage used), Logins (a breakdown by sign-in method, and a table of who signed in from where), Content activity (recent uploads, downloads, deletes, reads, plays and views in one list), and Reading and playback (what's in progress right now for every member). Real tabs, not a dropdown — old links to the System page still work.
- Playing an audiobook, reading an ebook, or opening a photo in the gallery is now recorded the same way a download always was — at most once every 30 minutes per item, so ordinary use doesn't flood the log — which is what feeds the new dashboard's numbers and shows up searchable in Logs alongside everything else.

## 3.10.1 — Toolbars that fit your phone, and photos that open without their notes already up

- On the phone app, a book or audiobook's toolbar used to lay out every icon in a single row that ran off the edge of the screen. Listen (or Read) now sits right after the back arrow, and everything that doesn't fit — Add to collection, Mark finished, Reset progress, and whichever of Edit, Download, Send to e-reader, Share, or Delete are left over — tucks under a new ⋮ menu, so the whole bar stays on one line.
- The photo viewer's toolbar gets the same fix: on a phone it now stays within the screen instead of spilling off the side, with Add to collection and any leftover actions folded into the same kind of ⋮ menu.
- Opening a photo on the phone app no longer immediately covers it edge-to-edge with the details panel — that panel opened by default because it's handy on a bigger screen, but on a phone it left barely any of the photo visible. Tap the ⓘ button when you want it; the photo itself is what opens now.

## 3.10.0 — It takes a code to drop two-factor, and shared photos forget where they were

- Turning off two-factor, minting fresh backup codes, or changing your sign-in email now asks for a current second factor — an authenticator code or a backup code — not just your password. A stolen password used from a live session could quietly strip the second factor or move your login to an address the thief controls; now the one wall meant to stand when a password has already fallen can't be pulled down with that same password. Accounts that never turned two-factor on are unaffected, and the disable, backup-code, and change-email screens simply gain a code field when you have it on.
- A photo shared with a guest link no longer carries the hidden data your camera wrote into it — the timestamp, the camera model, and above all the GPS coordinates, which for a picture taken at home are your address. Shared photos are now re-encoded on the way out with that metadata dropped, so a link you hand a relative shows them the picture and nothing about where you were standing. If a photo ever can't be safely re-encoded, the link declines it rather than fall back to the original.
- The server no longer runs as root. The container starts privileged just long enough to take ownership of your /config folder, then drops to an ordinary user — PUID/PGID, 1000 by default, or 99:100 on the Unraid template — for everything after. So if a malformed upload ever found a flaw in the image, audio, or e-book tools that parse it, what it landed in would be an unprivileged process, not root with the run of your whole media share. Existing installs are brought over once on the first restart; there is nothing to set.
- Your SMTP password and AbuseIPDB key are now encrypted where they rest, so a backup that finds its way onto a less careful drive is inert rather than a working credential. The key that unseals them is kept out of the backup, so restoring onto a brand-new host means re-entering those two secrets once — the two-factor guide notes this.
- A broader hardening pass sits under the surface: a private library's covers and a book's listening progress can no longer be read across accounts by guessing an id, saved-token and share links are masked in the server log, the in-app guides are sanitized before they render, session and two-factor cookies wear a stricter same-host prefix over HTTPS, unknown addresses behind a misconfigured proxy are treated as untrusted rather than waved in, and the bundled image, archive, and web libraries are moved to their patched releases.

## 3.9.0 — Blocks that can stay for good, and deletions that stay home

- A temporary block can now be made permanent without retyping anything. Automatic blocks expire on their own — the right default for the random noise of the internet — but when the same address keeps coming back, the Blocked IPs page now offers an ∞ button on any block that would expire: one confirmation and it stays until you remove it. The block keeps its history — the reason still says what was counted and when — and it works on an already-expired row too, re-arming it on the spot.
- The app can now ask the internet's opinion of an address it has already caught. Paste a free AbuseIPDB key under Security → Policies and every address that trips the auto-block is looked up against their community abuse database, its confidence score shown right on the Blocked IPs page — "100% abuse confidence · 4,213 reports" turns a cryptic row into an obvious decision — with a button to check any blocked address on demand. If the score crosses a threshold you control (90 out of 100, unless you say otherwise), the automatic block simply keeps no expiry: a known-abusive address doesn't get a second visit an hour later. This is off until you add a key, only addresses the app already flagged are ever sent anywhere, answers are remembered for a day, and your own manual decisions are never rewritten.
- A new policy keeps deletions at home: switch on "Allow deletions only from trusted networks" and deleting anything — items, files, emptying the Recycle Bin, clearing duplicates, restoring a backup over the live database — is refused from outside the networks you trust, for every account, admins included. The point is what a stolen password can no longer do from the internet: browse, listen, upload, edit, yes — destroy the library, no. Signing out a suspicious device or revoking a token still works from anywhere, because those protect the account rather than endanger it. Off by default; the page warns you if you switch it on with no trusted networks defined.
- The scanner sweeps every internet-facing server sees are answered more curtly. The list of probe paths that get a bare 404 — and count toward blocking their sender — now also covers requests for YAML configuration, private key files, credential JSON, GraphQL endpoints, and web-server status pages, none of which this app has ever served. And an unknown API address now answers with a proper "not found" instead of politely handing the whole app shell to whoever asked.
- The two-factor and control-panel guides describe the new switches, and the control panel's search finds them under words like "permanent", "reputation", "abuseipdb" or "deletion protection".

## 3.8.1 — A blocked visitor gets a real page, and expired blocks say so

- A browser opening the app from a blocked address used to be shown the refusal as raw JSON on a white page. It now gets a small page that says what happened in words: the network is blocked after repeated failed sign-ins or suspicious requests, automatic blocks expire on their own, and a member of the household can wait, switch networks, or ask their administrator. It deliberately says no more than that — not why or for how long, which stays in the admin's event log and email. The app itself and other API callers still get the JSON they can show inline, so the sign-in form's error message is unchanged.
- An automatic block that has run out its cooldown stays in the Blocked IPs list — only its enforcement stops — and it used to sit there looking exactly like an active block unless you read the date closely. Expired rows now wear an Expired badge, judged by the same clock the enforcement uses, and their remove button says what it now does: tidy the list, not unblock anyone. The page's description explains the lifecycle outright.
- A guessed invite link now counts against its source address the same way guessed share links, reader tokens, and device codes do, feeding the automatic IP block. A used, revoked, or expired invite — a stale link someone in the household legitimately held — still counts for nothing.

## 3.8.0 — A second factor from outside, and blocks that say what they counted

- A new security policy — Control panel → Security → Policies → Two-factor sign-in — makes a password alone not enough to sign in from outside your trusted networks. Accounts with two-factor set up are asked for their usual code; accounts without get a one-time code emailed to their sign-in address, no setup needed. Everything else the app defends with — lockout, rate limits, the IP auto-block — guards against someone guessing a password; this is the wall that still stands when someone shows up with a correct one. At home, on a trusted network, nothing changes, and passkey sign-ins already count as two factors.
- The policy plays it straight about its edges. Turning it on lists exactly which accounts have no second factor set up and what will happen to them. If the server can't send email, an account without two-factor is refused from outside — with a message saying to sign in from home and set one up — rather than waved through, because the policy's whole promise is that a password alone is never enough. And behind a reverse proxy with TRUST_PROXY_HOPS unset, where the server can't tell who is inside, it asks everyone for the factor instead of guessing.
- When an IP gets automatically blocked, the block now says what it actually counted — "15 scanner probes and 6 failed sign-ins" — instead of calling everything a failed sign-in. The reason on the Blocked IPs page, the admin email, and a new entry in the event log all tell the same story, so a block finally shows up in the log at all (it never did before). When no password was ever tried, the email says so outright: an automated scanner sweeping for software you don't run, the kind every internet-facing server sees — the block expires on its own and nothing else is needed.
- The two-factor and exposing-to-the-internet guides describe the new policy, and the control panel's search finds it under words like "mfa", "2fa" or "require second factor".

## 3.7.6 — Book actions move up top, and tags become tinted pills

- Everything you can do to a book or ebook — favorite it, edit its details, download it, send it to an e-reader, add it to a collection, share it, delete it — now sits in one row at the top of its page, right beside Back, instead of mid-page under the description. It's the arrangement an open album in the Gallery has always had, so every "one thing open" page now reads alike: Back on the left, the thing's actions beside it. Start listening and Read stay big and by the cover — the action you came for doesn't hide among the housekeeping.
- Those buttons now also look like the Gallery's: one square icon-button style everywhere, replacing the round pills the book and family pages carried. Nothing lost in the translation — a favorited book still fills its heart in rose, a book saved for offline still shows mint.
- A book's category and tags under the cover are now small tinted pills — gold for the category, mint for tags — instead of the gray boxes they were, and they've stopped pretending every name is short: an overlong tag is cut with an ellipsis, and pointing at it shows the full name.

## 3.7.5 — Search folders by name, and catch a folder copied into itself

- Searching in the gallery's Folders view now searches folder names, and stays in Folders. Typing there used to jump you into the Timeline and search the photos — an answer to a question nobody standing in a folder tree was asking. The search covers the whole tree, not just the level on screen, so a folder buried years deep is findable by name alone; results show where each folder sits and how much it holds, and clicking one opens it. The Timeline still searches photos, and filters still take you there — a folder tree can't show "only videos from 2019".
- Duplicate cleanup now catches a folder copied into its own parent. The commonest sync-client mess — a folder holding a copy of itself, the two differing by a stray frame or two — produced no folder answer at all: the identical tier can't pair a folder with its parent, the stored-elsewhere tier needs every last photo covered, and the overlap tier skipped nested pairs on the assumption the other two had it. Now it appears as an overlap: only the shared copies leave one side, and the stray each side holds alone survives. Re-run the scan on an open cleanup to see them.
- The cleanup's results can be sorted — Largest first, as always, or Most copies first, which surfaces the sets with the most files to clear even when they reclaim little space. The order applies within each section, so folders still come before files and certain before uncertain.
- A photo's details now name the library it belongs to, under the folder. The folder alone can't say which copy you're looking at when two libraries carry the same folder shapes — and if you're using duplicate cleanup, yours do.

## 3.7.4 — See and change where deleted files go, from the Recycle Bin itself

- The Recycle Bin's location — one shared folder, or each library's own hidden .trash — could only be seen and changed from Library → Storage, which nobody standing in the bin thinks to visit. The bin now says it itself: an empty bin states where deleted files will go, and the bin's settings (the gear by the search box) show the location alongside the retention clocks, with a Change location button right there. Same rules as before — the location only changes while the bin is empty, and nothing already deleted ever moves.
- It is the same editor in both places, not a copy: the folder picker still offers only folders the server can actually reach, and the guidance about keeping the bin on the same disk as your libraries reads identically whichever page you came from. The control panel's search now also finds the location setting from words like "recycle bin folder" or "bin path".

## 3.7.3 — Backups carry your covers again, and duplicate cleanup stops guessing wrong

- Backups were quietly leaving out every cover if your thumbnail store was set in the app (Control panel → Library → Storage) rather than through the THUMBNAIL_PATH environment variable — the backup page read only the environment, said "no thumbnail path configured" while one was plainly configured, and still labelled the result "Full (DB + covers)". It now reads the same setting everything else does, backs up the covers from where they actually are, and restores them to where the app will actually look. If your Storage page names a custom path, check one backup made after this update — earlier "full" backups from such a setup carry no covers.
- Duplicate cleanup no longer proposes deleting the only good copy of a photo. Film scanners write a low-resolution index scan beside each full-size frame and stamp the camera model on the index scan only, so judged on metadata the thumbnail won — and the app suggested keeping a 147 KB preview over the 1.4 MB photograph it came from. A copy holding under a quarter of the pixels of the best in its set now loses to it no matter what metadata it carries, because pixels are the one thing no other copy can give back; the camera info and date follow the surviving photo instead of vanishing with the preview. Re-run the scan on an open cleanup to get the corrected choices.
- Every result in a cleanup now wears a little dial, from green to red: how carefully to look before letting it through. Byte-identical copies read "No risk" — whichever is kept, the picture is exactly the same. Copies that merely look alike climb to "Low risk", "Worth a look" or "Check first", depending on whether anything you did — tags, albums, folder rules — stood behind the choice, and on how much the pictures can be trusted to be the same shot. The full sentence behind the reading is on the dial's tooltip.
- Each copy on a card now shows its file size and pixel dimensions — on identical sets too, where the sameness of the numbers is the reassurance. Where one copy is a fraction of the biggest, its tile says so outright ("8× smaller"): a quiet note on a copy being deleted, a red warning on one being kept. And if your own clicks would delete a copy much larger than the one being kept, the card says that in words before you do it — pixels can't be got back.
- Also fixed: the backup page's note about a missing thumbnail store now links to the Storage page instead of misreporting the situation, and a "Kept on a guess" badge stays honest — a keeper chosen because the other copy was a low-resolution preview is reported as the guess it is, not as your own decision.

## 3.7.2 — Restore just the database, and find out why a sign-in really failed

- Restoring a backup now asks whether to put the cover art back as well. It's on by default, exactly as before. Turning it off restores only the database and leaves the covers you have alone — quicker, since on a full backup the covers are most of the archive, and usually what you want, because the cache on disk is generally holding the same art the backup is carrying.
- A failed sign-in now says in the activity log why it failed: a wrong password, an address with no account behind it, a deleted account, or a deactivated one. A mistyped email and a wrong password used to read exactly alike, and they behave nothing alike — the lockout counts against the address that was typed, so one transposed letter locks out an email that appears nowhere in your user list, while the real account sits there unlocked, apparently refusing a password that is perfectly correct. The sign-in screen still says only "Invalid email or password": this is for the log, which only administrators can read.
- For the same reason, the email you're sent when an address is locked out now tells you when that address has no account at all — nothing of yours is locked, and the likeliest explanation is someone in the house typing their own email slightly wrong.

## 3.7.1 — Restore a backup bigger than 2 GB, and get a locked-out account back

- Restoring a full backup larger than 2 GB failed outright, with "File size … is greater than 2 GiB" — and a backup that carries your covers passes 2 GB quickly, so this hit the backups most worth having. The archive is now read a piece at a time instead of being loaded whole into memory, and its size no longer decides whether it can be restored. Uploading a backup from your computer had the same ceiling and no longer does.
- Deleting an account used to keep its email address for itself. Creating a new account with that address answered "An account with this email already exists" while no such account was anywhere on the page — an argument with something invisible, and no way out of it. The address is accepted now: the new account takes the deleted one's place, so anything it still owns, like a library or a collection, comes with it, and its old two-factor setup and passkeys are removed, since only the new password is meant to open it. You're told when that happens.
- "Clear sign-in lockout" is no longer greyed out. Whether an account is locked is worked out from its recent failed sign-ins each time the user list loads, so the answer went stale while you were reading it — and the one action that could help was disabled exactly when it was needed. It's always available now, and clearing a lockout that isn't there costs nothing.
- Giving someone a new password now clears their lockout too. A new password is no use to someone the server is still refusing, and waiting out the lock reads as the reset having failed. Deleting an account clears it as well: failed sign-ins are counted against the email address rather than the account, so a lock could otherwise outlive the account and meet whoever was given that address next.

## 3.7.0 — Set how big your photos are, and reach the rest of the gallery from anywhere in it

- The gallery has a View button now, next to Filter and Sort. Tile size — Small, Medium or Large — decides how much of a year fits on screen at once: small for hunting through it, large for actually looking at the photos. It applies to the timeline and to an open folder, and it is remembered, so it is a decision you make once rather than every visit.
- The same menu turns the date headings off. Group by day is still how the timeline arrives; One continuous grid runs every photo together as a single wall, which reads better when you are scrolling for a picture rather than for a date. Picking several still works there — use Select in the toolbar, since there are no day headings to tick.
- On a phone, the Browse menu now sits beside the search box on every gallery view: Timeline, Memories, Albums, Slideshows, Folders, People and Map. It used to ride the toolbar, which People has none of, so that one view had no way of reaching any of the others.
- Also on a phone, a Back button is now the arrow on its own. "Back to slideshows" is more words than a 375-pixel row has to spare, and it was crowding out the controls it shares that line with. It still says where it goes when a screen reader reads it out.

## 3.6.1 — Choose how long remote linking stays open, and a tidier user list

- Allowing someone to link a device from outside now asks how long for — anything from 1 to 60 minutes, still defaulting to the hour. If you're on the phone with them while they set the screen up, five minutes is plenty and leaves nothing open behind you. It still ends the moment they link a device.
- The user list under Members has been cleaned up. Each account's seven action buttons — a row of unlabelled icons whose meaning lived in tooltips — are now one ⋮ menu where every action is written out, and an action you can't use says why ("This user has no passkeys"). Rows are about half as tall as a result: names, badges and email no longer wrap onto three lines each, and the space the buttons were holding went back to the name column, which had been truncating.
- The row menu also opens properly now. It used to be cut off by the edge of the table it lived in; it escapes the grid entirely, flips above the row when there's no space below, and follows the row if you scroll while it's open.

## 3.6.0 — Let one person link one device from outside the house, for one hour

- Linking a TV or display has always been refused from outside your home network — the setting that allowed it was all-or-nothing, permanently, for everybody. There's a better way now: from Control panel → Members → Users, allow a single person to link a single device from anywhere, for one hour. Their row shows how long is left and cancels it with the same button, and it closes itself as soon as they link something. Grant it as often as you need; each grant is worth one device.
- Away from home with nothing open, the sign-in screen simply doesn't offer to link a device any more, instead of offering it and refusing. Approving still takes the person's own password, the device still can't reach the control panel or authorize other devices, and you're emailed when a window you opened gets used.
- If your server sits behind a reverse proxy with TRUST_PROXY_HOPS unset, every visitor looks like it's on your home network — so device linking refuses everything in that state rather than treating the internet as your living room. An open window is an explicit decision that location doesn't matter for the next hour, so it goes through anyway.

## 3.5.0 — Sign a TV in by scanning a code, instead of typing a password with a remote

- A television, wall display or kiosk can now be signed in without typing anything on it. The screen shows a QR code and a short code; you scan it with your phone, check the code matches, enter your password, and the screen signs itself in. Your phone must be on the same network as the server — it says so on the screen, because that's the one thing that otherwise fails silently.
- Linked screens are deliberately less powerful than the account behind them: a linked display can't open the control panel even when the account is an administrator's, and it can't authorize further devices. It stays signed in for a year rather than a fortnight, because a wall display that logs itself out every two weeks needs a human with a remote control — the exact chore this removes.
- Profile → Devices is now a real list of everywhere your account is signed in. Linked screens sit at the top with the date they were linked and where they were last used; rename one, or revoke it and it's signed out on its next request. Your ordinary browser sign-ins are in the same list, folded away, and can be signed out the same way. You're emailed whenever a device is linked to your account.
- By default only devices on your home network can ask to be linked, which is what stops someone elsewhere from starting a request and talking a household member into approving it. Admins can widen that under Control panel → Security → Policies. If the server sits behind a reverse proxy with TRUST_PROXY_HOPS unset, every visitor looks local — so linking refuses entirely until that's set, rather than quietly treating the whole internet as your living room.

## 3.4.3 — Every open album, slideshow and person looks and works the same way now

- Opening an album, a slideshow or a person now shows the same thing: a compact row of icons — Back plus every action, no page title or toolbar competing for space — above a cover, a name, and a count. Rename sits right next to the name instead of hiding in the row. All three can also have their cover photo set by hand now, including people (pick one of their photos and it also picks the sharpest matching face crop from it), not just albums and slideshows.
- Slideshows now leads with what you might create — suggested slideshows sit above your own, capped to one scrollable row instead of a wall of tiles, and it scrolls sideways in the app too. The explanatory paragraphs under both sections are gone; the sections speak for themselves.
- People dropped its Filter/Upload row and the "Face recognition" button — turning it on, rescanning, or clearing a library's face data all happen from Control Panel → Libraries now, which already had the same controls.

## 3.4.2 — Gallery's library picker moved into Filter too

- Gallery's own library dropdown is gone — which libraries a view draws from is a Filter facet now, the same as Audiobooks and Ebooks, and it's multi-select: narrow to two libraries and see both at once instead of one at a time. Timeline, Folders, Memories, People and Map all gained it; Albums and Slideshows never scoped by library in the first place, so they're unchanged. Folders' rescan still needs exactly one library, so its button now appears only when the filter narrows to a single one.

## 3.4.1 — An open album shows what it can do in one place instead of three

- Opening an album used to show its own breadcrumb, its own three-dot menu, and its own Sort and Select buttons, sitting apart from the toolbar and styled differently from it — three places carrying what one album lets you do. It's one row now: Sort, then Slideshow and Share (what you reach for most), then an "Album" menu holding Rename, Set cover photo, Download and Delete, then Select — the same shape as every other page's toolbar. The breadcrumb is gone; "Back to albums" in the toolbar already said where you were.

## 3.4.0 — One toolbar for Audiobooks, Ebooks and Gallery, and an A–Z that reads Cyrillic

- Audiobooks, Ebooks and Gallery now share one toolbar instead of three near-identical copies of the same row. Filter, Sort and View say what they're doing rather than making you open them to find out — Sort shows the order the list is actually in, Filter shows how many things are narrowed, and a divider separates what changes the view from what acts on it (Select, Upload, and each page's own tools). Selecting books or photos swaps that row in place instead of pushing a second bar under it, and the card stays pinned while you work. On a phone, the row drops its labels down to icons and Gallery's eleven-verb selection does the same a little earlier, so nothing ever runs off the edge of the screen.
- Choosing which library to browse moved into Filter on Audiobooks and Ebooks, and it's no longer one-or-all: pick two libraries and the list shows both, narrowing within what you can already see rather than a separate picker bolted on the side. Gallery keeps its own picker for now — a folder tree and a rescan still mean one library at a time.
- An A–Z strip sits under the toolbar on Audiobooks, Ebooks, Authors, Narrators and Series, and it understands more than the alphabet it was built with: a library mixing Latin and Cyrillic titles gets an English/Русский switch, each showing only the letters something is actually filed under. Getting there meant fixing how those titles sort in the first place — Ё used to sort above А by raw character code, so a shelf of Cyrillic titles opened in the wrong order without anyone touching the alphabet strip at all.
- The Recycle Bin users' Actions column now fits every action without a horizontal scrollbar — it was sized for five buttons after a sixth joined the row. Session timestamps in Members do the same: the date and time now sit on two short lines instead of one that didn't fit.

## 3.3.3 — A network that blocks the app now says so, instead of looking like a failed sign-in

- Sign in from an office, school, hotel or airport network and it can fail for a reason that has nothing to do with your password or your server. Those networks run a security gateway that inspects every request, and a home server's domain is usually filed as "uncategorised" — which some gateways block outright, answering the browser themselves with their own refusal page. The page still loads, because it comes from the browser's cache, and only the calls to the server are stopped, so the app looked broken and the sign-in looked wrong. It is recognised now: the sign-in screen says the network is blocking it and names the address to allow, and the small pill at the top reads "Blocked by this network" rather than "Server not responding". Nothing changes on the server — the request never reaches it. The new section at the end of the Exposing your library to the internet guide covers what to do about it, including how to get the domain reclassified.
- A blocked request no longer hides what you have already downloaded. Downloaded books and photos are kept for exactly this, but a gateway's refusal used to read as the server saying no, and the app would show the refusal instead of the copy sitting on the device.
- Every sign-in screen now shows which version it is running, under the panel — the sign-in form, the two-factor step, an invite, and first-run setup. When one device is behaving differently from another, this is the first thing worth comparing, and until now you had to sign in to find it.

## 3.3.2 — A memory dated a couple of days out no longer goes missing

- Memories stops losing a year because its photos are dated a day or two off. It looked for photos taken on exactly today's date, and only if it found none in any year at all would it widen to within three days — so a single year matching the date exactly was enough to stop every other year from ever being looked for. The photos that suffer are the old ones: a scan carries the date written on the sleeve, or the day it was scanned, rather than the moment the shutter went. Every year is now judged on its own. A year with photos on the day shows those; a year that is merely close shows those and says "Around August 11" rather than claiming the day itself, and the row is still titled by its best match. On one library this turned an August 11 that had been showing 16 photos from a single year into 32 from three.
- The Gallery's search box now appears only where it searches something. It sat on all seven views but worked on just the Timeline and Folders, so on Albums, Slideshows, People, Memories and the Map it quietly swallowed whatever you typed. It is gone from Memories and the Map, which have nothing to search, and on Albums, Slideshows and People it now filters that list by name as you type. Filter and Sort follow the same rule and appear only where there are photos for them to narrow. What you type no longer follows you from one view to the next, because the same box means a different thing in each.

## 3.3.1 — Filter and sort moved down beside the library they narrow

- On the main Audiobooks, Ebooks and Gallery pages, the filter, sort and Select buttons have left the row carrying the page title and joined the strip below it — the one holding the library picker. They narrow whatever that picker has chosen, and they were sitting a row away from it. Upload stayed where it was: it adds to a library rather than choosing among what is already in one. None of them do anything different, and on a phone the strip wraps so they sit under the picker rather than squeezing in beside it.
- The Gallery's Play button has gone from that strip. Playing a set of photos is now offered where there is a set to play — inside an album, and on a saved slideshow — rather than from a button carried by every screen. It also means the Timeline, a folder and Memories no longer offer to play themselves; open an album or a slideshow to do that.

## 3.3.0 — A menu of its own for each part of the library, and one header on every page

- Each part of the library keeps its own menu now. Open Audiobooks, Ebooks, the Gallery or the Family Tree and the list down the left becomes that section's: Authors, Series, Narrators and Categories under the book sections; Timeline, Memories, Albums, Slideshows, Folders, People and Map under the Gallery; the chart, everyone in it, and the family names they are grouped under, under the Family Tree. Home stays at the top of every one of them, with Settings and your profile at the foot, so nothing is further away than it was. The rows of tabs these pages used to carry across the top are gone — they said the same thing from a place that was competing with the search box and the filters beside it.
- Every view in the Gallery is a page you can link to. Albums, Slideshows, Folders, People, the Map and Memories each have an address of their own, so one can be bookmarked, opened in a new tab, or sent to someone — and the browser's Back button steps between them the way it does everywhere else, instead of dropping you out of the Gallery altogether. Until now they were all the same address wearing different contents, which is why none of that worked.
- Every browse page wears the same header. The search box used to change size and place depending on which page you were on — large and beside the title on the main Audiobooks and Ebooks pages, small and below it on Authors, Narrators and Series — and the button that creates something turned up in three different spots. It is one arrangement on all of them now: the page's name and count on the left, then search, filters, sort, and last the one Create button. Categories gained a search it never had, and the Gallery's views name themselves at the top of the page rather than all calling themselves Gallery.
- Following a person out of a section and back no longer loses your place in it. Opening an author from the Ebooks list used to drop you into a page wearing the main menu, and coming back left you somewhere subtly different from where you started; the person's page now keeps the section's own menu, and Back returns you to the list you left.
- The Family Tree has a menu of its own for the first time. Its three pages — the chart, everyone in it, and the family names — could already reach one another, but only through links tucked into each page's header with a "Back to the tree" above them. They are one list on the left now, and a person's profile and their photos keep it on screen instead of falling back to the main menu.

## 3.2.0 — Give the movie's opening card your own words and a photo behind them

- The card a slideshow movie opens on is yours to write. Until now it was one fixed thing — the slideshow's name and how many photos were in it, white on black, for three seconds — and there was nothing to change about it. Open a slideshow and you will find Title card beside Music: whether the movie opens on a card at all, what it says, what the second line says (the photo count as before, a line of your own such as a place and a month, or nothing), and how long it stays before the first photo arrives.
- It no longer has to sit on black. The card can sit on one of the slideshow's own photos, on that photo blurred so it reads as colour and light rather than a picture competing with your title, or on a collage tiled from a dozen of them, taken from across the whole slideshow rather than off the front of it. Where you pick a single photo, every slide is offered as a thumbnail to choose from. Whatever is behind the words is darkened and the letters are given a dark edge, so a title still reads over a bright sky.
- You are shown the card as you build it. The panel draws the real thing — the same picture the movie will open with, only smaller — and redraws it as you change anything, because choosing a background you cannot see is guesswork. Videos cannot be used behind a title: a photo is a picture already, while a film has to be unpacked to find one, so slideshows made only of videos keep the black card.
- Slideshows you already have are untouched and will render exactly the movie they rendered before: every one of these settings starts out as the card the last version drew.

## 3.1.2 — A limit of its own on the one address strangers can reach

- The single address that answers without being signed in — the one the app asks, before anything else, whether the server is there and whether it has been set up yet — now has a request limit of its own. Everything else reachable without an account already had one; this was relying on the server-wide ceiling instead, which is a much larger number and shared with all your ordinary browsing. Nobody will notice the difference: the allowance is set well above what a houseful of open tabs asks for, and the app leans on that same address every few seconds to tell the difference between the server being down and your phone having no signal — which is what the little Offline marker is reading when it appears.

## 3.1.1 — Add a folder of slideshow music in one go

- Slideshow music takes several files at once. The picker used to accept one track per visit, so putting a handful of beds on the server meant opening the dialog, choosing, waiting, and starting again. Select as many as you like and they go up together. If a name is already in your list it is left alone rather than added a second time — the picker lists tracks by name, so a duplicate would be two rows you could not tell apart, and that holds whether the copy is spelled differently or is simply the same piece in another format. Nothing is refused for it: choosing a folder where three of five are already there adds the other two and tells you which it skipped.
- The Recycle Bin's settings button no longer disappears when the bin is empty. It sat in the row of controls above the deleted items, and that row is only drawn when there is something to act on — so the one setting that is not about any particular item, how long things are kept, went with the last item you restored. It now sits beside the search box at the top of the page, where it stays put.

## 3.1.0 — Sign in with a fingerprint, and mail that looks like it came from somewhere

- You can sign in with a passkey — your fingerprint, your face, or the PIN you unlock your phone with — instead of typing a password. Add one under Profile, then Security, and from then on the sign-in screen has a button that asks your device instead of asking you. There is no email to type: your phone already knows which account it holds. Nothing about the passkey leaves the device, so there is no password to steal, and it only works on the real address of your library, so a convincing fake page cannot borrow it. If you use two-factor, a passkey does not ask for a code on top: your device checked it was you before it would sign anything, which is the same two things the code was there to establish. Your password and your codes carry on working exactly as before, and they are how you get back in if you lose every device. Passkeys need the library to be reached over https at a domain name — on a home network reached by its address on the network, browsers do not allow them at all, and the panel says so rather than offering a button that could not work.
- An administrator can remove someone's passkeys from the control panel, under Members, for the case where every device that held one is gone. It leaves their password and two-factor untouched; they sign in the old way and add a new one.
- Every email the server sends has been rewritten to one house style — sign-in codes, security alerts, the note that something was shared with you, a book sent to your e-reader. Each is now written once and sent as both a formatted message and a plain-text one, so what arrives in a mail app that refuses formatting says the same thing rather than something that drifted apart from it years ago. They carry no images loaded from the server, which means nothing to load and nothing that reports back when you open them.
- The switch for whether the server may email members about routine goings-on has moved out of the email settings and into a Notifications page of its own, under Settings. Whether mail can be sent and whether it should be are different questions, and an administrator who set up a mail server so that security alerts would arrive had not thereby agreed to email five family members about everyday activity. Everything on the new page starts off, and the page explains itself where there is no mail server to send through.
- In the duplicate cleanup wizard, the folders you can leave instructions on are listed biggest first. An instruction on a folder of four photos settles almost nothing and there are usually hundreds of those, while the handful holding thousands are where choosing which copy to keep actually decides something — so those are at the top now instead of wherever the folder path happened to put them. The paragraph that used to sit above the list, explaining that instructions belong to this cleanup alone and that Clear never empties a folder, is now an i beside the heading: there to read the first time through, out of the way afterwards.

## 3.0.8 — Told when something is shared with you, and an A to Z for the authors

- When someone shares a photo, a book or an album with you, you are sent an email about it. Until now it simply appeared under Shared with me and you found it whenever you next happened to look, which in a quiet week could be never. The message says who shared what, and when your access runs out if it ever does. It carries no photo and no file, so it is still your account that opens them. Sharing thirty photos at once is one message rather than thirty, and sharing something again with someone who already has it says nothing at all. An administrator can switch the whole thing off under Settings, then Email.
- The Authors page has an A to Z along the top, and a choice between filing people by their first name or their last. Choosing Last name puts Ursula K. Le Guin under G and orders the page by surname. Letters nobody is filed under go quiet rather than disappearing, so the row does not shuffle about underneath you as you narrow things down, and there is a library filter too where you have more than one.
- Moving between pages no longer flashes the sign-in screen at you. Each page is fetched the first time you open it, and while that was happening the app drew the same background it uses to ask for your password — for a fraction of a second, but often enough to look as though you had been signed out. The page you are on now stays put until the next one is ready. Reloading is the same story: the app appears straight away rather than passing through the sign-in scene on its way.
- The list of users in the control panel no longer slides sideways. The five buttons at the end of each row needed more room than the column had, so they hung over the edge and dragged a scrollbar in with them, and the date each person joined was being cut off part-way through for the same reason. On a narrower window the list now sets a column aside at a time rather than becoming something you scroll.
- In the duplicate cleanup wizard the library switches line up in a straight column. A padlock appeared only on libraries the app may just read, and simply having one nudged everything on that row out of step with the rows above it. Every library shows one now: closed where files can only be compared, open where they can be cleaned. The wizard is four steps rather than three as well, with what to compare on a page of its own instead of sharing the first one with the library list.

## 3.0.7 — One drawing on the empty family tree, not two

- The badge on the Family Tree page, before anyone has been added, is a single figure again. A small tree was being drawn behind it, and at that size the two ran into one another rather than combining: the head sat on the branch above and merged with the dots either side of it into a row of circles, and the line below came up through the shoulders. The page already draws the branches and the waiting relatives around the badge, so the badge is simply the person it is asking you to add.

## 3.0.6 — Opens faster, and stops sending things you never see

- Signing in used to download the whole application first — the control panel, the family tree, the gallery and the reader — before it could draw the password field. Each screen now arrives when you first open it and is kept from then on, so the opening page is about a third of what it was to fetch. Nothing looks different; there is simply much less of it before anything appears.
- The pictures the app ships with are a fiftieth of the size. The category artwork was full-size photographs being drawn into a space the size of a postage stamp, and there were sixty-nine megabytes of that sort of thing altogether, now three and a half. Nine background scenes that no screen has referred to for some time are gone as well. The artwork on screen is unchanged — this is the same pictures, stored sensibly.
- Everything the server sends as text is compressed on the way out: catalogue pages, settings, the status figures. On a phone away from the house, or a home network busy with a scan, that is typically twenty to thirty times fewer bytes for the same page.
- The What's new list you are reading no longer arrives in full every time you open About. Two hundred releases had accumulated, and all of them were fetched to show you the handful at the top; now the newest ten come with the page and the rest follow when you ask for them.
- Beneath all of that, a good deal of housekeeping with nothing to show for itself: the largest files in the project split up by subject, rules that no longer style anything removed, and the beginnings of a test suite for the interface to sit alongside the one the server already had. None of it changes what the app does, and all of it makes the next change safer to make.

## 3.0.5 — A Recycle Bin you can search, and backups from the start

- The Recycle Bin has a search box, and it looks across names, folders and libraries — so "that holiday one" or "it was in Downloads" both find it. Sorting is a named menu now rather than an unlabelled icon, which is why nobody could find the five orderings that were already there.
- You can also narrow the bin by how long its items are kept. The choices come from the items themselves rather than a fixed list, and each row is measured from its own dates — so a set kept for 180 days by a duplicate cleanup is told apart from one kept for 30 by hand, whatever the settings say today.
- How long things are kept has moved into a Settings dialog on the page, and per page, order and retention into a view one. Items removed by a duplicate cleanup are now badged "duplicate" rather than "cleanup": what the file was, rather than which page took it.
- The setup guide can turn on nightly backups. It sits beside the Recycle Bin step, because both are about getting something back after it has gone — and both are worth answering before there is anything to lose. As with every step there, it writes the same setting Maintenance → Backup does, so it can be changed or undone afterwards.

## 3.0.4 — See the copies, and say which ones stay

- A set of identical files shows the photographs now, not a list of paths. Click one to move it between keep and delete — the choice the scan could only guess at. Keep all of them, keep two of five, or keep none; one click changes one copy and leaves the rest alone. The full-size Compare view works the same way.
- Keeping nothing is allowed, and it means what it says: the picture leaves your library rather than just its spare copies. The card tells you so, and the "delete identical copies" button skips such a set — that button promises every copy it removes has a survivor somewhere, and taking the last one belongs on the card where you can see the decision.
- Copies hold their place when you click them. They used to jump to the front of the row when kept and to the back when not, and the card itself moved too, so the next click could land on a set you had never looked at.
- A folder pair sits side by side again instead of one above the other, shrinking to fit where the card is narrow.
- Comparing two folders is paged rather than building every row at once, which is what that view is for on the big folders. The panel also uses its full height now, and the second Close button at the bottom is gone — the one in the corner was always there.
- On Settings → Overview, the database backup command no longer breaks across two lines mid-command, and the near-identical warning on the cleanup page is no longer cut off before it finishes telling you to look before deleting.

## 3.0.3 — Clear out means clear out

- A folder you marked "clear out" is no longer kept. It was being named as the safe home for other folders — "delete these, the copies are in OneDrive" about the very folder you had asked to empty — and on a real library that was half the results. Clearing a folder now decides the direction: its copies are the ones offered for removal.
- Two things were wrong underneath. The instruction only broke ties when choosing which copy survives, so where a cleared folder was the ONLY other copy it was chosen anyway; it is now ruled out entirely, and a folder covered only by a folder being cleared is simply not called redundant. And folders were claimed for removal deepest-first, so a shallow folder like OneDrive lost every race to the dated folders it duplicated and ended up as their survivor. Cleared folders now go first.
- A folder holding photos that exist nowhere else still cannot be removed whole — it is offered as a partial overlap instead, so its shared copies go and the ones only it has stay. Re-scan an existing cleanup to pick this up; the results it already holds were worked out under the old rule.

## 3.0.2 — The setup guide lets you leave

- Skip for now and Finish work. Both did save your answer — and then walked you straight back to the guide, because the page navigated away on its own while the app still believed the guide was owed to you. The round trip took a moment, so what you saw was a button doing nothing.
- Either button now leaves even when the server refuses to record it. Trapping somebody on a page whose whole purpose is letting them out was the wrong way to fail; when the answer cannot be saved, the guide simply offers itself once more at the next sign-in.
- The password on the guide's email step is sent now. It was collected and quietly dropped, so a mail server that needs one could be set up from Settings → Email but never from the guide.

## 3.0.1 — A setup guide on first sign-in, and folders you browse to

- A setup guide now opens the first time an administrator signs in: storage, the Recycle Bin location, email, sign-in alerts and the default theme, in the order they depend on each other. Two steps stay locked until the one they need is done — the bin has to live inside a container you have approved, and an alert with no mail server behind it reads as nothing having happened.
- It writes through the same settings pages you would use by hand, so nothing in it is your only chance to answer something. Skipping closes it for good rather than asking again at every sign-in, and Settings → About opens it whenever you want it back.
- Folders are browsed rather than typed now — the Recycle Bin location and a library source alike. Both have to be the path the server sees, which under Docker is the path inside the container rather than the host path you know, and both have to already exist. Getting either wrong produced a bare "that folder is missing or not accessible", which was true and no help at all; a picker can only offer folders the server can actually reach.

## 3.0.0 — One page for duplicates, a Recycle Bin you can place and time — and a fresh start

- 3.0.0 is a new install, not an upgrade. It will not open a 2.x database: start from an empty one. Libraries rescan themselves from the files on disk, so what you lose is what was only ever in the database — reading progress, bookmarks, share links, and the family tree. Export the family tree as GEDCOM first; it is the one thing that cannot be rebuilt from your files.
- A new Utilities page: Duplicate cleanup. The same detection as the two pages beside it, held as one saved job instead of a list you happen to be looking at. Choose which libraries to compare, scan once, and work through what it found whenever you like — closing the browser loses nothing, and next week it opens on the same list with the same decisions already made.
- A cleanup works on whole folders OR on single files, never both at once. They are different jobs of work — clearing folders is a few decisions about a great many photos, going through single copies is a great many decisions about a few — and mixed into one list neither gets done, with every folder you clear reshuffling the single-file half underneath it. Run a folder cleanup first; what it leaves behind is what a file cleanup is for.
- An administrator who does not own the cleanup now has two buttons beside the padlock: Take over, which makes it theirs with everything it found intact, and Cancel. Only one cleanup can be active at a time, so one belonging to somebody who has moved on used to hold that slot with nothing on the page to release it.
- One cleanup runs at a time, and it belongs to whoever started it. Another administrator sees it and how far it has got, but cannot change it underneath them; any administrator can finish it, cancel it, or take it over when the person who started it isn't coming back.
- A folder already stored elsewhere is now reported one destination at a time: each card compares one folder with one other folder and says plainly "these 2 photos also sit in 'Holiday 2019'". Copies are usually scattered — one photo survives here, the next there — so a single folder can produce several cards, and each one stands on its own: every photo it offers has its counterpart in the folder named, so you can act on one and leave the rest.
- That replaces a card that named one covering folder for the whole set. When the copies are spread out no single folder covers them except the library's own top folder, which is how this card came to read "Everything in this library" with a note about a place called ".". It was re-worded four times across four releases without being fixed, because the shape of the answer was wrong rather than the wording.
- Nothing is taken on trust when you come back. The moment you confirm a deletion every photo is checked against the library as it stands — still there, same size, same contents, same modification date — and so is the copy it was promised to survive in. If anything has moved on, nothing at all is removed and the card says what changed. That covers a photo deleted somewhere else, a file re-saved by an editor, a library turned read-only since the scan, and the Recycle Bin emptied under a promise.
- Skipping and dismissing are told apart at last. Skip is a note on this cleanup and the next one offers the folder again; "Not the same" is a standing decision no future scan overrules. They used to be one button, so every "I'll deal with that later" quietly became "never show me this again".
- Read-only libraries — external, or with deleting turned off — are compared and never cleaned. A copy kept in one still counts as somewhere the photo survives, so the copies elsewhere can go, and no folder rule can turn that around.
- The Duplicate photos and Duplicate folders pages are gone. They were two views of one scan that belonged to nobody: opening either rebuilt it from scratch, which renumbered every row underneath anyone else looking, and nothing you decided survived the next rebuild. Duplicate cleanup does everything they did and remembers what you told it. Every link either of them ever had lands there.
- Two things they could do did not come across, on purpose. Picking the keeper of a set by hand is now done by telling the cleanup which folders to favour and letting it work the answer out again — one rule for choosing keepers rather than two that can disagree. And a set is cleared whole rather than copy by copy: the copies in a set are the same picture, so choosing between them individually was a question with no answer.
- The weekly duplicate scan is gone too. It existed to keep those pages' list warm; a cleanup reads what it needs when you press Run scan, and only photos that share a size with another photo are ever opened.
- A folder tree that was copied whole is one card, not one per level. Copying "Photos" to "Backup" duplicates every folder inside it too, so a cleanup listed the parents and then every matching subfolder underneath — and clearing the parent left the rest of the cards pointing at folders that had gone with it.
- A cleanup now finds everything the two older pages find, and a few things they don't. It fingerprints on its own when you press Run scan — reading only photos that share a file size with another one, so most of a library is skipped — and it reports all five kinds: identical files, near-identical ones, identical folders, a folder already stored elsewhere, and two folders sharing only some photos.
- Every set says how sure it is, on two separate measures, because they are different questions. How sure we are these are the same picture: identical file, or how far apart the two fingerprints are. And how sure we are about which copy to keep: a real reason — it's in a folder you said to keep, it has your tags, it's the original rather than the copy — or, when everything about them matches, an admitted coin toss. A set can be certain about the first and a toss-up about the second, and it now says so instead of averaging the two into one number that means neither.
- Compare before you delete. A set of copies opens side by side at full size, and two folders open as two scrolling columns, each photo beside the copy it is promised to survive in — with the extras that only one side holds shown as extras rather than quietly paired with something else.
- Sets that are byte-for-byte identical can be cleared in one go. Only those: near-identical sets are judgement calls, and the bulk action refuses to touch them however the page is filtered.
- Near-identical is much more careful than it was. Two frames from one burst are no longer offered as copies of each other — same camera, seconds apart, consecutive numbers is a pair of photographs, not a duplicate — and two unrelated pictures that merely share a tonal layout are graded 'have a look' rather than 'these match'. When a file's name has gained a suffix, the plain one is now the one kept.
- Folder instructions are part of the wizard, and belong to the cleanup. Step 2 lists every folder in the libraries you picked, and each can be set to keep its copies, clear them out, or neither. They start from whatever is saved for the install, then are this cleanup's own — so changing them can't reach into a cleanup someone else is working through. Clearing a folder out never empties it: a photo with no copy anywhere else is nobody's duplicate.
- Deleted items now carry their own date. Each one is given its removal date the moment it goes into the Recycle Bin, and keeps it — so shortening how long things are kept applies to what you delete from then on, and can't bring forward the date on something you were promised a month to think about.
- And there are two clocks: one for things you delete yourself, and a separate, usually shorter one for what a duplicate cleanup removes. A hand delete is a mistake you might only notice weeks later, while a cleanup can put thousands of files in the bin at once. The bin can be filtered by which is which, so one book you deleted by hand can still be found under a cleanup's thousands of photos.
- The Recycle Bin can also live in one folder of your choosing, set on Storage, instead of a hidden .trash inside every library. Anything else reading the same folders — Immich, a backup job, a sync client — indexes that .trash and goes on showing everything you deleted as though it were still there. Best set before you create libraries; afterwards it can only change while the bin is empty, and it wants to be on the same disk, since deleting onto another one copies every byte instead of being an instant rename.

## 2.22.0 — One folder page, and folders that share only some photos

- Duplicate folders and Stored elsewhere were two tabs asking one question about a folder, so you had to check both to answer it. They are one page now, strongest statement first, each kind under its own heading with its own action: identical folders keep one and remove the others, a folder stored elsewhere goes whole. Every address the old tab had still lands here.
- A third kind joins them: folders that share only SOME photos. Half a card re-imported into a new folder, a "best of" pulled from several trips — neither folder equals or contains the other, so nothing used to report them, though they may share hundreds of identical pictures.
- Their action is the narrowest on the page. Only the shared copies on one side go; every photo either folder holds alone stays exactly where it is, and both folders remain. The card says how many photos of its own each side keeps, because "delete" beside a folder name otherwise reads as the whole folder going.
- Which side keeps follows the same rule everywhere now: a library whose files can't be deleted — external, or with deleting turned off — always keeps, ahead of even the folder instructions you have saved, because proposing to delete from it proposes something that cannot happen. When BOTH folders of a pair are protected, the pair is still shown, since knowing about it is worth something, but no deletion is offered.
- What is shared, and which side keeps, are worked out again the moment you confirm — so a library policy or folder instruction changed since the page loaded is honoured rather than ignored.
- A pair whose folders are already answered by one of the stronger kinds is never repeated as a weaker one, a folder is never paired with its own parent, and two shared photos is the minimum: one shared photo is a duplicate photo, which the other page already reports.
- The pager on the folder page said how many matches there were in total where it meant to say which of them you were looking at. It reads "Showing 1–10 of 47" again.

## 2.21.2 — Every copy says which folder and which library it's in

- A copy on Duplicate photos now shows its full folder path and its library, under the filename and size, with the same two icons the folder cards use. It used to show only the folder's last segment — and in a phone backup a name like "2021-10-20" or "SM-G960U" sits under half a dozen different parents, so the tail on its own told two copies apart from nothing, which is the entire job of that line.
- The library is shown even when you have picked one. It used to disappear then, which was reasonable and made the tile change shape depending on the filter above it.

## 2.21.1 — A library's root is a place, not a folder to clear out

- Stored elsewhere could offer a library's own top folder as the thing to remove — a card named ".", whose link opened a folder full of folders with no photos in it, while the note underneath named the folder the copies were really in. It was proposing to empty an entire library. The rule that hides a folder when its parent is also redundant was doing it: the top folder counts as everyone's parent, so it hid the real folder and stood in its place. A library's top folder no longer hides anything inside it, and is itself offered only when nothing narrower is — which is exactly when it is the honest answer, the photos being loose at the top level.
- The same correction on the other side of the card: a library marked "keep photos here" no longer drags its top folder ahead of the actual folder the copies sit in. Both sides now name a folder you can go and open.
- Folder cards are down to three lines — the folder's name, its full path, and the library it's in, each with a small icon. Size, date added and the tags-and-links count have gone: all true, none of them what you are deciding with, and the card's header already says what the folder holds and what clearing it frees.

## 2.21.0 — The duplicate pages send a page, not everything they found

- All three duplicate tabs asked the server for every result it had ever found and then showed you twenty-five of them. On a large library that is a reply describing tens of thousands of photos, rebuilt every time the page opened and every three seconds while a scan ran. Each tab now asks for the page it is showing, and narrowing, ordering and paging happen where the data is.
- That splits the work in two. Deciding WHICH results match and in what order needs a handful of cheap details about each; what a card draws — thumbnails, dimensions, dates, and the counts of tags, albums and people — is needed for the ten or twenty-five on screen. The second kind is now done for those alone. On the folder tabs it is the bigger saving, because the folder a card describes is routinely an entire library.
- "Delete all extras" still covers exactly the sets your filters leave, and still names every one of them explicitly rather than re-deciding at the moment of deletion: the page asks which sets those are, using the same filters it counted with, and the count you confirm is the count that goes.
- Typing in the search box waits a moment before asking, rather than asking on every keystroke.
- On Stored elsewhere, a kept folder that is a whole library now says so and gives the library's name, instead of showing "." as though the photos were at the top of it. The folders the copies are really in are named underneath, as before.

## 2.20.3 — Nothing deletes out of an external library, and the duplicate page stops re-asking

- An external library is one the app reads and does not own. Its files were safe from every delete button in the app EXCEPT the duplicate finders, which went straight to the Recycle Bin machinery without asking whether the library allowed it — and a set of copies routinely spans libraries, so one protected copy in a set was a live delete button over a file that isn't ours. Every path to a deletion now passes the same check, and a library that is external, or simply has deleting turned off, refuses.
- The scan's own suggestion follows suit: where a photo sits in both an ordinary library and one that can't be deleted from, the protected copy is the one kept. It outranks even the folder instructions you've saved, because it isn't a preference — proposing to delete a file the app may not touch is proposing something that cannot happen. Whole folders follow the same rule.
- "Clear out" is no longer offered for a folder in such a library. It means "let this folder's copies go", which is exactly what can't be done there.
- The Duplicate photos page was asking the database nine questions about every copy it showed — one per kind of tag, album, collection and so on — and re-reading your saved folder instructions once per copy on top. It now asks each question once for the whole page. The page loads every set it has found, so this was the difference between a page that opens and one that thinks about it for a while.

## 2.20.2 — Restore all could bring the server to a halt

- Restoring in bulk asked for a full library scan for every single photo put back. Each of those walks the whole library, and they run one after another, so restoring a few hundred photos left the server working through a few hundred complete scans and answering nothing else in the meantime. A bulk restore now starts one scan per library, once, when it has finished.
- Asking for a scan twice no longer queues it twice. A scan that has not started yet cannot have missed anything a second one would find, so an identical request now joins the one already waiting instead of stacking behind it. This guards every part of the app that queues a scan, not just restoring — twenty quick restores used to mean twenty scans.
- Both duplicate folder lists were reading a folder by pulling every photo id in it into memory and then asking about them four hundred at a time across nine tables. The covering folder on the Stored elsewhere tab is routinely an entire library, and that page reloads every three seconds while a scan runs. It is three fixed queries a folder now, however much the folder holds.
- Those queries were also unable to use an index at all — SQLite cannot use one for the "everything below this folder" test the old code was written with. They ask for a range instead, over a new index, which is the difference between reading a slice of a library and reading all of it. Nothing to do on your part: it is added the next time the server starts.
- As a side effect of that, a folder named "Photos" no longer matches paths under "photos".
- Restoring a large number of items no longer blocks everything else for the duration; the server keeps serving between items.

## 2.20.1 — Where the copies actually are, instead of "Library root"

- A folder on the Stored elsewhere tab could say every photo in it was "also in Library root", which is the name of nothing: the library's top folder is the root of every path in it, not a folder anyone named. Beside a real folder name it looked like one, and sent people off to open a folder holding none of what the card was about. It shows as "." now.
- More to the point, the card names the folders the copies are ACTUALLY in. The folder that covers a set of copies and the folders those copies sit in are only the same thing when the coverer is a real folder — it is often a whole library, either because the copies are spread across several of its folders or because that library was marked "keep here", which outranks the usual tightest-fit rule on purpose. Both the explanation and the kept folder now name the real folders, up to three of them and a count of the rest.
- Which also answers, without any reasoning on your part, why a whole library was named: one folder listed means a saved instruction put the library ahead of it; several means the copies really are scattered.

## 2.20.0 — A Utilities section, and a way to undo an emptying you regret

- The control panel has a Utilities section: tools that work ON a library rather than settings that configure one. It opens to a Gallery branch, because everything under it so far works on photos.
- Duplicate photos, Duplicate folders, Stored elsewhere and Missing photos all live there now, as four tabs side by side. They were scattered through Maintenance among backups and scheduled jobs, which is where you look after the server rather than after the library. Every address any of them has ever had still lands on the right page.
- The duplicate pages have been reworked: the library picker, Scan and the bulk delete moved up into the page header where the page's own controls belong, search has a field of its own, and each set now leads with a plain-English line saying what is being cleaned out and why it was chosen.
- The Recycle Bin has a Restore all button beside Empty. It puts back everything the page is showing, so choosing a library first restores that library's items and leaves the rest alone.
- Restoring in bulk is not all-or-nothing and doesn't pretend to be: each item goes back on its own, so one that can't — its library has since been removed, or something else now occupies the place it came from — doesn't stop the others. Whatever stays behind is named afterwards, and nothing is deleted either way.

## 2.19.1 — "Library root" said two different things, and neither clearly

- A duplicate copy that sits in no folder at all — directly in the library's own folder — said it was in the "Library root". That is the name of a place, so it sent people looking for one; open a library that files everything into dated folders and its top folder holds no photos whatsoever, which makes the label look like a lie. Such a copy now reads "Top level", and the details panel names the library it is the top level of.
- The same words meant something else again in the folder list inside the filter box, where the row with no folder name is not the loose photos at the top but the WHOLE library — every folder in that list covers what is below it, and that one is above all of them. It now reads "Everywhere in <library>", which is what marking it Keep here or Clear out has always done.
- Folder cards on the Folders and Stored elsewhere tabs still say "Library root", because there the subject really is a folder and that folder really is the library's top one.

## 2.19.0 — Duplicates moves to Utilities, as one destination with three tabs

- The control panel has a seventh group, Utilities: tools that work on a library rather than settings that configure one. Duplicates is its first and only occupant.
- The three duplicate pages have left Maintenance, where they sat as three peers among backups and scheduled jobs, and become three tabs of one destination — Photos, Folders, Stored elsewhere. They were always three views of a single scan, and the nav was the last place still pretending otherwise. Every address they have ever had still lands on the right tab.
- That is the panel's first second row of tabs, and it is meant to stay rare: a tab gets its own row only where one destination genuinely has several views of the same thing.
- "Folders already stored elsewhere" has left the bottom of the duplicate folders page and become its own tab beside it. It was a second list under however many cards the first one had, which is a poor place for a decision of its own; each tab now links to the other with its count.
- Those folders are shown as the same card the duplicate-folder sets use: a strip of the pictures themselves, then the folder being kept and the folder that goes side by side — green and red — each with its path, when it was added, its size, and the tags and links it carries. "Delete this" and "Keep this" sit on the cards, as they do next door.
- Which folder is kept is deliberately NOT a choice on that tab, and the page says why: coverage runs one way, so swapping the two would delete the photos that exist only in the folder being kept.
- Where the kept folder is the one holding the other inside it, the card says so and says how many photos it is left with — its own count includes what is about to go, which otherwise looks like the number dropped for no reason.
- The tab has the sorting, paging, search, filters and rebuild the other folder page has.
- Both folder lists could go on offering a folder whose photos had already gone — deleted here, deleted from the gallery, or emptied out of the Recycle Bin. The card advertised photos and megabytes that weren't there, and every button on it failed. Every number on both pages is now read from the library as it stands rather than from what the scan recorded, and a folder left holding nothing drops off the list on sight.
- Deleting a folder now also clears the other results that named it — above all an offer to remove some further folder "because its photos are safe in here", which after the deletion would have been an offer to bin the last copies.
- A refused deletion says which of the three things went wrong instead of always blaming the copies. A folder that is simply empty now says so, and no longer sends you looking for photos that were never lost.
- An error from a confirmation dialog is shown in the dialog only, not there and on the page behind it at once.

## 2.18.0 — Duplicate folders, rebuilt as cards

- Each duplicate folder set is now a card: numbered, with what the folders hold, a strip of the pictures themselves, and the folders side by side — green for the one being kept, red for the one that goes. Each carries its path, when it was added, its size, and a single button. Click a red folder's name to keep that one instead; "Delete this" now removes just that folder rather than every copy in the set.
- The folder list gained sorting (newest, largest, most photos, name), paging, and a search box in the bar beside the filters.
- Two sections could show the same pair of folders — once as an equal-contents set, once as "already stored elsewhere". The rule against that only applied when results were rebuilt, so a set found by an older version kept showing twice. It now applies whenever the page is read, so a stale result can't be displayed at all.
- A new rebuild button on both duplicate pages recomputes every list from what the last scan already worked out, without reading a single file. That is the thing to press whenever a list looks wrong — a full scan re-reads the whole library and is rarely what's needed.
- Keep and Clear now save the moment you click them, and moved into the filter box beside the folder they apply to. A separate Save step for one control in a box where everything else applies instantly read as a control that didn't work.
- Duplicate photos can be narrowed to photos or videos only, and search has left the filter box on both pages.
- When a copy is kept in a folder you asked to clear out — which happens when every copy is in one, since clearing can never empty a folder — the set now says so instead of looking like the setting was ignored.

## 2.17.2 — The filter box is two tabs, not one long scroll

- Putting every filter in one box made it too tall: the folder list runs to as many rows as you have folders, and it pushed the library, kind and search fields out of sight. It is two tabs now — What to show, and Folders — each with a count, so a filter set on the tab you're not looking at can't be forgotten. The folder list gets the height it needs on its own tab.

## 2.17.1 — Fixed the blank Duplicate photos page

- 2.17.0 could leave the Duplicate photos page blank: rearranging its filters left one value being read a few lines before it existed. It compiled and built cleanly and then failed the moment the page drew itself. Fixed, and the same check run over the folders page, which was unaffected.

## 2.17.0 — One filter box, and a bulk delete that obeys it

- The bulk delete ignored everything except the library picker. Filter to one folder, or to identical files, press it, and it still swept every identical set in the install — the page said one thing and the button did another. It now covers exactly the sets your filters leave on screen, across every page of them, and the confirmation says how many that is out of how many were found.
- Library, which-duplicates, search and folders were four controls in three places, with nothing to say how they combined. They are one Filters box now, on both duplicate pages, with a count on the button so a narrowed page says so even when the box is shut.
- Near-identical sets are still never swept in bulk, whatever the filters say, and the button names that in its own label.

## 2.16.2 — The bulk delete button says what it covers

- "Delete all extras" has only ever removed copies from identical sets — near-identical ones are excluded by the query itself, so nothing on the page can widen it. But a lone trash icon above a list holding both kinds reads as though it might take the lot. It now says "Delete extras in identical sets (never near-identical)".

## 2.16.1 — Show only the duplicates you can clear without looking

- A new control on Duplicate photos narrows the list to one kind: identical files only, near-identical only, or everything. Identical files are byte-for-byte matches, so there is nothing to compare — choosing them puts exactly the sets you can clear in bulk on screen, and nothing else.
- That also lines the page up with Delete all extras, which has always refused to touch near-identical sets: with identical-only chosen, what the button does and what you can see are finally the same thing.

## 2.16.0 — Tell it which folder to clear out

- The folder preference could only say "keep the copies here". It now says the opposite too: mark a folder Clear out and the copies elsewhere are kept while that folder's go — the way you retire a folder whose photos are already filed properly somewhere else. Every folder is one of three things now: Keep here, no preference, or Clear out.
- Clearing out cannot empty a folder on its own. A photo with no copy anywhere else isn't a duplicate, so it is never touched, and a set whose every copy sits in cleared-out folders still keeps one. It changes which copy survives, never whether one does.
- A folder being cleared out is also the one offered for removal when everything in it turns out to exist elsewhere, and is never proposed as the place to keep photos.
- The most specific instruction wins, so you can keep a whole library and clear out a single folder inside it.
- The Recycle Bin now says how many items it holds and how much space they take, following the library picker — with one chosen it also gives the total for the whole bin, since deciding whether to empty it is usually why you are there.

## 2.15.1 — Backups were being written where an update would lose them

- In Docker the server was writing backups to a folder inside the container image rather than the one you mapped for its data. They didn't appear on the host, and every container update — including this one — threw them away. Fixed: backups now go to /config/backups, which is the backups folder inside your mapped Config & Data share.
- Backups already stranded in the old place cannot be saved by this update: updating replaces the container, and that is the moment they are discarded. If you have not updated yet and want to keep them, copy them out first with `docker cp isputnik:/app/data/backups/. /mnt/user/appdata/isputnik/backups/`. The server does move any it still finds on startup, which covers installs that are not containers.
- The Backup page has said where it writes all along; it now explains that in Docker that path is inside the container and points at the folder you mapped.

## 2.15.0 — Duplicate folders has its own tab

- Whole folders have moved out of Duplicate photos onto their own tab beside it, under Maintenance. They are a different size of decision — clearing one folder settles hundreds of the photo sets next door — and burying them above a long list of single photos made that easy to miss.
- Both lists live there: folders holding exactly the same photos, and folders whose every photo also sits somewhere else. Scanning stays on Duplicate photos, so there is still one place that starts the work; the new tab reports what the last scan found and updates itself while a scan is running.
- Each page links to the other, and Duplicate photos says how many whole folders are waiting — the thing worth doing first.

## 2.14.0 — Folders already stored elsewhere

- Duplicate photos now finds folders whose every photo also sits in another folder — including a folder copied into itself, which no exact match can ever catch, because the outer folder holds the inner one's photos as well and so always holds more. Each row says what goes, what stays, and how many photos the kept folder has besides.
- Two folders that cover each other — the same pictures in a different arrangement — are only ever offered one way round. Offering both would delete every copy between them.
- A new folder filter narrows the page to the folders you want to work on, listing only folders something duplicated was actually found in.
- You can now say where copies should be kept. Choose one or more folders and the copy in them is the one kept, for single photos and whole folders alike, ahead of every automatic guess — nothing is lost by it, because the other copies' tags and people are merged onto the survivor either way. A folder you've chosen is also never offered for removal.
- The page now says plainly that duplicate detection is experimental. It proposes deleting photographs: check what a set holds before removing anything, start with a few rather than the bulk actions, and remember everything removed waits in the Recycle Bin until you empty it.

## 2.13.1 — Duplicate folders says when it found nothing

- The new Duplicate folders section only appeared when it had something to show, so on a library with no duplicated folders it looked as though the feature wasn't there at all. It now stands after every scan and says plainly that no folder holds exactly the same photos as another — which is the answer you came for, and a different thing from the check not having run.

## 2.13.0 — Duplicate folders, not just duplicate photos

- Duplicate photos in the control panel now finds whole folders that hold the same pictures as another folder, whatever the two are called. A holiday folder copied into a backup used to arrive as four hundred separate decisions; it arrives as one.
- Folders are matched on what is inside them — every photo, and where it sits in the folder — never on the name. Two folders holding the same pictures arranged differently aren't a pair, and neither are two that agree on all but one photo.
- Pick the folder to keep by clicking it; the suggestion favours the one whose photos you've tagged or filed into albums, and passes over anything named or filed like a copy. Deleting the others moves their photos to the Recycle Bin, handing each photo's tags, albums and tagged people to its twin in the folder you kept.
- The folders are checked again the moment you confirm. If so much as one photo in them has changed since the scan, nothing is deleted and you're asked to scan again.
- This costs nothing extra to find: it reuses the fingerprints the duplicate-photo scan already takes, and reads no files of its own.

## 2.12.2 — Folders say how much is in them

- Browsing the gallery by folder now tells you how many photos and videos are in the folder you have open, at the top of the page and above the pictures themselves. Before, the only counts were on the folder tiles, so once you were inside a folder the number you had just read was gone.
- A folder with folders inside it counts both ways — what is loose in this folder, and everything below it — because that second number is the one its tile showed you on the way in.
- A folder holding more than 200 photos only ever showed the first 200, with nothing to say there were more. There is now a Load more button under the pictures, the same one the main photo list has.

## 2.12.1 — Photo thumbnails look at faces

- A square thumbnail of someone standing used to show the middle of them — a torso, no face. Thumbnails now aim at the people in the photo, so you can tell who is in a picture without opening it. Group photos aim at everyone rather than one person.
- Nothing is re-made and no space is used: the small copies were never cropped, the crop happens as the page draws them, and it just needed pointing in the right direction. Photos where no face has been found are unchanged, as are photos where the faces are already in the middle.
- This uses what the face scan has already found, so a photo the scan hasn't reached yet keeps its old thumbnail until it has.
- Downloading a photo now saves it under its own name. Every download used to arrive called "file", then "file (1)", "file (2)", because the download never told your browser what the picture was called. Saving a photo with right-click gets the proper name too.
- In the control panel, the way back out is now "Home" at the top of the menu, where Home sits everywhere else, instead of "Back to library" tucked at the bottom. The search box moved below the list of sections.

## 2.12.0 — Everything you've shared, on one page

- Profile has a new Shared links tab listing every guest link you've made — for a book, a photo, an album, or a batch of photos — with what each one opens, when you shared it, and when it stops working. Links that have already run out are listed underneath, greyed, because finding out that a link expired is usually why you came looking. Revoking one cuts it off straight away; people you shared with by their account are not affected.
- The links themselves aren't shown, and can't be. Only a fingerprint of each link is kept, never the link, so it can be shown to you exactly once — the moment you create it. If you've lost one, revoke it and make another. The gain is that a stolen copy of the database still opens nothing.
- Fixed the Share box listing links belonging to a different book. It matched books by title, so two things named the same shared each other's links — and the revoke button could remove the wrong one.
- iSputnik.home is now properly open source, under the GNU AGPL. About links to the code it is running, which that licence asks for — anyone using this server is entitled to the source behind it.

## 2.11.9 — Adding photos to a relative is tidier

- The Add photos window on a person's page printed its folder trail — and any message it had for you — on top of the folder tiles underneath. The family tree's version of that window carries one band more than the layout allowed for, and the band holding those two was squeezed to nothing. Every band now takes the room it needs, and only the photos scroll.
- A relative who is linked to a face in the gallery still opens on their face matches, but if the scan hasn't matched anything to them yet the window opens on the gallery folders rather than an empty list.
- Photos on the life timeline are a little larger, so a face is recognisable without opening the photo.

## 2.11.8 — Long slideshows render a piece at a time

- Rendering a movie no longer holds every slide open at once. Past a dozen photos the movie is made in pieces and joined at the end, so a long slideshow costs no more memory than a short one — and the finished film is identical, down to the millisecond, with the same cross-fade between every pair of photos.
- The video tool was also giving each photo its own set of decoding threads, which was where most of a render's memory went. One thread each now.
- Together with the previous update, a 63-photo render went from around 17 GB on a self-hosted server to under 600 MB. It takes about a third longer than the old all-at-once approach, and runs quietly in the background while the rest of the server carries on.

## 2.11.7 — Rendering a movie no longer needs a workstation

- Rendering a slideshow used to load every photo at its full camera resolution and keep them all open at once — even though the movie is 1080p and each one was being shrunk anyway. On a 63-photo slideshow from a modern camera that meant around 17 GB of memory and a server with nothing left for anything else.
- Each photo is now shrunk to the movie's own size first, one at a time, before the encoder ever opens it. The same 63 photos measured 3.9 GB and 5 minutes before this change, and 1.7 GB and one minute after — and it no longer matters how large the originals are.
- Rotated photos finally appear upright in the movie. The encoder only ever saw raw pixels, so a photo you'd turned in the gallery came out on its side; the shrunken copies carry both the camera's orientation and your own rotation.

## 2.11.6 — A background job can no longer take the server down with it

- Important fix for anyone who saw the server pinned at full CPU and memory after 2.11.4. If a background job was heavy enough to exhaust the machine's memory, it took the whole server with it — and on restart the server picked up exactly the same job and did it again, forever. The attempt limit never applied, because a job that kills the process never gets as far as failing. Now a job is only picked back up while it has attempts left; after that it stops and says the machine may not have had enough memory. This covers movie rendering, video conversion, and every library and face scan.
- Rendering a movie and converting a video now take at most half the machine's cores, and run at the lowest priority. They still use whatever is idle — they just stop competing with everything else the server is for.
- A slideshow whose render was abandoned this way now says so in the editor instead of sitting on “Rendering movie…” for good.

## 2.11.5 — The title card is back, on every machine

- Slideshow movies open on their title card again. The last update had to leave it out on a self-hosted server, because the video tool inside the container can't draw text — and refusing the card was the only way to stop it refusing the whole movie.
- The card is now drawn before the video tool is involved: the slideshow's name is turned into lettering here, as a picture, and handed over like any other photo. Nothing about it depends on which machine you run on any more, so the movie looks the same everywhere. Names in Russian render properly, as they always did.
- A name too long for the frame now shrinks to fit instead of running off both edges.

## 2.11.4 — Slideshow movies render again

- Exporting a slideshow as a movie failed every time on a self-hosted server, with "Filter not found" — and worked in development, which is why it went unnoticed. The video tool ships a different build for each operating system, and the one inside the container is missing the piece that draws the opening title card. It refuses the whole movie over it, before encoding a single frame.
- The renderer now asks the installed video tool what it can do and makes the movie it can make. On a build without that piece the movie renders without its opening title card rather than not at all; everything else — transitions, music, the photos themselves — is unchanged. Getting the title card back on Linux is next.

## 2.11.3 — A failed movie now says what went wrong

- When rendering a slideshow to a movie failed, the message told you to check the server logs for ffmpeg's output — and there was never any there to check. The encoder's error output is now captured: the dialog repeats the line where ffmpeg says what broke, and the full output, the exit code and the command that produced it go to the server log. Being killed for memory — the usual end of a very long slideshow in a container with a tight limit — is named as that, since it leaves no output of its own.
- The same silence covered video conversion, which now records why a file it couldn't convert failed.
- A render with a great many photos could also hang instead of finishing, because nothing was reading what the encoder wrote. It's read now, so it can't fill up and stall.

## 2.11.2 — The address Google gave you now works

- “Copy address” in Google Maps gives you something like “8MW8+4JV, Norman Manley Blvd, Negril, Jamaica” for anywhere without a street number — and pasting that into the gallery's location search found nothing at all, because the place lookup doesn't understand the code at the front. It does now: paste the address as copied and the pin lands on the code itself, not on the middle of the town. The long form that starts with the region, “77C38MW8+4JV”, works on its own and doesn't even need internet.
- A code pasted with nothing after it now says what it's missing — a short Plus Code only means something next to a place name, so keep whatever followed it.
- On Maintenance → Duplicate photos, each copy now shows its file size on the tile, under the folder. In a near-identical set that's the quickest read on which copy is the original and which is the re-saved one; it used to mean opening the details of each copy in turn.

## 2.11.1 — One library at a time on Duplicate photos

- Choosing a library on Maintenance → Duplicate photos now compares that library's photos with each other. Each set shows only the copies living there, and a photo whose only other copy sits in a different library no longer appears at all — it isn't duplicated in the library you're looking at. Before, a chosen library still listed sets whose copies were somewhere else entirely.
- Where a set does have copies in other libraries, the page says how many and leaves them alone. Nothing outside the library you picked is ever deleted from that view, and the confirmations say so before you press anything.
- “Delete all extras” follows the same rule: it thins the chosen library down to one copy per set and never reaches into another library. Pick “All libraries” to compare across them, which is where the same album imported into two places belongs.

## 2.11.0 — A control panel that answers back

- Refresh used to look broken: the answer comes back in milliseconds, the numbers are usually the same, and nothing on screen moved — so you couldn't tell whether it had done anything. It now spins for a moment and says “Updated” when it's finished. Every page in the control panel that shows live data has one, seventeen tabs in all, and each reloads everything on that page rather than part of it.
- Scheduled jobs is one row per job instead of a stack of cards: what it is, how often it runs, when it last ran and when it runs next, on or off, and Run now. Jobs are grouped by what they're about — audiobooks, ebooks, gallery, then the system chores — and there's no Save button any more, since changes save as you make them.
- Run now used to finish instantly and tell you nothing, because most of these jobs don't do the work themselves — they queue it. It now keeps running until the work is genuinely finished, with a message that says what was queued and a link straight to Tasks to watch it. Jobs that do their work on the spot just report the result.
- The Recycle Bin shows what you deleted. Items are tiles led by the cover they had — a photo, a book jacket — with the folder they came out of, their library, size, who deleted them and when, and the date they disappear. There's a library filter, sorting, and paging. Items binned before this update show an icon for their media type instead; their thumbnails were already gone.
- Logs got the same treatment as the Duplicate photos page: search beside the title that filters as you type, and one toolbar holding the filter, rows per page, refresh and cleanup. “Delete older than N days” moved into the confirmation, where you actually use it.

## 2.10.0 — Fixing the date and place a camera got wrong

- Select photos in the gallery and you can now set when and where they were taken. “Set date taken” either stamps one date and time on everything selected — right for a batch of scans from the same occasion — or shifts each photo from its own date by the same amount, which keeps the order and spacing the camera recorded. That second one is the fix for a camera left on the wrong timezone or a clock that was hours out.
- “Set location” drops one pin on the whole selection, and those photos join the Map view. Rather than hunting across a world map, type a place, address or postcode and pick from the results — the map jumps there with the pin already placed. Coordinates work too. The same search now sits in the single-photo editor in the viewer.
- Whatever you set this way is kept as yours, so the next library scan won't overwrite it.
- The selection toolbar is now a row of icons rather than text buttons, so it stays on one line at any window size — in the gallery, audiobooks and ebooks alike. Hover an icon to see what it does.
- On Maintenance → Duplicate photos, choosing a library now filters the sets on screen to the ones that library takes part in. It used to only limit which files the next scan read, which made the picker look broken. “Delete all extras” follows the same choice instead of always reaching every library.

## 2.9.0 — Every settings page has an address

- Your Profile's four tabs — Account, Security, Appearance and Devices — each have their own address now. Bookmark the one you keep coming back to, send someone a link straight to it, and use the back button to return to the tab you were on instead of being thrown off the page.
- The old Theme link now opens Profile's Appearance tab directly rather than dropping you on the page's first tab.

## 2.8.3 — One more line that wouldn't fit

- The database's “Last modified” card ran its timestamp onto two lines at every window size, full-screen included. The date now sits on the card's main line with the time underneath, the way the other cards carry a value and a note.

## 2.8.2 — Readable numbers on smaller screens

- The metric cards on System and Statistics squeezed four or three across no matter how narrow the window, so on a smaller laptop a label broke as “Total librarie/s” and a size read “6.8/8 GB”. They now step down to two across, and to one on a phone, while a full-size window looks exactly as it did.

## 2.8.1 — Follow-ups to the new control panel

- Messages around the app still sent you to the old menu — “Configuration → Email” for the sign-in alert warning, “Libraries → Tasks” for scan progress, and a few others. They now name the places things actually live.
- On a narrow window the media-type picker on the Statistics page was squeezed until its label was cut off. Header buttons now drop to their own line instead of being crushed.
- Fixed a long-standing glitch on the Tasks page that could make rows behave oddly when opening an error for a finished task.

## 2.8.0 — A control panel you can search

- The control panel has been reorganised into six sections — Overview, Library, Members, Security, Maintenance and Settings — each with its own row of tabs. Things now sit where you'd look for them: Backup is under Maintenance rather than hidden inside Config, and the photo cleanup tools moved out from behind the Libraries page.
- Press Ctrl+K (⌘K on a Mac) anywhere in the control panel, or use Search at the top of the menu, and type what you're after. It searches the settings themselves, not just page names: “smtp” goes to Email, “lockout” to the security policies, “thumbnail” to Storage. It's usually faster than remembering which tab something lives on.
- Every page in the control panel now has its own address, including ones that never did — the email server settings, reader access tokens, the lockout thresholds, trusted networks and blocked addresses. You can bookmark any of them, and links in the guides now go straight to the right page.
- The three separate statistics tabs — audiobooks, ebooks, gallery — are one page with a media-type picker, and every page now says which section it belongs to in the same words as the menu.
- All your old links still work. Anything you bookmarked before will land on the page it moved to.

## 2.7.0 — You decide which copies stay

- Duplicate photos used to keep exactly one copy from a set and remove the rest. Now every copy is yours to mark: click one to switch it between Keep and Delete. Keep two of three, keep all of them, or clear a whole set out — the set tells you what you've chosen before anything happens, and nothing is acted on until you press Delete.
- Removing every copy is possible now, and asks in its own words rather than the usual reassurance that the kept photo is safe: there is no kept photo. The picture leaves the gallery entirely, and its tags, albums and tagged people go with it, because there's no copy left to move them onto. Everything still goes to the Recycle Bin, so it's undoable until you empty it.
- A new view button opens a set full size — one copy at a time with the arrow keys, or two side by side. Comparing two is the point for near-identical sets, where the difference is in the picture and a thumbnail won't show it. Clicking a photo there marks it, exactly as clicking a tile does.
- Long lists are easier to work through: search by filename, folder or library, sort by size to reclaim or number of copies or identical-first, and page through sets instead of scrolling one endless column. Sets whose copies share both a name and a size collapse to a single thumbnail — seeing the same picture three times tells you nothing.
- Each copy now says which library and which folder it lives in, so two copies sharing a filename can finally be told apart at a glance, and its details open a link straight to that folder in the gallery.

## 2.6.0 — The same photo, saved twice

- Duplicate photos now also finds the same picture saved as a different file — a copy that came back smaller from a messaging app, an export at another quality, a resized version you made and forgot about. Until now it only caught files that were byte-for-byte identical.
- These land in their own “Near-identical” list, kept separate from the identical ones on purpose. They're matched on what the picture looks like, deliberately narrowly, so two similar shots of the same moment are left alone — but they're still worth a look before you remove anything, and “Delete all extras” never touches them.
- One difference worth knowing: when you remove an identical copy, people tagged on it move to the copy you keep. For a near-identical one they don't — a face marked on a smaller version sits in the wrong place on the original, so it's left alone rather than moved somewhere wrong. The app says so before you delete.

## 2.5.0 — Find the same photo twice

- A folder imported twice, or a phone backup copied in beside the originals, quietly leaves the same picture in your library several times. Control panel → Libraries → Duplicate photos now finds those and lets you keep one.
- Only files that are byte-for-byte identical are grouped, so a set is never a guess — two similar shots of the same moment are left alone. It's quick because identical files must be the same size: any photo whose size matches nothing else is skipped without ever being opened.
- The copy it suggests keeping is the one carrying work you can't get back — tags, albums, tagged people — and it says why. Pick a different one if you disagree; your choice sticks. Whatever you delete goes to the Recycle Bin, and its tags, albums and people move onto the copy you keep first, so nothing you filed by hand is lost.
- Scan everything or just one library, and see beforehand how many files each would need to read. A new weekly job looks for duplicates on its own — it only ever reports, and nothing is deleted unless you ask.
- Elsewhere: the family tree has its own mark now — a small branch-and-figure drawing — standing in for relatives who have neither a photo nor a name yet, and a tree with nobody in it looks deliberately empty rather than broken.

## 2.4.2 — Tidier guides

- Tidied up how the guides look now that they're read inside the app: words in table headings no longer break across two lines, narrow columns keep their width, and a section break no longer draws two lines where it meant to draw one.
- Versions 2.4.0 and 2.4.1 were tagged but never published — the packaging step left the guides out and the build stopped. This release is those changes plus the fix, so upgrade straight to it.

## 2.4.0 — The guides now live inside the app

- Help & guides used to send you to GitHub to read anything. The guides are now part of your server: they open inside the app, they work with no internet connection at all, and they describe the version you're actually running.
- That matters most when you need them least conveniently — a server on a home network with no way out, or a connection that's down, still has its full documentation.
- Pictures in the guides are the one thing still fetched over the network, to keep the offline copy small. A guide read offline shows its text and skips the screenshots.
- Every guide keeps a “View this guide on GitHub” link at the bottom, for when you want the newest version rather than the one that shipped with your install.

## 2.3.2 — Three new guides, and help that matches your version

- There are now written guides for the parts of the app that had none: your account (your name and sign-in email, themes, the e-reader address, and where favorites, bookmarks, quotes and collections live), setting up email, and a tour of the control panel. All three open from Help & guides.
- The email guide covers the two things people get stuck on: most mail providers need an app password rather than your normal one, and the encryption setting has to match the port — mismatch them and the test sits there until it gives up rather than saying what's wrong.
- The control panel guide spells out two things the screens don't. Deleting a user only deactivates the account and signs them out — their libraries, groups and files stay. And restoring a backup doesn't take effect until the server restarts.
- Help links now open the guides for the version you're actually running, instead of always the newest ones. Reading about a button that isn't in your copy of the app was needlessly confusing. This starts working from this release onward.

## 2.3.1 — Old photos land on the right date again

- Photos that carry no date of their own — anything sent through a messaging app, exported from a phone, or downloaded from a photo service — were being filed under the day they arrived on your server rather than the day they were taken. A holiday from 2012 could sit in the middle of this year's timeline.
- Where the date is in the file's name, as it usually is for those photos, it is now used. Names like 2012-12-02T16-38-20.jpg, IMG_20121202_163820.jpg and IMG-20121202-WA0001.jpg are all understood. A date recorded by the camera still wins, and a date you set by hand is never touched.
- The reading is deliberately cautious: a name has to hold a real, plausible date to be believed, so a photo named after a serial number won't be filed under a made-up day. Anything unclear falls back to the old behaviour.
- Photos already in your library are corrected as their library is scanned — no need to re-import anything. Only the ones that were filed by arrival date change; everything else stays where it is.

## 2.3.0 — A family tree you can steer, and photos that land on the right person

- The family tree's buttons have moved off the page and onto the chart itself, as a strip down the left: Add person, Home, All People, Families, Import, Export and Settings. Home returns to the person the tree opens on and refits the view. The header above keeps just the name, the count, and the search box.
- Each card in the chart now carries a single ⋯ button instead of a stack of small icons. It opens a short menu: open the profile, edit the person, add a relative — whichever of those you're allowed to do.
- A legend on the right explains what the chart is showing: who is who by colour, which person is in focus, and the two kinds of line between cards.
- The chart now tells a current partner from a former one. A marriage still in place shows two linked wedding rings; a divorce shows them pulled apart and cut through, and the line between the couple turns dashed. Someone who has remarried no longer looks married to two people at once. The lines down to children never change — they are no less the couple's children for it.
- There is a new Families page listing your family names, one card each, with the people in them. Choosing one opens the chart on that family's earliest member — a way into a large tree without hunting for a name.
- When a person in the tree is linked to a face in the gallery, adding photos to them now starts from that list of matches instead of making you go through folders. The same list is offered when you set their portrait and when you add photos to a life event.
- The portrait button on a profile now offers the same three choices as everywhere else — face matches, any photo in the gallery, or a file from your device — rather than going straight to a file dialog.
- Uploading from the family tree is now only offered once an administrator has chosen which gallery library those photos go to, instead of offering it and then explaining it can't. Portraits go to that library too, so every picture you add lives in the gallery like any other photo.
- In the gallery, a group of faces that wrongly swept in a stranger can now be corrected properly. Open the person, choose Pick photos, select the ones that aren't them, and move them to the right person — or to a new one you name there and then. The rest of the group stays put, other people in those photos are untouched, and the correction survives the next face scan.

## 2.2.1 — A security fix for the Back button

- Fixed a flaw in the Back button on person, series, category and tag pages. A link to your library crafted by someone else could make that button lead to another website instead of back where you came from — a page that looked like yours sending you somewhere that isn't.
- Nothing on your server was reachable through it and no account or file was exposed, but updating is recommended, especially if your library is reachable from the internet.

## 2.2.0 — Two-factor codes by email, and a starting person for the tree

- The family tree can now be told who to open on. An administrator picks the person once in the tree's settings, under Starting person, and the chart centres on them for everyone — instead of on whoever happened to come first. Opening a link to a particular person still takes you straight to them.
- Building the tree no longer means going back and forth to profiles. Each card in the chart now carries a + button, beside the ones for opening and editing the person, which adds a parent or a child to them on the spot. It appears on the people you're allowed to edit.
- Two-factor authentication no longer means installing an authenticator app. When you turn it on, you choose how you want your codes: from an app on your phone, or sent to the email address you sign in with.
- Signing in with the email method sends a 6-digit code to your inbox and waits for you to type it. If it doesn't arrive, there's a Send another code button on the same screen.
- The app is still the safer choice, and the setup screen says so plainly: an emailed code travels by email, so anyone who can read that inbox can reach your library. Pick whichever you'll actually keep using.
- The email option only appears if your server can send email, which an administrator sets up under Email in the control panel. Your backup codes work with either method — and they matter more with email, since they're what gets you in if the server can't send mail.

## 2.1.1 — Guides for every part of the app

- There are now written guides for setting up and using iSputnik — first run, storage, adding libraries, and one for each of audiobooks, ebooks, the gallery and the family tree. They are illustrated, and open from Help & guides.
- The Help page lists them all, grouped by what you're trying to do. Setup guides are shown only to administrators, since they describe the control panel.

## 2.1.0 — Adding photos to the family tree, and a gentler first run

- Photos and videos can now be uploaded straight from the family tree. Wherever you add photos to a person or an event, there is a second tab beside Browse for uploading new files — they are added to the gallery and attached in one step, filed by the date they were taken.
- A Settings button gathers the family tree's administration in one place: which gallery library uploads go to, GEDCOM import and export, and Branch access — who may edit which family branch. Branch access moved here from the People page.
- Starting out is clearer. Audiobooks, Ebooks and Gallery now explain what a library is for when there isn't one yet and offer a button straight to where libraries are created; the Libraries page does the same for storage, which has to be set up first.
- Links that look like buttons now behave like buttons — no stray underline, and their icons match the button's text instead of turning a different colour.

## 2.0.0 — Tags across everything, and a fresh foundation

- The Tags page now covers the whole library, not just books. A row of filters — All, Audiobooks, Ebooks, Gallery, Family tree — narrows the list to where a tag is actually used, and each tag shows its count for the type you picked.
- Opening a tag shows everything carrying it: books, photos and videos, and family members, each in its own section. Photos open right there rather than sending you off to the gallery, and a family member opens their profile.
- The tag list stays readable at any size: the most-used tags are shown first with "Show all" for the rest, and a sort control switches between most-used and A–Z.
- Under the hood, the database schema was consolidated into a single definition, so a new installation is set up in one step. Existing installations running 1.16.0 carry over untouched; an installation older than that should be updated to 1.16.0 first, which prepares it for this version.

## 1.16.0 — Family branches, and a richer timeline

- Family members can be tagged by branch — usually a last name — and the People page gained a row of tag chips to filter by. Tags live under their own tab in the Add/Edit person form, alongside Bio / notes.
- Those tags now grant editing rights. "Branch access" on the People page lets an administrator make someone the editor of one branch: they can edit everyone carrying that tag and add relatives to them (new people join the branch automatically), while deleting people, unpicking relationships, importing a GEDCOM file, and the tags themselves stay with administrators.
- The timeline understands more of a life: alongside school, work, homes and service, there are now graduations, retirements, travel, awards, baptisms and naturalizations, each with its own icon. The list of kinds reads alphabetically.
- Timeline events can carry their own photos — the trip, the ceremony, the medal — picked from the gallery when you add or edit the event. A row shows the first few and a "+3" opens the rest, and a long note is trimmed to a few lines with a More link.
- Photos on a profile no longer take you away: clicking one opens it right there, so closing it puts you back on the family page instead of in the gallery. The Photos tab shows a preview of twelve with "View all photos" for the complete set.
- The Add/Edit person form was tidied: Born sits beside Birthplace and Died beside its place, and the form keeps one size as you move between its tabs.

## 1.15.0 — The family tree, the way family trees are drawn

- The tree now flows top to bottom: the person you're looking at sits in the middle, parents and grandparents rise above, children hang below, and everyone of the same generation shares a row. Aunts, uncles, and cousins now appear too, laid out beside the direct line on their own generation's row.
- Person cards were redrawn compact, the way genealogy sites draw them: a square photo up top, first and last name on their own lines, then the years. People without a photo get a proper silhouette — blue for men, rose with a bun for women — and the centred person's card is inverted so it stands out at a glance.
- Adding relatives is one button now. "Add relative" on the Relationships tab offers Parent, Partner, Child, and Sibling in one menu — including flows that didn't exist before: adding a parent (even the second parent to an existing family) and adding a sibling.
- Relationships can carry their history: a pencil on each partner card opens marriage and divorce/separation dates, the place, and a status — including partners who are together but not married. Who counts as the current partner follows from those dates, former partners show their span, and the profile header says it plainly: married to, together with, divorced from, or widowed from.
- Two fixes on the profile: the timeline now lists the birth of each child in its right place chronologically, and editing a person no longer shows blank Born/Died fields when only a year is recorded — dates can be entered as a year, a month, or a full day, and a year-only date is never silently erased on save.

## 1.14.2 — A richer person profile

- A person's profile is now organised into tabs — Relationships, Timeline, Photos, Sources, and Notes — instead of one long page, with a summary of who they are (age, gender, current partner) up top.
- Relationships grew wider: alongside parents, partners, and children, the profile now also shows siblings and grandparents, each as a card you can jump to.
- The timeline reads better: dates are written out ("Jun 3, 1947" rather than raw numbers), each event carries an icon for its kind — school, work, home, service, travel — and ages are computed where the dates allow.
- Small touches on the tree itself: bigger cards with more breathing room, a silhouette instead of a bare initial when there's no photo, a Focus badge on the centred person, gender-tinted portraits, and the current zoom level shown between the zoom buttons.

## 1.14.1 — A redesigned family tree view

- The family tree now reads left to right: earlier generations on the left, children on the right, with each generation in its own column and couples stacked together with a small rings marker between them — the way printed family charts are usually drawn.
- Person cards were redesigned around the photo: the portrait sits on top, larger than before, with the name and years beneath it.
- Each card now carries its own buttons — one opens the person's profile, and for admins a pencil opens the edit form right from the tree. The "Open profile" bar that used to sit under the chart is gone.

## 1.14.0 — Family tree: GEDCOM files, life stories, and sources

- The family tree can now import and export GEDCOM files — the format Ancestry, MyHeritage, FamilySearch, and Gramps all speak. Bring a tree you built elsewhere in with one click (adding to what's here, or replacing it), and download yours as a .ged file any time as a backup or to continue it in another program. Anything the importer can't make sense of is skipped with a plain-language note rather than failing the whole file.
- Every person now has a life timeline. Beyond birth and death, you can record where someone went to school, where they worked, where they lived and when, military service, immigration, and anything else — each with a year or a full date, a range like 1971–1975, and a place. The profile shows it all in order, with marriages and divorces woven in.
- Places got more room: alongside a birthplace, a person can have a place of death, and a marriage can have a place of its own.
- Facts can carry their receipts. Sources — record indexes, church books, websites — live in one shared list, and any fact, event, or marriage can cite one, with a page reference and a link to the record itself. Importing a GEDCOM brings its sources and citations along, links included, and exporting writes them back out.

## 1.13.5 — A tidier Gallery on your phone

- The Gallery header now fits a phone screen. On mobile the row of view tabs — Timeline, Memories, Albums, Slideshows, Folders, People, Map — folds into a single Browse menu next to the library picker, the same compact header Audiobooks and Ebooks already use. On a desktop browser nothing changes.
- Memory cards open the photos straight away. Tapping a card in the "On this day" strip now opens the viewer on that year's photos immediately — the same as on the home page — instead of taking you to the Memories page first.

## 1.13.4 — A way to report a security problem

- The server now answers at the standard address security researchers look for. Anyone who finds a security problem in isputnik.home can now find where to report it, at /.well-known/security.txt, and it points them at the project rather than at you — a flaw in the software is the same flaw in every copy of it, and it needs fixing where the code lives. Nothing about your household or your address is published there.

## 1.13.3 — Staying on HTTPS, and a sign-in fix for home installs

- Arriving over plain http now takes you to https. If your server has an https address, typing it without the https — or following an old link — no longer leaves you on an unencrypted page typing your password into it. Where your reverse proxy or Cloudflare already does this, nothing changes: the app only steps in when nothing in front of it did, and it stays out of the way entirely on a home network served over plain http.
- A sign-in fix for home installs. The Unraid template offered a "cookie secure" setting of "auto", which the app did not actually recognise and treated as "always on" — and a cookie marked secure is never sent over a plain http home network, so sign-in was refused with nothing on screen to explain why. "auto" now means what it always claimed: it follows your app address, on for an https address and off for a plain http one. If this caught you, updating is the whole fix — there is nothing to change yourself.

## 1.13.2 — Two small fixes for servers opened to the internet

- Browsers are now told to stay on HTTPS. When your server is set up with an https address, it now sends the instruction that tells every browser to keep using HTTPS for the next year and never quietly fall back to plain, unencrypted http — even if someone types the address without it or follows an old link. Servers running on the home network over plain http are untouched: nothing is sent unless your address already says https, so a home setup can't lock itself out of its own site.
- A "Back" link can no longer be pointed at another site. Those links read where to return to from the web address, and a crafted address could slip a foreign site in there — so a link that looked like part of your own library could carry someone off to a stranger's page. Only paths inside your library are accepted now.

## 1.13.0 — Security alerts: know when someone gets near your account

- Optional alerts when an account signs in from a new place. Switch it on under Control panel → Security → Policies and both the account's owner and the administrators are emailed whenever someone signs in from a network the account has never been used from. Home and mobile connections that change address by themselves aren't treated as a new place, and sign-ins from your trusted networks never raise an alert. Turning it on won't flood you: the devices already in use are remembered first. It needs your email (SMTP) settings filled in, and the screen says so if they aren't.
- Emails when the things that protect an account change. The owner is now told when their sign-in email is changed — the old address is written to as well, since it's the one that can still object — when their password is changed either by them or by an administrator, when two-factor authentication is switched on, and when two-factor backup codes are replaced. These are exactly the changes someone would make to lock you out of your own account.
- A warning when someone has your password but not your phone. Three rejected two-factor codes within fifteen minutes now emails the account owner and the administrators. Reaching the code step at all means the password was accepted, so it's the clearest sign that a password is known to someone else.
- The server now pushes back on internet scanners. Hosts exposed to the internet are swept around the clock for other people's software — WordPress logins, leftover .env and .git files. Those requests are now refused outright and count toward the same automatic block as failed sign-ins, so a scan shuts itself out instead of running free. A share link that matches nothing at all counts too; your own expired or revoked links never do, so an old bookmark can't block your household.
- Nothing here is offered to search engines. Every page and file now tells crawlers not to index it, and there's a site-wide robots file saying the same. This matters most for guest share links, which are unlisted by design and could otherwise linger in a search index long after you revoked them.
- Wrong two-factor codes now count toward the lockout. Until now only wrong passwords could lock an account or block an address, so someone holding a working password could keep guessing codes indefinitely. Rejected codes now count on the same thresholds as any other failed sign-in. If you mistype a few codes you can lock yourself out for a while — an administrator can clear it from Control panel → Users.

## 1.12.0 — Family tree: map your family and tie it to your photos

- A new Family Tree section. Add family members with their dates, birthplace, portrait and a short life story, then link them together as partners and children — including remarriages and single parents. It lives beside the Gallery in the main menu, and everyone signed in can browse it while administrators do the editing.
- An interactive tree chart. The chart centres on one person, showing their ancestors above, descendants below and partners alongside. Click anyone to re-centre on them, drag to pan, scroll or pinch to zoom, and use Back to retrace where you came from. There is also an "All people" list for searching and managing everyone at once.
- Family members connect to your photos. Attach any photos or videos from your galleries to a person, or link them to a face the gallery already recognises so their pictures appear on their profile automatically — always respecting which libraries you're allowed to see. A person's portrait can be uploaded or picked straight from a gallery photo.
- Authors and Categories moved into the book sections. They now live in the Audiobooks and Ebooks views (in the tab row, or the Browse menu on a phone) instead of the main menu, since they only describe books. Tags now sits at the end of the main menu.

## 1.11.3 — Clearer activity logs: filters, named shares, and download auditing

- Filter the activity log. The Logs screen (Control panel → Logs) has a new Filter button that narrows the log by event type, user, or IP address — pick several at once, and the choices show as removable chips. The free-text search is still there for finding a specific title or detail.
- Shared links now say what was opened. Log entries for shared audiobooks, ebooks, photos, albums and photo sets now include the name of the item or album that a guest opened or downloaded, instead of just the media type.
- In-app downloads are now recorded. Previously only guest-link downloads were logged; downloading an audiobook, ebook, photo, video, slideshow movie, or a database backup while signed in is now written to the activity log too (with the user and IP). Viewing or streaming in the app is not logged — only actual downloads.

## 1.11.2 — Play old-format videos, and keep a movie visible after edits

- Legacy videos play in the browser. Videos whose codec no browser can decode (old MPEG-4/AMR camcorder and phone clips) used to only offer a download. A new weekly "Convert unplayable videos" job (Control panel → Scheduled jobs) makes a browser-playable H.264 copy of them so they play inline — the original file is never changed, and it works even on read-only media mounts. It's CPU-light per clip but runs a batch at a time, so a large backlog converts over a few weeks; you can also press Run now. Conversions show on the Tasks page as "Video conversion".
- A rendered movie no longer disappears when you edit the slideshow. Changing the music, transition, timing, order, or name used to make the finished movie vanish from the editor. It now stays visible and playable, marked "out of date" with a prompt to re-render when you want the changes baked in.

## 1.11.1 — Rendered movies now honour "seconds per photo"

- Fixed movie timing. Photos in a rendered movie were changing far sooner than the slideshow's "seconds per photo" setting — with 4 seconds per photo and a 2-second transition they advanced every 2 seconds and were never fully still, because each transition ate into the slides on both sides. Every photo now holds the screen for its full setting, with the transition layered on top exactly as it looks in the live player. Re-render a movie to pick up the corrected pacing (expect it to be noticeably longer, and to match what you see when you press Play).

## 1.11.0 — Slideshow studio: movie title cards, cinematic transitions, and smarter suggestions

- Rendered movies open with a title card. Every exported MP4 now starts on a ~3-second black card with the slideshow's name and photo count, cross-fading into the first photo with the slideshow's own transition — so a saved movie carries its identity.
- Movies can be saved into your gallery. A new admin setting under Slideshows ("Save rendered movies to") picks a gallery library; every finished render is filed there as a real video — browsable in the Timeline, favoritable, shareable. Re-rendering updates the same video instead of piling up copies, and renaming the slideshow renames the saved movie on the next render.
- Transitions got cinematic. They're slower and now blend photo-into-photo instead of blinking through black; a new "Transition length" slider (0.5–5s) controls the pace in both the live player and the movie; "Random" varies the style at every cut; and a new "Dip to black" option gives the classic film cut — the old photo sinks into black and the next rises out of it. Ken Burns no longer snaps back to normal size before changing slides.
- Suggested slideshows open as a preview first. Tapping a suggestion now shows its photos with a "Create slideshow" button, instead of creating one immediately — closing the preview changes nothing. Suggestions also skip near-duplicate shots: burst photos and re-takes of the same scene are recognized by a visual fingerprint (computed during normal scans) and collapse to their best single photo, so a montage is 40 different pictures, not 12 versions of the same one.
- Add photos to a slideshow by browsing folders. A new "Add photos" button in the slideshow editor opens your galleries folder-by-folder — select across folders and add straight into the slideshow, with already-added photos marked; no round-trip through the Timeline.
- Movie housekeeping. A Delete button removes a rendered movie (and any temporary files) so you can reclaim space — a copy already saved to your gallery is kept. Cancelling a render from the Tasks page now actually stops it (previously the editor showed "Rendering movie…" forever), and the Tasks page shows renders as "Slideshow movie" with live progress and a result.
- Slideshow music is your uploads only. The synthesized built-in ambient beds were retired — upload your own tracks in the music picker; existing uploads and selections are untouched.

## 1.10.0 — Share a whole album — live links that stay in step with the album

- Share an album, not a snapshot. Open an album, then its ⋯ menu → Share album. A guest link lets anyone view and download the album's photos with no account; sharing with a specific person gives them the album under "Shared with me." Both are live: as you add or remove photos, the share updates automatically — there's no fixed selection and no item cap. A share only ever exposes photos you're allowed to share, so a link can't leak a photo you couldn't hand out yourself.
- "Shared with me" now holds albums. An album shared with you appears as its own tile that opens a photo grid and viewer, always showing the album's current contents — including photos in libraries you can't otherwise browse.
- "On this day" on the home dashboard now opens the photos in a full-screen viewer you can page through — across every year — instead of jumping to the Memories page.
- Slideshow suggestions moved to where slideshows live. The event/trip suggestions that turn into slideshows now appear under the Slideshows tab as "Suggested slideshows," so the Memories tab stays focused on your "On this day" anniversaries.

## 1.9.2 — Fix photo/video uploads on Unraid (read-only media path)

- Fixed uploads failing on Unraid. Adding a photo or video writes files into your library folder, but the install template mapped the media path read-only, so uploads failed (scanning, which only reads, still worked). The template now maps Media Storage as Read/Write. If you installed an earlier version, edit the container in Unraid and change the Media Storage path's access mode from Read Only to Read/Write — no reinstall needed.
- When a library folder can't be written to, uploads now show a clear message explaining that the media path needs to be Read/Write, instead of a raw filesystem error.

## 1.9.1 — Uploaded photos and videos are filed into dated folders

- Photos and videos you upload to the gallery now go into dated subfolders (a Year / Year-Month-Day folder) inside the library, based on each file's capture date — so uploads blend into your folder structure instead of piling up at the top of the library folder. A file with no embedded date is filed under the day you uploaded it. Files already in your library aren't moved.

## 1.9.0 — Gallery slideshows: build, set to music, and export as a movie

- Create custom slideshows in the gallery. A new Slideshows tab lets you make a named set, add photos to it (from the Timeline's multi-select or the photo viewer), drag to reorder, and choose a transition (crossfade, fade, slide, Ken Burns, or none) and how long each photo shows. Press Play to watch it full-screen with your settings.
- Set a slideshow to music. Pick from six built-in royalty-free beds — three gentle ambient pads and three melodic ones (Sunlit Days, Homeward, Quiet Snowfall) — or upload your own track. Preview any track in place; the music plays along with the live slideshow.
- Memories suggests slideshows for you. The Memories tab now gathers your photos into events and trips — clustered by when and where they were taken and who's in them ("August 24–25, 2007 · with Lucas") — and one tap turns a suggestion into a ready-to-edit slideshow. A "Surprise me" button picks one at random. The "On this day" anniversaries you already had are still there.
- Export a slideshow as a movie. Render it to a downloadable MP4 — your photos and video clips, transitions, and music, encoded in the background with live progress. Watch it right in the editor or download it to share. Videos are included (capped so one long clip can't dominate); a Ken Burns slideshow exports with a crossfade.
- Anyone can view a slideshow; only its creator and admins can change it. Editing a slideshow marks its movie for a fresh render so a download is never out of date.

## 1.8.23 — Gallery slideshow and clearer sub-view navigation

- Play any gallery view as a slideshow: a new play button opens the viewer full-screen and advances through your photos automatically, looping back to the start after the last one. Pick the pace (3, 5, or 10 seconds per photo), and videos play in full before it moves on. Press Space to pause or resume.
- Every gallery sub-view now has a clear Back button. From inside an album, a person's photos, or a folder it steps back to that list; from Memories, Albums, Folders, People, or Map it returns to the main gallery.
- Removed the “Documents” and “Files” placeholders that were marked “coming soon” in the navigation and the Add library screen.

## 1.8.22 — Metadata cover thumbnails — fixed for real, no more server hang

- Provider cover art (iTunes, Audible, Open Library, FantLab, LibriVox) shows as a preview thumbnail again in the metadata search — the browser now loads these covers directly, so they appear reliably.
- Fixed a server hang that could take the whole app offline during a metadata search: a cover download could try an IPv6 address on an IPv4-only host (e.g. Unraid) and crash the process. Remote image and metadata fetches now prefer IPv4 and fail gracefully instead of taking the server down.

## 1.8.20 — Shared audiobook player: tighter layout and one-line controls

- The shared audiobook player is more compact — a smaller cover and tighter spacing bring the whole player closer to one screen.
- Volume, speed, and the sleep timer now stay on a single row at every width, including on mobile (the volume control is a little smaller and shrinks to fit).
- The chapter list now opens upward as a scrolling popover above the Chapters button, instead of pushing the rest of the player down.

## 1.8.19 — Polish for the shared-audiobook player

- The shared player's speed control now shows the multiplier with a small dropdown arrow, instead of a speedometer icon that looked clipped along its bottom edge.

## 1.8.18 — A fuller shared-audiobook player and domain-aware share links

- Shared audiobook links now open a proper player: volume, playback speed (0.75×–2×), and a sleep timer (15/30/45/60 minutes, or end of chapter) — the same controls the in-app player has. Chapters and Download are unchanged.
- Fixed the shared player's progress bar being nearly invisible on light themes — the unplayed part of the seek bar was white on a white card. It now shows a clear track in every theme.
- Share links now use the address you're actually visiting. If more than one domain points at your library, a link you create while on one domain points back to that same domain instead of a single fixed address. (Invite links already worked this way.)

## 1.8.17 — Redesigned category browsing and smarter genre shelving

- Categories now browse as clean, colour-coded tiles — a genre icon on its own accent colour — instead of stretched stock-image covers, and they look right in every theme.
- Smarter automatic shelving: more common genres are recognised, so books land in the right category more often. Historical novels now file under Classics & Literary instead of (non-fiction) History, and two new shelves — True Crime and Religion & Spirituality — split out of the crowded Science & Culture. The generic Fiction catch-all is now labelled General Fiction.
- Category editor: rename a mapped keyword in place (no more delete-and-re-add), and the scanned-tags list gained a search box and paging.
- The Labels → Tags page now pages long tag lists, and its back button is a lighter, left-aligned link.

## 1.8.16 — Flat-folder audiobooks, per-folder gallery rescan & missing-photo cleanup

- Audiobooks: a new "Each file is a book" scan option for a library. Turn it on and every audio file sitting directly in the library folder becomes its own book — ideal for a flat folder of single-file audiobooks (a pile of fairy tales, radio plays, and the like). Files tucked inside subfolders still group into one book per folder as before.
- Gallery: rescan just one folder. In the Folder view, admins now get a "Rescan this folder" button that reprocesses only that subtree instead of the whole library — much quicker when you've only touched one folder.
- Gallery: missing photos are now tracked and tidied up. When a photo's file disappears from disk, it's hidden but kept (with its last-known thumbnail) on a new "Missing photos" page under Control panel → Libraries. A weekly cleanup permanently removes ones that have been missing longer than a grace window (default 30 days, configurable); photos still on disk are never touched.
- Ebooks: a scan rule can now target the whole library from its root folder, not just a subfolder.
- Face recognition: the window is wider, its Health tab scrolls instead of overflowing on long lists, and the duplicate-person avatars are larger and easier to compare.
- Metadata: FantLab lookups no longer hang when their server is slow, and show a clear "try again later" message when it's temporarily unavailable.

## 1.8.15 — Share photos with people, download whole sets, and a reworked album page

- Share photos with a specific person, not just a link: the photo-set Share dialog gained a People tab. Pick someone in the household, choose how long they get access (or no expiry), and the photos show up under their "Shared with me" — even for photos in a library they otherwise can't see. You can see who has access and revoke it anytime.
- Download everything at once: a shared photo link now has a "Download all" button that zips the whole set, and each album has a "Download album" option that zips the photos you can see.
- Shared links now say who shared them — "So-and-so shared these photos with you" — right at the top.
- Memories gained the Timeline's selection tools: tap to select photos, a Select button, and a per-year checkbox to grab a whole year at once. Date headers on both the Timeline (per day) and Memories (per year) now have a Share button to share that group's photos in one click.
- The album page was rebuilt: a bigger cover, the item count, and a tidy row of icon controls (a … menu, sort, and select). The … menu holds Rename, Set cover photo (now a photo picker), Download album, and Delete. Selecting inside an album lets you act on its photos in bulk.
- "Add to album" is now a searchable grid of album covers with dates instead of a cramped list — and album names no longer get cut off.
- Photo thumbnails are a bit larger across the gallery, and opening a photo no longer tucks the "next" arrow behind the details panel.

## 1.8.14 — The selection bar now stays with you

- When you're selecting photos, audiobooks, or ebooks, the action bar (Favorite, Add to album/collection, Share, Delete, and the like) now stays pinned to the top of the screen as you scroll, instead of scrolling off with the page. Its buttons are always within reach no matter how far down a long list you go.

## 1.8.13 — Albums, bulk actions, and share links for photo sets

- The gallery gets Albums — your own hand-picked photo sets, spanning every gallery library. A new Albums tab shows them as cover cards; inside, photos read chronologically (or in the order you added them — your choice), and open in the usual viewer. Everyone in the household can view an album; only the person who made it (and admins) can change it. Deleting an album never touches the photos.
- Adding photos is built for batches: select photos in the Timeline or Folders (day checkboxes select whole days) and use "Add to album" — or add a single photo from the viewer. The dialog can create a new album and add to it in one step.
- The selection bar gained more actions and stays pinned to the top while you scroll: Favorite the whole selection at once, add it to a collection, or share it (below) — and Select mode is now available to everyone, not just people who can delete.
- Share a set of photos with anyone via a quick link: select, hit Share, choose how long the link lives (1–30 days), and send it. No account needed on their end — they get a clean photo grid with a full-screen viewer (arrow keys work) and per-photo downloads. Links are snapshots of what you selected, only include photos you're allowed to share, and can be revoked anytime from the same dialog.
- Small fix: the viewer button that said "Add to album" while actually adding to a collection now says "Add to collection" — the new albums button sits right next to it.

## 1.8.12 — Gallery, day by day — a Memories tab, richer filters, and edit-in-place photo details

- The Timeline now groups photos by day ("July 4, 2023") instead of by month, and every day header has its own checkbox: one tap selects that whole day (and turns selection mode on), another deselects it. In selection mode only the photos you've picked show a check — no more wall of empty circles.
- Memories grew into a full view: a Memories tab (next to Timeline/Folders) with one section per year and date headings, where flipping through photos flows continuously from year to year. The strip cards on the Timeline are bigger, and both they and Home's "On this day" tiles now open the Memories view at that year.
- Filtering and sorting were reworked: the filter panel adds Media type (photos/videos) and Months (say, every July across all years — combine with a year to narrow to one), and the header dropdown now sorts the timeline by date taken or by date uploaded, with the day headers following whichever you pick.
- Opening a photo now shows its details right away, and you edit them right there: a pencil beside Description, Date, and Tags edits each in place (the separate edit window is gone; the name stays as-is). The folder line is clickable and jumps straight to that folder in the Folders view.
- Photos without a location can finally get one: click the map in the photo's details to drop a pin (drag to fine-tune), or remove a wrong one. Manually set locations survive library rescans — same as manually set dates — and the photo immediately shows up on the Map view and in the "Has location" filter. Your original files are never touched; edits live in the app's database.
- Fixed the "Too Many Requests" error when loading more and more of the timeline: thumbnails no longer eat into the request budget the app itself needs, so long scrolling sessions (and big People pages) stay smooth.

## 1.8.11 — Memories — "On this day" in the gallery and on Home

- The gallery Timeline now opens with a Memories strip: photos taken on today's date in past years, one card per year ("2019 · 12 photos"). Tap a year to flip through that day's photos in the lightbox. If nothing was taken exactly on this date, it looks a few days around it — and failing that, this month in past years — and the heading tells you which ("On this day", "Around this day", "This month over the years").
- The Home dashboard gets its first gallery row: "On this day" tiles, one per year, that jump straight into the gallery. It only appears when there really are photos from this date in past years — no filler.
- Memories follow your clock, not the server's: the date that counts as "today" is the one on the device you're looking at.

## 1.8.10 — A usable People page — and a way to spot split-up people

- The People page no longer chokes when there are lots of faces. With hundreds or thousands of people it used to fire off every avatar thumbnail at once — tripping the server's "Too Many Requests" limit, so a wall of person cards came up blank/broken. People now load a page at a time (with a "Show more people" button), avatars are kept by your browser instead of re-fetched on every visit, and if one can't load you get a tidy placeholder instead of a broken-image icon.
- New "Health" check for face grouping (People → Face recognition → Health, admin only). Face grouping is deliberately cautious — it would rather split one person into two groups than merge two people by mistake — so the same person can end up spread across several clusters. This tool measures exactly how often that's happening: it shows how many of your people have a look-alike cluster that's very likely the same person, a breakdown of how close those clusters sit to the automatic merge line, and a list of the most likely duplicates side by side with a one-click Merge for each. It's the answer to "is it under-grouping, and which ones should I combine?"

## 1.8.9 — All of a person's photos — and a much faster gallery

- Opening a person in the gallery now shows every photo they're in. Before, it stopped at the first 200 — so someone with thousands of photos looked like they only had a couple hundred. There's now a "Load more" button (like the Timeline), and the count at the top shows the real total.
- The gallery also stops choking on people and albums with lots of photos. Opening a big person could fire hundreds of thumbnail requests at once and trip the server's "Too Many Requests" protection, leaving the app stalled for a minute or two before it recovered. Thumbnails you've already seen are now kept by your browser and reused instead of re-fetched every time, so scrolling back, reopening a person, and revisiting the timeline are instant and no longer flood the server.

## 1.8.8 — Right face on the person avatar

- Fixes a person sometimes showing the wrong face as their avatar — a different person entirely — even though their photos were grouped correctly. The avatar was picked purely by how sharp/large the detected face was, so a crisp bystander from a group photo (or the odd mis-grouped face) could win. It now picks the clearest face that actually looks like that person (closest to the group's average), so the avatar matches the people inside. New scans get the right avatars automatically; to refresh avatars on libraries you've already scanned, use "Regroup people" in the Face recognition window once.

## 1.8.7 — Face grouping no longer freezes the site (and is far faster)

- Fixes the real cause behind the earlier reports of the site freezing during a face scan. After every photo was scanned, the app still had to GROUP the detected faces into people — and on a large library that step ran for minutes on the same thread that serves the website, so the site appeared frozen until it finished (and if you restarted during it, people never showed up). On a ~12,600-photo / ~9,700-face library this grouping step is now about 65× faster and, crucially, hands time back to the website while it works, so the app stays usable throughout. Existing detected-but-ungrouped faces are grouped automatically on the next startup — no rescan needed. Grouping results are unchanged; only the speed.

## 1.8.6 — Interrupted face scans no longer lose their people

- If a face scan was interrupted partway (a restart, a crash, a power blip) after it had finished detecting faces but before it grouped them into people, the People page could come up empty — as if the scan never ran, even though the work was done. The app now finishes that last grouping step automatically on the next startup, so your people show up without needing to rescan everything. (Combined with the responsiveness fix in 1.8.4, interrupted scans should be far rarer to begin with.)

## 1.8.5 — Clearer connection banner

- The "No internet connection" banner now tells the truth about what's wrong. It only says that when your device has actually lost its network; when your device is fine but the server isn't answering (restarting, or briefly busy), it now says "Server not responding" instead — which is the accurate message for a home-hosted app that doesn't need the internet. It also waits for two missed check-ins before showing anything, so a single slow moment no longer flashes the banner.

## 1.8.4 — Face scans no longer freeze the site

- The site stayed responsive… except while faces were being scanned, when it could crawl or appear frozen until the scan finished. The scan was using every CPU core for the whole run, leaving nothing for the web server. It now deliberately keeps one core free, so the app stays usable while a scan runs in the background — the scan just takes a little longer. If you want to tune this, the FACE_ORT_THREADS setting controls how many CPU threads a scan may use (set it to 1 to be gentlest on the machine).

## 1.8.3 — Tasks page fixes: accurate durations, batched rescans, tidier history

- Task durations are honest now. A task that waited in the queue behind others used to show the whole wait as its run time; the Started time and Duration on the Tasks page now measure from when the task actually began running.
- "Rescan" for faces now works in visible batches, just like turning face recognition on does. Instead of one long opaque job, a rescan queues numbered batches ("batch 2 of 5") you can watch progress through — and a run still pauses after 3 hours and continues the next night. Your named people and manual tags are kept; each photo's detected faces refresh as its batch runs.
- The finished-task history is easier to read. A long result or error message now wraps onto multiple lines within its column instead of stretching the row into one cramped line.
- No more overlapping scans. Starting a face scan while one is already running (or queued) is now refused with a clear message, and the nightly scheduled scans skip themselves if a library or face scan is still running — they run again at their next scheduled time rather than stacking up.

## 1.8.2 — Security hardening for the photo & video folder view

- Closed a small denial-of-service opening in the gallery's folder browser: a specially crafted folder-path request could make the server do a lot of needless work. The path is now trimmed with a fast linear scan and capped in length, so browsing behaves exactly as before while the expensive case is gone. No action needed on your part.

## 1.8.1 — Fixes the 1.8.0 image failing to start

- The 1.8.0 Docker image could crash immediately with "Cannot find module 'detect-libc'" — the image-slimming step trusted npm's dev-dependency labels, which wrongly marked two of the image processor's runtime libraries as removable. The build now keeps exactly the server's production dependency tree (computed from the lockfile), and a new build-time check imports every runtime dependency before an image can publish — so this class of breakage can't ship again. If you hit the crash, just update to this version.

## 1.8.0 — Gallery search with advanced filters, BMP photos fixed, slimmer Docker image

- The photo & video timeline now searches and filters like the audiobook catalog. The search box matches titles, captions, folder and file names, and named people. The new Filter button adds People, Years, an exact Date-taken range, Tags, Cameras, File size, and Location (has / has no GPS) — filters combine, every active one shows as a removable chip, and filtering from the Folder view jumps you to the matching Timeline results.
- Old BMP photos finally show up properly. Bitmap files (and any other format the image engine can't read) are now converted through the bundled ffmpeg, so they get grid thumbnails, lightbox previews, dimensions — and faces. Existing BMP items heal on the next library scan, no manual work needed.
- Empty files no longer appear as broken photos. A zero-byte file (usually a failed copy) is skipped by the scan and cleaned out of the gallery if it was indexed before; if the file ever gains content, the next scan picks it up.
- The Docker image lost about 700 MB. It now ships only production dependencies and only this platform's binaries — nothing changes in how you run it, the download and the disk footprint are just much smaller.
- Deleting a library now also reclaims the thumbnails it generated, instead of leaving them behind in the data folder.
- Face scanning can try a GPU (experimental). Set the FACE_ORT_PROVIDERS environment variable (e.g. "dml,cpu" on a Windows machine) to run face detection on an accelerator; the scan falls back to CPU automatically — at startup or even mid-scan — if the GPU can't handle the models.

## 1.7.2 — Face recognition housekeeping: disk cleanup, unreadable photos, leaner nights

- Face-crop images no longer pile up on disk. The little face avatars are now deleted whenever their photo is rescanned, trashed, or its face data is cleared — and "Regroup people" additionally sweeps out any leftovers from before this update, reporting how many it removed on the Tasks page.
- Photos that can't be read stop clogging the scan. A photo that fails to process (a corrupt or unsupported file) is now retried up to 3 times — always after every fresh photo — and then set aside instead of being re-attempted night after night. The Face recognition window shows these as "unreadable" next to the scan progress; a full Rescan gives them another chance.
- Nightly face scans got much cheaper. Regrouping people now happens once at the end of a scan run, and only when something actually changed — a night with no new photos finishes in moments instead of re-grouping every library for nothing.
- Person avatars behave. Removing someone from a photo ("not this person") also removes that face as their avatar, avatars never show a face from a library you don't have access to, and a hidden person can no longer be opened by a direct link. Database note: this release adds columns to a face-scan table without a migration — recreate the database (it rebuilds and rescans on start) or clear face data and rescan.

## 1.7.1 — Face-scan batches visible up front

- The Tasks page now shows a face scan's whole backlog the moment it starts. An initial or nightly scan is queued as numbered batches of 1,000 photos — "Face scan · batch 1/3" running, the rest waiting in the Queued list — so you can see exactly how much work is lined up and how far along it is. Each finished batch is recorded in the history with its own counts, and the nightly job's log line reports how many batches it queued.
- Batches stay honest about change: photos added or removed while a scan runs are picked up (or skipped) automatically, and if the 3-hour nightly window runs out, the remaining queued batches step aside and the next night picks up where things left off.

## 1.7.0 — Nightly library scans, a new Tasks page + smarter face grouping

- Your libraries now stay fresh on their own. Three new scheduled jobs scan audiobook, ebook, and photo & video libraries every night, each at its own randomized quiet-hours time (between 01:00 and 04:59) so they don't all start at once. And schedules are fully editable now — pick the day of the week (weekly), day of the month (monthly), and the exact time for every job under Control panel → Libraries → Scheduled jobs.
- "Job logs" is now Tasks. Running tasks show a circular progress indicator with live counts and an estimated time remaining ("1,200 of 5,000 items · 24% · about 40 min left"), queued tasks list their position in line, and the finished history is paged. Photo, ebook, and face scans all report live progress now — and the estimate is based on the recent scanning rate, so it stays honest even when a scan races through already-cataloged files first.
- One heavy task at a time. Library scans and face recognition now run strictly one after another instead of competing for CPU and disk — whatever else is triggered simply waits in the queue and starts the moment the current task finishes.
- Face grouping fights fragmentation. Groups of the same person that clearly belong together are now merged automatically after every scan, your manual merges are permanent (reclustering re-unites them instead of splitting them back apart overnight), and stray one-photo groups fold into the right named person. Existing fragments start consolidating on the next scan or Regroup — no rescan needed.
- Face scanning is polite about big backlogs. The nightly face scan now runs last (05:00, after the library scans, so tonight's new photos get their faces tonight), works in batches of 1,000 photos with people appearing progressively after each batch, and pauses after 3 hours — the remainder continues the next night automatically. Manual full rescans still run to completion. Live scan progress now lives on the Tasks page; the Face recognition window points you there.

## 1.6.1 — Automatic maintenance schedules + tidier face-recognition window

- Maintenance now runs itself. The upkeep tasks under Control panel → Libraries → Scheduled jobs come switched on with sensible schedules — a nightly scan for faces in newly added photos (01:00), plus weekly job-log cleanup (00:30) and recycle-bin emptying (00:45). The face scan only touches new or not-yet-current photos, so it's cheap when nothing has changed. Change the frequency or turn any of them off whenever you like.
- Tidier Face recognition window. The per-library switches and the grouping-strength control are now split into two tabs, and the library list scrolls when you have many libraries. Grouping strength also now defaults to its strongest setting, for cleaner, more consolidated people with the new model. A note marks the feature as experimental — grouping isn't perfect, so expect to merge or rename people occasionally.

## 1.6.0 — Sharper face recognition + live scan progress

- Face recognition now uses a more accurate recognition model (ArcFace ResNet50). It's noticeably better at telling people apart across years, ages, and lighting, so the groups it makes are cleaner — especially in family photos that span a long time.
- One-time rescan needed after you update. Because the face model changed, existing face data doesn't carry across: open a gallery's People tab → Face recognition → Rescan to rebuild it (or turn on the new scheduled job below and let it happen automatically), then re-name anyone you'd already named. On a large library the first rescan is CPU-intensive and can take a while — it keeps running in the background, so you can close the window.
- Live scan progress. The Face recognition window now shows a progress ring with "X of Y photos" and an estimated time remaining while a scan is running, so you can tell it's working and roughly how much is left.
- Faster scans. All the faces in a photo are now recognised together in one pass instead of one at a time, which helps offset the heavier, more accurate model.
- New "Scan new photos for faces" scheduled job (Control panel → Libraries → Scheduled jobs). Switch it on to automatically find faces in newly added photos every day, week, or month. It only processes new or not-yet-current photos, so it's cheap when nothing has changed. Off by default.

## 1.5.0 — Scheduled maintenance jobs + control-panel tidy-up

- New Scheduled jobs tab (under Control panel → Libraries). Two built-in upkeep tasks — "Clean job logs" (trims the job history to the most recent 100) and "Empty recycle bin" — that you can switch on, set to run every day, week, or month, or trigger once with "Run now". Both are off by default.
- Control panel reorganised: the job history now lives under Libraries (as "Job logs", alongside Scheduled jobs), and Backup moved under Config. Old links still work.
- Face recognition: you can now remove all face data for a single gallery library — open a gallery's Face recognition window and use the new delete button (it asks first and explains exactly what's cleared). Your photos and any people who also appear in other libraries are kept. Rescan is now a compact icon too.
- Clearer on/off switches replace the old tick-boxes for automatic backups, scheduled jobs, and per-library face recognition.
- Library list polish: each library's Scan rules and Face recognition actions now lead the row and line up neatly across every library type.

## 1.4.2 — A stronger face-recognition engine (+ Credits page)

- Face recognition now runs on a stronger, industry-standard model — InsightFace's SCRFD detector plus ArcFace — entirely on your own server. It tells different people apart far more reliably and finds faces more thoroughly, so the groups it makes are noticeably cleaner.
- One-time rescan needed after you update. Because the underlying face model changed, your existing face data doesn't carry across: open a gallery's People tab → Face recognition → Rescan to rebuild it, and re-name anyone you'd already named (just once). On a large library the rescan is quickest when the app is started normally (a production start) rather than in development.
- Faster, steadier scans: each photo is now decoded a single time instead of several times per face, and a photo that fails to process is skipped and logged rather than being silently recorded as having no faces.
- New Credits tab on the About page, acknowledging the open-source projects this app is built on.

## 1.4.1 — Face recognition: sharper grouping, face thumbnails & fixes

- Much better grouping. Face recognition now keeps different people apart far more reliably — it no longer lumps several people into one group. The trade-off is that one person can appear as a few separate groups; combine them with Merge, and use the new "Grouping strength" slider in the Face recognition popup to make grouping looser or stricter, then press "Regroup people" to apply it (no need to rescan your photos).
- Person thumbnails now show the actual face. A group's icon is a close-up crop of the person's face instead of the whole photo, so you can tell who each group is at a glance. Existing libraries fill these in the first time you press Regroup.
- Turn face recognition on per library. The Face recognition popup on the People tab now has a switch for each gallery library plus a Rescan button, instead of a single global on/off.
- Removing a person from a photo now works properly — including faces the app detected automatically. Use the "×" on a photo in a person's page to take it out of that group, and it stays out even after a full rescan.
- Rescan now asks for confirmation and keeps your work: your names, manual tags, and the photos you've removed from named people are all preserved.

## 1.4.0 — People in your photos — tag faces and recognise them automatically

- New: a People view in the gallery. Open a photo's details and add the people in it — type a new name or pick someone you've added before — then browse your library by person from the new People tab, where each person shows as a card with how many photos they appear in. Tagging is per photo, so it stays quick.
- New (optional): automatic face recognition that runs entirely on your own server — nothing is ever sent to the internet. An administrator turns it on from the gallery's People tab and presses "Scan for faces"; the app then finds faces in your photos and groups the same person together for you. Each group starts out "Unnamed" — give it a name once and it becomes a person like any other.
- Tidy up what it finds: rename a group, merge two groups that are really the same person, or delete a group — your photos are never affected, they're just untagged. Naming a group keeps it learning, so a person you've named gathers their new photos automatically on the next scan.
- Private and off by default: face recognition only runs after an admin enables it, and the models it uses are bundled with the app, so there are no downloads and no outside services involved.

## 1.3.10 — Photo & video gallery

- New: a photo & video gallery. An administrator can add a Gallery library (Control panel → Libraries) pointed at a folder of photos and videos. Browse it three ways — a Timeline grouped by month (using each photo's date), a Folders view that mirrors your folders on disk, and a Map that plots geotagged photos and videos so you can see where they were taken. Opening one shows it full-screen with its details (date, dimensions, camera, location); videos play inline.
- Upload straight from the app. In a gallery you manage, the Upload button takes a batch of photos and videos — or a whole folder — and adds each as its own item, reading its date and building thumbnails automatically. Libraries that point at an existing read-only folder are never written to.
- Share a photo or video. Create a guest link anyone can open without an account to view and download a single photo or video, or share it directly with another person's account — the same sharing audiobooks and ebooks already had.
- Tidy up in bulk. A Select mode lets you tick several photos or videos and move them to the Recycle Bin in one go, where they can be restored.
- See where a photo was taken. A photo's details panel now shows a small map pinned to its location when the photo carries GPS data. Viewing any map loads map tiles from OpenStreetMap — the only thing the app ever fetches from the internet.
- New stats pages. Control panel → Status now has Ebook and Gallery stats alongside Audiobook stats — library sizes and counts, ebook formats, photo/video totals, and the largest items.

## 1.3.9 — Quotes & bookmarks that work in the installed app — even offline

- Quotes are reachable in the installed app. The Quotes page now appears in the phone app's Profile menu (and the desktop account menu), so you can get to everything you've saved without the desktop sidebar.
- Selecting text works reliably on phones and tablets. The highlight toolbar now appears dependably when you select a passage on a touch screen — previously you'd often get only the system's copy menu. The toolbar also sits clear of the screen edges.
- Highlight and bookmark while reading offline. If you're reading a downloaded book with no connection, the highlights and bookmarks you make are saved on the device and sync automatically the next time you're online — matching how your reading position already worked.

## 1.3.8 — Save quotes & highlights from your books

- Highlight as you read. Select any passage in the ebook reader and a small toolbar appears — pick a colour to highlight and save it, or copy the text. Your highlights stay marked on the page, and tapping one lets you recolour, copy, or remove it.
- A new Quotes page. Everything you've saved lives under My Library → Quotes, grouped by book. From there you can copy a quote, edit its note, jump straight back to the exact spot in the reader, or delete it.
- Bring in quotes from anywhere. Use "Add quote" to save a passage from any book — including ones that aren't in your library — by typing the text and the title and author yourself. If a book is later removed, its quotes are kept (with the title and author preserved) rather than lost.

## 1.3.7 — Reliable offline ebook reading & tidier collections

- Downloaded ebooks open reliably. Opening an ebook you'd saved for offline reading could fail with a hard-to-read "could not load" message, even while online. Saved ebooks now open straight from the downloaded copy every time, and any reader error is now clearly legible instead of washed out.
- Collections look right on phones. On a collection's page the title no longer gets squeezed next to the "Play all" and "Delete" buttons — those drop onto their own line — each book's controls move to their own row so the title stays readable, and the empty book placeholder icon is gone.
- Read button for ebooks in a collection. Ebook entries in a collection now have a Read button that jumps straight into the reader, matching the Play button audiobooks already had.

## 1.3.6 — Layout fixes for tablets & phones

- Tablets keep the left menu. On iPad-sized screens (and other tablet widths) the navigation no longer collapses into an awkward strip across the top — the familiar left sidebar stays put, and only actual phones switch to the bottom tab bar.
- Long menus scroll instead of overlapping. When a side menu is taller than the screen (e.g. the Control panel on a short window), the menu now scrolls on its own while Logout and the footer stay pinned at the bottom, so nothing overlaps or gets pushed off-screen.
- Tidier book rows. Fixed a glitch where the tops of the next row of book covers could peek out below the "Continue" and "Recently added" rows on some screen sizes; each row now ends cleanly on one line.
- Theme picker fits phones. On the Profile → Appearance page, the theme tiles now lay out as two neat columns on a phone instead of cutting a third tile off the edge.

## 1.3.5 — A real installed-app experience on your phone

- Pick up where you left off, front and center. On phones, the Home screen now opens with a large "Continue listening" / "Continue reading" card for your most recent in-progress book — one tap to jump straight back in, with a Save-for-offline button right on the card.
- A true offline Home. When your phone has no connection, the installed app's Home screen now shows just the books you've saved to the device — ready to play or read — instead of a page of covers it can't load.
- Phone navigation that behaves like an app. The bottom tab bar (Home · Media · Offline · Profile) now stays put on the Downloads and account pages, and the Profile tab opens a quick sheet with your account and library shortcuts (Favorites, Bookmarks, Collections, Shared with me, and sign-out). The duplicate top menu on small screens is gone.
- An easy way out of the player. The full-screen player on phones now has a back button in the top-left, so you can step back to where you were — previously there was no on-screen way to leave it.
- Cleaner Home, consistent lists. The Home screen now shows your 5 most recent in-progress books and 10 newest additions, with the full lists one tap away under "View all" — and those lists now match the Home screen's look on phones. Also refined the pop-out audiobook player controls.

## 1.3.4 — Sidebar quick-links & a new Help page

- New Help page, plus quick links in the sidebar. Every page's side menu now ends with a small footer — Logout, plus one-tap icons for About, Help, and Report a bug. The new Help page gathers the user guides (two-factor sign-in, putting your library on the internet) and a direct "report a bug" link to GitHub all in one place.
- Tidier, more consistent navigation. The main side menu is a little more compact, and the main, Control panel, and account/library menus now share the same row sizing so things feel consistent as you move around. (Logout now lives in the sidebar footer instead of the account drop-down menu.)

## 1.3.3 — Refreshed navigation & consistent tabbed layouts

- Your library and account pages now use a left-hand menu — the same style the Control panel uses. Profile, Favorites, Bookmarks, Collections, Shared with me, and Downloads are grouped under "Account" and "My Library" in the sidebar, replacing the old row of tabs across the top of the page.
- Polish: the Profile, Config, and Security pages now share one tabbed layout. Each has a heading with an icon and a short description, and every tab carries its own icon. Nothing moved — the same settings are in the same places — it's just easier to scan and visually consistent across the app.

## 1.3.2 — Admin sign-in unlock & clearer auth logs

- New (admin): unlock a locked account without waiting. After too many failed sign-ins an account is temporarily locked; Control panel → User management now shows a red "Locked" badge on that account with an Unlock button, so you can clear the lockout and let the person try again right away instead of waiting it out.
- The activity log now records which email address a failed or refused sign-in was for, so you can tell which account someone was trying to reach — useful for spotting who's locked out or being targeted.

## 1.3.1 — Fix: container could fail to start (two-factor dependency)

- Fixed a packaging bug in the 1.3.0 container image: a two-factor sign-in dependency (otplib) was missing from the published image, so the app could crash on startup with a "Cannot find package 'otplib'" error before it finished loading. The image now bundles it. If you ran into this, just update to 1.3.1 — there's nothing to configure and no data is affected.

## 1.3.0 — Security: two-factor sign-in & internet-ready hardening

- New: two-factor authentication (2FA). Add a one-time code from an authenticator app (Google Authenticator, Authy, Apple Passwords, 1Password…) to your sign-in, so a stolen password alone can't reach your account. Turn it on under Profile → Two-factor authentication: scan the QR code, enter a code to confirm, then save the backup codes it shows (each works once if you ever lose your phone). You can regenerate the codes or turn it off at any time. Locked out with no phone and no backup codes? An admin can reset it for you from Control panel → Users.
- New: a Security page in the control panel (admin) that gathers the new protections in one place. Accounts now lock for a while after several failed sign-ins, and an IP address that keeps failing is blocked automatically — the thresholds (how many tries, how long) are adjustable there. You can also block or unblock specific IPs by hand, mark trusted home-network ranges that skip the extra checks, and set a password policy (minimum length, and optionally requiring a mix of letters, numbers and symbols) that applies whenever a password is set.
- New: suspicious-activity email alerts. When email is set up, admins are notified about things worth a look — an account getting locked, an IP being auto-blocked, a new administrator account, or two-factor being turned off. (Configure email under Control panel → Config → Email.)
- Hardening so the library can be opened to the internet safely: enforced browser security headers (Content-Security-Policy and friends), CSRF protection on every change you make, sign-in rate limiting, and a TRUST_PROXY_HOPS setting so the per-IP protections see the real visitor when you run behind a reverse proxy. A new guide — docs/users/exposing-to-the-internet.md — walks through doing it properly (HTTPS, secure cookies, proxy setup), and a bundled dependency carrying security advisories was updated.
- Everything here is optional and off by default, so a home-network install is unchanged until you choose to turn it on.

## 1.2.15 — Send to e-reader, sleep timer & email change

- New: send any ebook to your Kindle or Kobo by email. Open an EPUB or PDF book's page and choose Send to e-reader, and it arrives on your device. Setup is two steps: an admin fills in the server's email (SMTP) details under Control panel → Config → Email and sends a test, and each person adds their own e-reader address — for example you@kindle.com — under Profile → Send to e-reader. For Kindle, also add the server's sender address to Amazon's approved-senders list. EPUB and PDF can be sent.
- New: a sleep timer in the audiobook player. Tap the moon button next to the speed control and pick 15, 30, 45 or 60 minutes, or End of chapter — playback pauses when the time is up, the button shows a live countdown, and the timer pauses whenever you pause.
- You can now change the email address you sign in with. Under Profile → Email, choose Change email and confirm with your current password; your other devices stay signed in.

## 1.2.14 — Custom scan rules

- New: custom scan rules for ebook libraries. When a folder is organised its own way — say Author / Series / "01. Title" — you can teach the scanner that exact shape instead of living with the default grouping. Open Control panel → the ebook library → Scan rules, give the rule a name, browse to the folder(s) it should cover, then describe the layout with a pattern made of {author}, {series}, {position} and {title} tokens (there are ready-made presets and a click-to-insert palette). A Preview button dry-runs the pattern over the real files so you can see how each book will be read before you save. Rules apply on the next rescan.
- The rule editor is split into two clear tabs — "Name & folders" and "Rule". A Browse-folders button opens a picker rooted at the library, and the folders you choose appear as a grid below, each removable with one click.
- Matching copes with how files are really named: "1. Title" and "1.Title" (no space after the number) are both understood, while genuine decimals like "2.5" stay intact. If a folder nests an extra level — for example a "universe" folder holding several sub-series — add a second rule on that deeper folder and use the {ignore} token to skip the wrapping level.

## 1.2.13 — Ebook metadata, bulk edit & FantLab

- FB2 ebooks now have their author, title, year, genres (as tags), description and cover read from the file during scanning — previously only EPUBs were read, so FB2-only libraries showed bare filenames with no author or tags to filter by. Books saved in the older windows-1251 Russian encoding are decoded correctly too. Heads up: existing FB2 books won't gain this until you rescan that ebook library (Control panel → the library → Rescan); newly added FB2 files are read automatically.
- Edit several ebooks at once: on the Ebooks page choose Select, tick the books, then "Edit metadata" to overwrite author, category, language, tags or description across all of them — the same bulk editor audiobooks already had. The editor is a little wider now and keeps Tags on their own tab.
- Fixed Metadata Lookup for FantLab: search returns results again, titles that start with a number like "1. …" now match, and you can paste either a work link (fantlab.ru/work…) or an edition link (fantlab.ru/edition…).
- Filter panels show a search box as soon as a list has more than one option, so authors, tags and categories are quick to find in the Ebooks filters too — not just the long audiobook lists.
- Smaller touches: new libraries default to no owner (a "system" library) rather than being owned by you, and the Upload, Select, Filter and Sort controls at the top of the Audiobooks and Ebooks pages are now compact icons.

## 1.2.12 — Read FB2 ebooks

- FB2 ebooks now open in the in-app reader, the same as EPUB — with the table of contents, search, bookmarks, themes, and reading-position sync all working the same way. Until now an FB2 book could only be downloaded. PDFs still open in their own viewer.
- FB2 books can also be saved for offline reading on a phone or tablet, just like EPUB.

## 1.2.11 — Book editions & multi-format ebooks

- Group different versions of the same book as editions. On the Audiobooks or Ebooks page choose Select, tick the books that belong together, and use "Group as editions", naming the one that should lead. The library then shows the group as a single cover — with a small editions badge — instead of several look-alike duplicates, and the book's page gains an Editions switcher to flip between them. Each edition keeps its own details (a different translation, publisher, year, or narrator) and its own reading or listening position.
- An edition group can mix an audiobook and an ebook of the same title, so one book can offer both Listen and Read. From the book's page you can change which edition leads, or remove one from the group — removing the last pair ungroups them.
- Ebooks that come in several file formats — say EPUB, PDF, and FB2 of the same book — are now one book with multiple formats rather than separate entries. New ebook libraries now scan EPUB, PDF, FB2, MOBI, AZW3, TXT and RTF; the scanner groups files that share a name in one folder, the book's page lists every format under Files, and Read opens the best one for in-app reading (EPUB, then PDF) while the rest are there to download. Reader apps over OPDS now get one entry per book offering every format.
- Heads up for ebook libraries you already have: existing ebooks keep working untouched. To merge format-duplicates you already catalogued, rescan the ebook library once — that re-catalogs it fresh, so its reading positions, favourites, and bookmarks reset (your files on disk are never touched). Newly added ebooks group their formats automatically.

## 1.2.10 — One Authors page for everything

- Authors now live on a single page that spans your whole library, with an All / Audiobooks / Ebooks filter — just like categories. The separate per-section author lists are gone; Authors is in the main menu now (and the shortcuts inside Audiobooks and Ebooks still take you there).
- Clicking an author or narrator anywhere — including on a book's page — opens their unified page showing everything they made across audiobooks and ebooks.

## 1.2.9 — Unified author pages

- Authors and narrators now have one combined page that brings together everything they made across your library — their audiobooks and ebooks side by side, grouped by role (author, narrator). Before, the same person showed up as separate entries under audiobooks and ebooks.
- You can still browse Authors and Narrators from each section as before; every link now opens this unified person page, and your existing author links and bookmarks keep working.

## 1.2.8 — Smarter audiobook folder scanning

- With "Treat folder as book" turned on, a folder named like "Author - Title [Narrator]" is now read for its author, title, and narrator — so books organised that way get the right people even without embedded tags or an online lookup.
- Cover art is now picked up from TIFF (.tif) images and from a sidecar art folder (Covers/, Artwork/, …) next to the book, not just JPEG/PNG inside the book folder — handy for CD rips that keep scans separate.

## 1.2.7 — Ebook sharing

- You can now share ebooks just like audiobooks — create a guest link anyone can open without an account, or share a book directly with another person's account.
- Opening a shared ebook link shows the cover and title with Read and Download buttons: Read opens the book right in the browser (the reader for EPUBs, the built-in viewer for PDFs), no app or sign-in needed.
- Ebooks shared directly with your account now appear under "Shared with me" alongside shared audiobooks and open in the reader with your own reading position.

## 1.2.6 — Reader & offline screen redesign

- The ebook reader has a cleaner menu on phones and the installed app: a back button up top alongside quick Search, text size (Aa), theme, bookmark, and settings controls, plus a slim bottom bar showing chapters, a progress slider, and the current page.
- The reader's settings now carry the full set of options — theme, font, text size, line spacing, and page direction — and the desktop reader uses the same layout with the book cover and title centred.
- The Offline screen now lists downloaded books in the same one-book-per-row layout as the home screen, grouped under Audiobooks and Ebooks headings, each row with a one-tap delete button to free up space.

## 1.2.5 — Default covers, reader access & library fixes

- Audiobooks and ebooks without their own artwork now show a clean default cover — a blue headphones card for audiobooks and an orange book card for ebooks — across the library grids, book pages, the player, and the home screen.
- Reader access (OPDS) has moved from your Profile to Control Panel → Config, so reader tokens are now managed by an administrator in one place.
- A user or group can now own more than one library.
- Audiobook player: multi-file books now show the position as a track number instead of a chapter number (books with real embedded chapters still show chapters).
- Scanning a library whose source folder is missing or unreadable now stops right away with a clear error, instead of appearing to scan indefinitely.

## 1.2.4 — Library setup wizard refresh

- The Add library wizard now has a cleaner three-step flow: choose the library type, enter the core details, then review the settings before scanning.
- Advanced library setup now opens inside the parent wizard as a bottom-up overlay with Access, Upload, and Scanning tabs, plus Save and Cancel actions.
- The Details step is more focused: folder selection, owner, and public/private visibility are directly on the page, while advanced scan/upload options stay tucked away until needed.

## 1.2.3 — Mobile library & offline polish

- Audiobooks and Ebooks on phones / the installed app now use the same clean one-book-per-row layout as the home screen — cover, progress, run time or format, a play/read button, and a three-dot menu with the full library actions (favourite, mark played/read, add to collection, download, edit, delete).
- The mobile library header is now a compact icon row (search, filter, sort, upload) with a Browse menu for authors, narrators and series.
- Offline reliability: downloaded ebooks open in the reader while offline, covers are saved for offline viewing, and a progress bar shows while a download is still running.

## 1.2.2 — Faster offline detection

- The online/offline indicator now updates promptly when the server becomes unreachable, instead of waiting on the browser's slower built-in network check.

## 1.2.1 — Mobile home & app navigation

- The home screen on phones and the installed app was rebuilt: in-progress and recently-added books now appear as a clean one-book-per-row list with cover, progress bar, run time, and a play or read button.
- New four-tab bottom navigation — Home, Media, Offline, Profile — with a Media menu to switch between Audiobooks and Ebooks.
- Save a book for offline straight from the home list, open ebooks in the reader or audiobooks in the player with one tap, and see an online/offline indicator in the header.

## 1.2.0 — Profile, theme & bookmarks refresh

- Your account settings now live in one place: change your password and pick your theme right on the Profile page. Changing your password signs your other devices out automatically.
- Bookmarks were redesigned around the books they belong to. Bookmarks are grouped under each book (collapsed by default, with an audio or ebook badge), and every saved spot shows its chapter, position, and your note in a compact row — with a Read or Play button to jump straight back in, next to remove.
- The Favorites, Downloads, and Shared-with-me tiles now show a clear remove button.
- Tidied the Control Panel: the Gallery and Other Media placeholders are gone. New library types are added through the library wizard and managed under Libraries.

## 1.1.0 — Read on any device (OPDS)

- Your ebook library is now available over OPDS — the open catalog standard that reader apps speak — so you can browse and download your books in apps like KOReader, Moon+ Reader, Librera, and Thorium, including on e-ink devices such as Kobo and Kindle that the in-app reader can't reach.
- Set it up under Profile → Reader access (OPDS): create a token for each device, then paste its catalog link into the reader, or scan the QR code on a phone. If your reader asks for a username and password instead, the same token works as the HTTP Basic password.
- Each token is read-only and only ever sees the libraries you can already access — it is never your account password, and you can remove a device's token at any time without affecting your other devices.
- Browse the catalog by recently added, all books, author, category, or language, search the whole library, and download a book straight into your reader.

## 1.0.1 — Security hardening

- Rate limits applied to the two public invite endpoints (the link preview and the account-creation form) to prevent scripted abuse.

## 1.0.0 — Rebuilt library foundation

- Heads up before you update: this release rebuilds the library database on a new, cleaner foundation, and it does not carry the old data across. After updating, your libraries will look empty — open each one and run a scan to re-catalogue it from your files. Your audiobooks and ebooks on disk are never touched, so a scan brings everything straight back. Listening and reading progress, bookmarks, collections, favourites, and shares start fresh.
- Audiobooks, ebooks, and future media types now share one common foundation. Every library type gets the same categories, tags, collections, favourites, sharing, and search, and new types can be added later without disturbing what's already there.
- Authors and narrators are now shared across the whole app, so the same person's photo and biography show up everywhere they're credited — not just inside one library.
- A lot of behind-the-scenes tidying for reliability and consistency: one uniform way of recording dates and times across the app, and a cleaner data model that's faster to build on going forward.

## 0.31.0 — New EPUB reader

- The EPUB reader has been rebuilt from the ground up on a modern rendering engine. Chapter navigation that used to fail or jump to the wrong place on some books now works everywhere — the table of contents, the current-chapter title, and the reading progress all track the book reliably.
- A cleaner, immersive reading view: a centered page with adjustable text size and font (serif or sans), line spacing, and light, sepia, or dark themes. Switch between one-page, two-page, and continuous-scroll layouts, jump anywhere with the progress slider, and see an estimated time remaining.
- Full-text search across the whole book, plus bookmarks you can add, note, and jump back to.
- Open a book straight into the reader from its tile on the Ebooks page, and mark an ebook as read or unread from both the tile and the book's detail page — mirroring how audiobooks work.

## 0.27.0 — Home dashboard: Continue & Recently added

- The home page now opens on your real library instead of placeholder tiles. A "Continue listening & reading" row gathers the audiobooks and ebooks you're partway through — most recently played or read first — and a "Recently added" row shows the newest titles, both spanning audiobooks and ebooks together.
- A slim overview strip across the top links straight to your Audiobooks, Ebooks, in-progress books, and Favorites, each with a live count.
- Each row's "View all" opens a full cross-library page — Recently added or Continue — that lists the latest items across the whole digital library, using the same cover tiles as the Audiobooks page.

## 0.26.0 — Audible metadata provider

- Audible is now a metadata source in a book's Metadata Lookup — search it directly or as part of "All providers", or paste an Audible link. It's the richest source for audiobooks and the most reliable for the narrator, the Audible ASIN, and high-resolution cover art.
- Audible results work everywhere a provider result does: the current-vs-result comparison, applying details, and the Cover tab's online cover search.

## 0.25.0 — Lookup compare, paste-a-link & manual people

- Metadata Lookup can now expand any search result into a side-by-side comparison with the current book, so you can see exactly which fields — title, authors, narrators, year, description, cover and more — a result would change before you apply it.
- Paste a book link from Open Library, Apple Books, FantLab, or LibriVox to pull metadata straight from that specific page instead of searching.
- The Cover tab can search those same sources for cover art and apply just the cover, leaving the rest of the book's metadata untouched.
- Author and narrator profiles get the same treatment: "Find online" now previews a current-vs-found comparison of the biography and photo (paste a Wikipedia or Open Library author link to target a specific page), and a new "New author" / "New narrator" button lets you add a person by hand.

## 0.24.1 — m4b scan fix & chapters tab

- Fixed a scan that could hang on some m4b audiobooks while reading their embedded chapters.
- The book details page gained a Chapters tab that lists a book's embedded chapters.

## 0.24.0 — m4b chapter reading & navigation

- Embedded chapters inside m4b (and MP3) audiobooks are now read during the scan, so a single-file book shows its real chapter list instead of one long track.
- The player and the book page let you jump between those chapters and show where you are within them.

## 0.23.0 — Recycle bin & restore

- Deleting a catalogued audiobook or ebook is now a soft delete: its files move into a hidden per-library .trash folder and the item leaves the catalog, but it can be restored until you remove it for good.
- A new Recycle Bin in the Control Panel lets you restore items, delete them permanently, or empty the bin, and deleted items auto-purge after 30 days (configurable).
- Per-item delete now works for ebooks too, from the book detail page.

## 0.22.0 — Online metadata lookup, LibriVox & author photos

- A new optional "Online lookup" scan source fills in missing narrator, description, cover, year, and genres from LibriVox (with an Open Library fallback) while scanning, and fetches author and narrator photos and bios from Wikipedia and Open Library.
- LibriVox joined the manual metadata search, and person profiles gained a "Find online" button with a photo candidate picker.
- Authors and narrators now show their photos and biographies on their list and detail pages.

## 0.21.0 — Folder upload & companion files

- You can now upload a whole book folder (file picker or drag-and-drop): subfolders flatten into ordered track names, the folder name becomes the book title, and unrelated files are skipped just like a scan.
- Companion files (covers, metadata sidecars, documents) are now a per-library setting you can edit in the create wizard and edit dialog; uploads accept your scan extensions plus the configured companions.
- Fixed uploads being rejected over 1 MB, so real audiobooks and backups upload again — the library's maximum upload size is now the only limit.

## 0.20.0 — Audiobook upload & delete

- Upload audiobooks straight from the Audiobooks page — multi-file, one book per upload — staged and then scanned in automatically.
- Delete books from the catalog individually or in bulk, removing the folder on disk, its cover art, and all database rows.
- Both are permission-gated (contributors can upload, managers can delete) and refused on external read-only libraries.

## 0.19.0 — Control Panel management refresh

- The Control Panel management pages now share the same compact datagrid layout and page-icon headers across Libraries, Users, Groups, Invite links, Sessions, Storage, and Logs.
- User management gained manual account creation, profile editing, and admin password changes, with password updates revoking the user's other active sessions.
- Library Take ownership now asks for confirmation before granting manager access, and Groups now treats membership as plain membership so library roles remain the source of access control.

## 0.18.0 — Upload a backup file

- The Backup screen can now take a backup file from your computer: click "Upload backup", then drop or pick a full .zip (database + cover art) or a database-only .sqlite. It's checked to be a real isputnik backup, added to the list, and restored like any backup made here — handy for moving a library between machines.
- Under the hood this is a new shared upload component — drag-and-drop, a live progress bar, and files streamed straight to disk — that future upload spots (library media, and more) will reuse.
- Removed the "Load testing data" maintenance tool and its generated sample database.

## 0.17.1 — Track view polish & progress rings

- The track list on a book's page was reworked into a cleaner chapter/episode view: a play button on every row, tidied titles (the story name with the author as a byline for radio shows), and a circular progress ring — like the dial used for the context window in chat — that fills as you listen and shows a check when done. For episodic libraries the ring doubles as a played/unplayed toggle; for regular audiobooks it reflects your place, read-only.
- The same ring now appears on each chapter in the player, so the player and the book page share one visual language.
- Episodic fixes: "Mark as finished" and "Reset" now apply to every episode rather than just the last one, marking a track played fills its ring, and an episodic book's overall progress now reads "X / N played" instead of a misleading single-cursor percentage. A new "Play next unplayed" button jumps to the episode you're partway through, or the first one you haven't heard.

## 0.17.0 — Episodic libraries & smarter progress

- New "Episodic" progress mode for radio shows, podcasts, and other collections of standalone episodes: each track is tracked on its own — a played/unplayed toggle on every episode, a "now playing" marker, and a per-episode resume position — so skipping one episode never marks the others done. Turn it on per library in Edit → Scanning → Progress tracking.
- Fixed audiobooks being marked "Finished" just because you skipped or jumped ahead: a book now counts as finished only when you actually reach the end of its last track (or mark it finished yourself), so sampling the ending or skipping a chapter no longer completes the whole book.

## 0.16.0 — Members, library editing & scan status

- Editing a library is now a tabbed panel — Access, Upload, and Scanning — that matches the create wizard, replacing the old single long form.
- Manage members & roles was rebuilt: a public/private banner up top, an avatar for each user and group, and a role dropdown on every row that changes a member's role in place. The Everyone baseline appears as its own row, managed from the library's public-access setting.
- The Libraries page now shows a banner while any library is scanning, and each library's rescan button turns into a spinning, disabled indicator until its scan finishes.
- Create-library wizard polish: Quick setup always applies its recommended defaults (even after a detour through Custom), the last step shows a collapsible review of everything that will be created, finished steps can be clicked to jump back, and scan-source order can now be changed with up/down buttons that work by keyboard and touch — not just mouse dragging.
- Fixed a bug where rescanning a library emptied any series you had created by hand; books added to a series manually now stay put across rescans.
- Adding a library now rejects a folder that overlaps an existing library (the same folder, or one nested inside another) so the same files are not scanned twice.

## 0.15.0 — Create wizard: Upload & Scanning steps

- Creating a library in Custom mode gained dedicated Upload and Scanning steps — file extensions and the per-file upload limit, then the metadata sources and their priority order — and scan sources can be reordered by dragging.

## 0.14.0 — Standardized dialogs, buttons & messages

- Every dialog in the app now uses one shared modal component, so they all look and behave the same: Escape and clicking outside close them, and closing is blocked while a save or delete is running.
- Destructive actions got consistent confirmations — a question naming exactly what will be deleted, a note on what is not affected (your files on disk are never touched), and an explicit red Delete button instead of generic OK/Yes prompts.
- Buttons follow one vocabulary everywhere: Add attaches something existing, Create makes something new, Remove detaches without deleting data, and Delete destroys — always behind a confirmation.
- A new automated check (npm run check:ui) and a written UI convention guide keep future changes — human- or AI-written — on the same standard.
- Adding a library was redesigned around one wizard for every library type: Quick create needs only a type, name, and folder (recommended defaults cover the rest), while Custom setup walks through Basics, Access, and Scanning & upload steps.
- Tag text encoding is now a per-library setting: set it once (at creation or in Edit) and every scan repairs garbled legacy tags automatically — the Rescan dialog still allows a one-time override.
- Audiobook and ebook libraries are now managed on one Libraries page in the Control Panel, with a type column and All / Audiobooks / Ebooks filter — the old separate sections (and their duplicated code) are gone.

## 0.13.0 — Library scanning options & unified creation

- Adding an audiobook library is now a three-step wizard — Details, Scanning & upload, Source folder — and every scanning option you set there can be changed later from the Edit dialog.
- Metadata sources are now a prioritized list you control: "Metadata files in folders" (metadata.json), "File metadata" (embedded tags), and the new "Folder structure" can each be turned on or off and reordered — when two sources provide the same field, the higher one wins. The Rescan dialog is pre-filled with the library's saved sources and lets you override them for a single run.
- New "Folder structure" scan mode: each top-level folder under the library root becomes one book and every audio file beneath it becomes a track — ideal for collections organized by folder rather than by tags.
- Each library now has an editable file-extension list (pre-filled with sensible defaults per library type) that controls what gets scanned, and the same list will govern uploads; a per-upload size limit can also be set per library.

## 0.12.0 — Unified permissions & library modes

- Library access was rebuilt on one model: every user or group is granted a role on a library — Viewer (view), Member (view + download), Contributor (add/edit content), or Manager (full control) — plus an explicit Deny that blocks someone outright. Public access is just the built-in "Everyone" group's role.
- New library Mode: choose Managed (this app owns the files) or External / read-only — point the app at a folder managed by Plex or Audiobookshelf and use it purely as a viewer/streamer, with no risk of writing to it.
- Private libraries are now hidden even from admins until they explicitly Take ownership (a logged action) from the Control Panel, so a household member's private library stays private.
- Under the hood, one permission engine (can-user-do-this) now governs all library access, replacing several overlapping mechanisms — simpler and ready to extend to other content types.

## 0.11.0 — Library roles & permissions

- Libraries now support graduated roles you can grant to individual users or whole groups from Control Panel → Libraries / Ebooks → Members: Viewer (view only), Subscriber (view + download), Contributor (upload & edit items), Curator (manage series and structure), and Library Admin (full control including members and settings).
- Viewing and downloading are now separate permissions. Each public library has a "Public access" setting — View + download (the default) or View only — that sets what every signed-in person gets, and granting a user or group a lower role (for example Viewer) limits just them to in-app listening/reading with no file downloads.
- Sharing a book (guest links and user-to-user shares) now requires the Curator role, and a book's Edit, Download, and Share buttons appear only when your role on that library allows them.

## 0.10.1 — Audiobook library polish

- Audiobook tiles now use a larger cover-first layout with an expanded hover panel for play, favorite, download, collection, share, and admin actions.
- Book details have icon-first action controls, refreshed tag pills, and progress actions grouped directly inside the listening progress card.
- Library and sort dropdowns on the audiobook page stack options vertically again after the tile menu redesign.

## 0.10.0 — PWA navigation & offline reliability

- Phone and installed-PWA navigation now uses a native-style bottom tab bar: Home, Media, Downloads, Collections, and Profile.
- Media remembers whether you last used Audiobooks or Ebooks, while personal library pages keep a compact icon-only navigation strip on phones.
- Offline downloads now keep enough book metadata in IndexedDB to open downloaded details and the player even after API cache entries expire.
- Private runtime caches are cleared on setup reset, logout, lost auth, and account switches; public app artwork is cached separately for offline launches.

## 0.9.1 — Bookmarks & quick navigation

- New Bookmarks page — every spot you've saved while listening, gathered in one place under the user menu.
- A navigation toolbar now sits on the personal pages (Favorites, Bookmarks, Collections, Shared with me, Theme, Profile), so you can jump between them without opening the menu each time.
- Audiobook tiles: the ⋮ menu now includes "Add to collection," and "Edit metadata" opens the full editor (the same one as the book page) instead of the bulk-overwrite dialog.
- Polished the remove control on the Favorites and Bookmarks tiles.

## 0.9.0 — Collections & themes

- New Collections — build your own ordered lists ("playlists") of audiobooks. Add a book from its menu, reorder or remove items, and rename or delete a collection from its page. Collections live under the user menu.
- Continuous playback — "Play all" walks a collection book-by-book, showing the playlist position and an "Up next" card, and automatically rolls into the next book when one finishes.
- Collections are built on a shared, media-agnostic foundation, so future library types (ebooks, photos, video) and Notes can reuse them without rework.
- Theme picker — choose your own light/dark/system look from a dedicated Theme page, and admins can set the default theme for new sign-ins from Control Panel → Config.

## 0.8.12 — Polished install card

- The "Install the mobile app" card on the sign-in and profile pages now shows platform-specific guidance with iPhone and Android options and recognizable icons — a one-tap Install on Android/Chrome, or step-by-step "Add to Home Screen" instructions on iOS.

## 0.8.11 — Clearer install prompt

- The sign-in and profile pages now always show how to install the mobile app when you're in a browser — a one-tap Install button where the browser supports it, or step-by-step "Add to Home Screen" guidance otherwise.

## 0.8.10 — Cleaner install & offline

- Added an Install button on the sign-in and profile pages — one-tap on Android/desktop, with Add-to-Home-Screen steps on iOS.
- Save offline and the Downloads screen now appear only in the installed app, where offline storage is reliable; in a browser tab you'll see a prompt to install instead.
- Removed the pop-up install banner in favor of the explicit buttons.

## 0.8.9 — Docs & release notes

- Expanded the README with Docker deployment, the HTTPS requirement for the installable app, a Caddy reverse-proxy example, and phone install steps for Android and iOS.
- Backfilled this What's New timeline with the 0.8 series — the progressive web app (PWA) and offline work below.

## 0.8.8 — Mobile layout fixes

- The Audiobooks page now fits phone screens — no more sideways scrolling — with a denser, right-sized cover grid.

## 0.8.7 — Reliable offline launch

- Opening the installed app with no connection no longer hangs or gets stuck on a sign-in screen: it opens straight into your library from your last sign-in, and only asks you to sign in again when the server is actually reachable.

## 0.8.6 — Sign-in QR & show password

- The sign-in page shows a QR code of the current address, so you can open the app on another device by scanning it.
- Password fields now have a show/hide toggle.

## 0.8.5 — Lock-screen & car controls

- The player reports now-playing info (cover, chapter, author) to your device and wires up the lock-screen, car, and Bluetooth controls — play, pause, skip chapters, and scrubbing.

## 0.8.3 — Manage downloads

- New Downloads screen (account menu → Downloads): see every book saved for offline, a device storage meter, and remove downloads to free space.

## 0.8.2 — Offline progress sync

- Listening positions saved while offline now sync to the server automatically when you reconnect, and resume works offline.

## 0.8.1 — Offline listening

- Save a book for offline from its detail page (Save offline); the player then plays it from on-device storage with no connection, including seeking.
- On iPhone, a tip prompts you to add the app to the Home Screen first so downloads aren't cleared by Safari.

## 0.8.0 — Install to your phone

- isputnik.home is now an installable app (PWA): add it to your home screen and it launches full-screen and opens even offline. Requires serving the app over HTTPS.

## 0.7.1 — Player polish & smarter bulk edit

- The audiobook player was reworked: a compact bottom-anchored layout, a book-progress pill, an accent play button, an accent progress bar, and bordered action buttons — and it now sizes nicely on phones.
- Bulk edit and the per-book Edit form now share the same Author, Narrator, and Tag pickers — type to choose existing values or add new ones, instead of typing comma-separated text.
- Audiobook book tiles on the main page now sit on a transparent card (cover-forward), matching the home dashboard look.

## 0.7.0 — Redesigned audiobook tiles & bulk editing

- Audiobook tiles were redesigned: a cleaner cover (no redundant headphones badge), a listening-progress bar, a finished tick, listening duration and series position, and a denser grid that stays two-up on phones.
- Each tile now has quick actions — a favorite heart and a hover Play button — plus a ⋮ menu for Play, Mark finished/unfinished, Download, Share, and (for editors) Edit metadata. These never interfere with opening the book.
- New multi-select mode (the Select button): pick books across libraries and overwrite shared metadata — Author, Narrator, Category, Language, Tags, or Description — in one action. Editors can also edit a single book inline from its ⋮ menu.
- The Special Libraries feature was removed to keep things simple; section/override data is cleaned up automatically. Existing libraries and books are unaffected.

## 0.6.1 — Shared navigation & library UI polish

- Primary pages now use one shared left navigation with a profile dropdown and bottom-aligned Settings and About links; the control panel also includes a Home link.
- Audiobook browsing has a reorganized catalog header, and the home dashboard uses compact book-cover cards that match the audiobook catalog scale.
- Book details now expose additional metadata through an expandable More details panel, while Edit Metadata has a larger responsive layout with dedicated Metadata, Series, Cover, and Metadata Lookup tabs.
- Admins can create tags manually from Control Panel > Labels > Tags, alongside rename, delete, merge, and remove-unused actions.
- Control-panel actions and light-theme primary buttons were made more consistent, with disabled controls using the standard unavailable cursor.

## 0.6.0 — Audiobook search & paging

- The audiobook catalog now searches, filters, sorts, and pages on the server, loading a page at a time (infinite scroll plus a Load more button) instead of fetching every book up front — so large libraries stay fast.
- Search matches titles, authors, narrators, and series; filters (authors, narrators, categories, tags, series, language, status, length) and sorting now run against the whole library, not just what's loaded.
- The special-library (section) view uses the same paged catalog.

## 0.5.3 — Internal code cleanup

- Maintenance release: split two oversized source files (the audiobook page and the audiobook server routes) into focused modules. No user-facing changes.

## 0.5.2 — Audiobook browse redesign & testing tools

- Audiobook browsing was rebuilt into one full-width, tabbed layout (Books, Authors, Narrators, Series, Collections) with a shared header, replacing the old per-page sidebar navigation.
- The special-library (section) view now matches the main library: same header and filter/sort/view controls, with a "back to all libraries" link instead of a separate sidebar.
- Filter, Sort, and the grid/list toggle now sit together on one row next to the library picker, which is now a dropdown menu styled like the book actions menu.
- Author, Narrator, and Series pages use the same back button as book detail and drop the redundant per-page search and profile chrome.
- Invite links hardened: only the token hash is stored (the link is shown once when created), and links now use the address you're actually visiting instead of a fixed default.
- New admin tool (Control Panel → Maintenance → Backup): "Load testing data" loads a generated fake-audiobook database for interface testing, taking a full backup of your current library first.

## 0.5.1 — Ebook browse page

- Dedicated ebook browse page and an ebook-aware book detail view.

## 0.5.0 — Ebooks (EPUB/PDF)

- New ebook library type with an in-app EPUB and PDF reader.

## 0.4.17 — Backups

- New Backup screen (Control Panel → Maintenance → Backup): create an on-demand backup, download, restore, or delete — admin only.
- Backups are a zip of the database plus cover art (uploaded and provider-fetched covers can't be regenerated); the database snapshot is taken live with no downtime. Media files and the metadata cache are not included.
- Scheduled daily backups with a configurable time, retention limit, and an include-covers toggle.
- Restore puts cover art back immediately and stages the database to be applied on the next server restart, after auto-saving the current database first.
- Configurable via BACKUP_PATH and BACKUP_RETENTION.

## 0.4.16 — Listening progress & UX polish

- Book cards now show a listened indicator — a checkmark when finished and a progress bar while in progress.
- Book detail lists each file's state under Files: completed, playing, or not started (derived from your current position).
- Tags moved under the cover on the book page and are now clickable — open a tag to see every book carrying it.
- Adding a library is now a step-by-step wizard (Details → Metadata overrides → Source folder) so the form fits the window.
- Special-section overrides (Author, Narrator, Tags, etc.) are now correctly optional — leave any blank to keep scanned values.
- Wider Edit library dialog and clearer spacing in the section dialog.

## 0.4.15 — Special sections & control panel

- New Labels screen (Categories + Tags tabs). Tag management: rename tags (renaming onto an existing tag merges them), delete a tag from all books, and remove unused tags in one click.
- Audiobook catalog stats (libraries, top authors/narrators, longest listens) moved from the Status page to a dedicated Stats tab under Control Panel → Audiobooks; Status now focuses on system and database health.
- Audiobook libraries can now be grouped into a Special Section — a master entry in the audiobook sidebar (with its own icon) that holds one or more libraries. Section books are kept out of the main Books grid and browsed behind the section.
- Each library added to a section has its own Overwrite-on-add rules: force Author, Narrator, Description, Category, and Tags for every book on add and rescan. Blank fields keep the scanned value (e.g. a blank Author keeps each story's real writer).
- Manually edited books still win — overrides apply as scan metadata, so a per-book manual edit survives rescans.
- Admins manage sections from Control Panel → Audiobooks: create/edit/delete sections and attach libraries with their override values. Deleting a section detaches its libraries (no books or files are removed).
- Control Panel navigation reorganized: a new Digital Library group (Storage, Audiobooks, plus Gallery / Other Media placeholders for future types), a Maintenance screen for Jobs (with a Backup placeholder), and database details folded into the Status page. User administration is now a single Accounts screen with Users / Groups / Invite links / Sessions tabs. The Audiobooks screen splits into Audiobooks, Special libraries, and Stats tabs.

## 0.4.13 — Category management polish

- Category management is now centered on the category list, with mappings managed inside each category editor instead of a separate global tab.
- The category editor now has Mappings and Tags tabs. Tags shows scanned genre tags with book counts and lets an admin add a tag as a keyword for the current category.
- Added an on-page explanation of category mapping, including a concrete priority example, so admins can understand why a book lands in a category.
- New installs now include default category images for the public audiobook category cards, while category management remains icon-first unless an admin uploads a custom image.
- Default category mappings for new installs are now English-only. Existing databases keep their current mappings until an admin changes them.

## 0.4.12 — Categories & tags

- Books are now sorted into a fixed set of navigation Categories (Fiction, Classics & Literary, Adventure & Action, Mystery & Thriller, Sci-Fi & Fantasy, Horror & Supernatural, Romance, Humor & Satire, Biographies & Memoirs, History, Self-Help & Business, Science & Culture, Kids & Teens) with a General / Other fallback — replacing the old free-form Genres.
- Every original genre is kept as a searchable Tag, shown as chips on the book page; nothing is discarded. Tags are global and ready to be reused by future library types.
- During a scan, incoming genre text is matched to a category via keyword mappings; unmatched books fall back to General / Other.
- Book editor now has a Category dropdown and a Tags field; a manual choice is preserved across rescans.
- New admin Control Panel section for categories: rename/reorder categories, manage keyword-to-category mappings, and Re-match all books from their existing tags instantly — no file rescan needed.
- Each category has an icon (admin-pickable) plus an optional uploaded image that overrides it, shown on the category browse cards.

## 0.4.11 — Status dashboard & book rescan

- Status page now has separate System and Libraries & Books sections with prettier metric cards.
- Library status now shows total libraries, total books, total audiobook size, total listening hours, and per-library books, size, and hours.
- Added Top 10 Authors, Top 10 Narrators, and Top 10 Books by Hour to the status page.
- Added a single-book rescan API that supports skip-sidecar and tag-encoding repair options while preserving library write-access checks.
- Encoding repair now also fixes mojibake inside metadata.json sidecars, not only audio tags, so rescans can repair titles, descriptions, people, series, genres, and publisher fields.

## 0.4.10 — Audiobook detail polish

- My List now supports removing saved books directly from the My List page.
- Book detail pages now keep actions, description, and the files dropdown aligned in the book info column.
- Book metadata and descriptions are more compact by default, with show-more controls for the full detail set.
- Removed the reset-progress button from book details and the extra top brand icon from the popup player.

## 0.4.9 — Bookmarks, My List & encoding fix

- Bookmarks: save a spot in any audiobook with an optional note, then view, edit, delete, or jump back to it from the player. Bookmarks are now stored on the server (synced across devices) — any older browser-only bookmarks are migrated automatically.
- My List: save whole audiobooks to a personal list with an optional note, browsable from the new 'My List' tab in the audiobook sidebar.
- Rescan options: the Rescan button now opens a dialog to skip metadata.json sidecars and to fix garbled tag text (mojibake). Choose Windows-1251/1250/1252 or KOI8-R to repair tags like 'Ðàíåå' → 'Ранее'; correctly stored and manually edited metadata is left untouched.
- Player redesign: refreshed popup with Speed, My List, Bookmarks, Add Note, and Mark as Finished in one row and a full-width Chapters bar below, plus a volume slider, two-line chapter heading, brand header, and quick Download / Reset progress.

## 0.4.8 — Security hardening

- Cover-art downloads can no longer reach internal or private network addresses (SSRF protection), follow redirects, or exceed their size cap — the limit is now enforced while streaming rather than trusting the response headers.
- Hardened a library access lookup against SQL injection and applied the same path-traversal safety check to book downloads that the streaming endpoint already used.

## 0.4.7 — Popup player & sidecar improvements

- Audiobook player now opens in a dedicated popup window (Audible-style) at /player/:id — stays alive while browsing the main app.
- Player popup features large cover art, chapter title, Audible-style minimal controls (outlined skip circles, large dark play button), and a bottom-sheet chapter list that slides up full-screen.
- Add a Bookmark button saves the current position to localStorage for later reference.
- Mark as Finished available via the ⋯ menu in the player popup.
- Thumbnails are now organized by library ID on disk — deleting a library cleans up its covers with a single folder removal. Author photos live under a shared 'people/' bucket.
- Sidecar metadata: series strings in 'Name #N' format are now parsed into separate series name and position fields (e.g. 'Читер #2' → series: Читер, position: 2).

## 0.4.6 — Scan performance & reliability

- Scan is now 5–10× faster: audio files within each book are parsed in parallel, SHA-256 hashing removed (size + mtime fingerprint is sufficient), and up to 4 books are processed concurrently.
- Async directory walk no longer blocks the HTTP server during large library scans.
- Each book is written to the database as soon as it finishes — partial progress is preserved if the scan is cancelled or the server restarts.
- Jobs page now shows live scan progress (X / Y books) while a scan is running.
- Fixed: cancelling a job now immediately sets the library status to error; the cancelled scan no longer gets rescheduled for retry.
- Fixed: certain M4B files caused music-metadata to hang indefinitely due to a chapter-parsing bug. Chapter parsing removed (unused); 15-second parse timeout added as a safety net.
- Fixed: folder cover images are now found even when the filename is not a standard name like cover.jpg — the scanner falls back to the largest image file in the folder.
- Fixed: cover images in the Edit Metadata cover browser showed as broken links due to a Fastify async streaming issue. Fixed by reading image files into a buffer before sending.
- New library setting: Do not read metadata.json — when enabled at library creation time, sidecar metadata files are ignored during all scans.
- Book detail page now shows the folder path of the book on disk.

## 0.4.5 — Unraid scanner hardening

- Fixed audiobook scans failing on Unraid when sidecar metadata provided series values as objects instead of plain strings.
- Sidecar metadata normalization now safely supports object-style series names and sequence numbers before writing to SQLite.

## 0.4.4 — Linux scan fixes

- Fixed crash on Linux/Unraid: replaced ON CONFLICT(cols) DO NOTHING with INSERT OR IGNORE throughout — certain SQLite builds on Linux miscounted binding parameters in the ON CONFLICT clause.

## 0.4.3 — Scan reliability & job controls

- Fixed scanner crash on Linux (Unraid) caused by audio tag fields returning non-string values — now handled safely throughout.
- Scanner no longer aborts on a single bad book — each book is processed independently, errors are collected and reported.
- Job cancellation: active jobs can now be cancelled from the Jobs page.
- Jobs page now shows scan results (books and files discovered, skipped count) and full error details on click.
- Running jobs that exceed 10 minutes show a pulsing warning badge.
- Job errors now include the full stack trace for easier diagnosis.

## 0.4.2 — Jobs, Database & library management

- Added Jobs page in the control panel showing the last 50 background jobs with status, duration, and error details. Auto-refreshes while jobs are active.
- Added Database page showing the SQLite file path, size, WAL size, and last modified time for backup reference.
- Added Delete library button with a confirmation modal — removes all database records without touching files on disk.
- Rescan button is now disabled and shows 'Scanning…' while a library scan is already in progress.

## 0.4.1 — Logo update

- Updated application logo and brand assets.

## 0.4.0 — Series, Genres & Groups

- Added Series list and detail pages — browse, create, rename, delete series, and manage which books belong to each.
- Added Genres list and detail pages — browse, create, rename, delete genres, and manually assign books to genres.
- Added user groups — admins can create groups, add members with member or manager roles, and assign libraries to groups.
- Library sharing: libraries can now be owned by a group, giving all group members access.
- Library access control extracted into shared module — consistent read/write permission checks across all library endpoints.
- Audiobook list page now supports filtering by library, author, and narrator.

## 0.3.0 — Library navigation & people

- Redesigned navigation: section links moved to the top bar, left sidebar is now contextual per section.
- Added Authors and Narrators pages under Audiobooks with name search and book counts.
- Added person detail page showing all books by that author or narrator.
- Added person profile editing: name, sort name, biography, and photo upload.
- Added library, author, and narrator filter dropdowns to the audiobooks page.
- App logo now links home; Home button removed from navigation.
- Top navigation bar now shown on all pages including the control panel.
- Removed About from the control panel sidebar — accessible from the top menu.
- Docker template now supports one required media path plus two optional additional paths.

## 0.2.3 — Docker & self-hosting

- Added Docker support with multi-stage build and GitHub Container Registry publishing.
- Added Unraid Docker template with /config volume convention for appdata.
- Fixed session cookies not persisting over plain HTTP on local networks.
- Fixed invite links using server URL from the request instead of configuration.

## 0.2.0 — Audiobook player UX

- Added skip ±30 s buttons with automatic cross-chapter wrap-around.
- Added overall book progress bar showing position across all chapters.
- Added toggleable chapter list panel with click-to-jump navigation.
- Progress is now saved on browser/tab close via fetch keepalive.
- Added audiobook library with folder scanning, metadata editing, and cover art.
- Added metadata lookup via iTunes, OpenLibrary, and FantLab providers.
- Added byte-range streaming endpoint with seek support.

## 0.1.0 — Initial release

- Added the application shell with protected routes, profile settings, and light, dark, and system themes.
- Added invite-only account creation with copyable invitation links, link status, and revocation.
- Added the control panel with status, logs, user roles, active session management, and About.
- Grouped control-panel navigation and made About available in the main application.
- Added compact log search, paging, and manual retention cleanup with a 365-day default.
