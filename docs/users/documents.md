# Documents

A place for the household's papers: passports, tax returns, contracts, receipts,
letters. Files are PDFs, scanned or photographed pages (JPEG, PNG, TIFF, HEIC) and plain
text (`.txt`, `.md`). The app reads the text out of them, so a paper can be found by
what it says.

![The Documents page: a search box, Filter, Sort, To file, Select and Upload over a grid of papers, each with its first page, title, date and library](images/134-documents.png)

> **Documents is experimental.** Its encryption has not yet had an outside security
> review. Keep the recovery key somewhere safe, and your own copy of any paper you
> cannot afford to lose. The Documents page says this once in each browser; the
> Encryption card always does.

These are the most sensitive files the app holds, so Documents behaves differently
from the other libraries:

- A document library answers **only on the home network** (or over VPN). From
  anywhere else it is not there, for administrators too.
- Documents cannot be shared by link, and never appear on a linked TV.
- Every time a document is opened or downloaded, it is recorded: who, when, and
  from where. The record does not include what the document is called.
- An administrator cannot add themselves to a private document library. They can
  still make it public or change its owner (so a library whose owner has left is
  not stranded), and when that gives them a way in it is recorded as such under
  Documents activity, whether or not Documents was locked at the time.

## Two kinds of library

When you add a Documents library (Control panel › Libraries & Scanning › Add
library), you choose how its documents are kept.

| | Encrypted | A folder as it is |
| --- | --- | --- |
| Where the files are | In a folder the app fills itself | Where they already are |
| On disk | Encrypted. Nothing in the folder is readable | Ordinary files, readable over the network share |
| Adding documents | Upload, the scanner's folder, or Move | Also by copying files into the folder |
| Good for | New papers, and anything private | A folder you already have and want to keep as it is |

An encrypted library needs document encryption set up first (below), and an empty
folder.

### A library for one member

For a member's own papers, Control panel › Applications › Documents › Overview ›
**Library for a member** makes the library in one step. Choose the member, a
storage container and a folder in it; the app makes a new folder named after the
member there, and a private library they own, open on the home network only and
encrypted when encryption is set up and unlocked.

Only that member can open it. You, the administrator who made it, get no access
and do not see it in your lists. An administrator can still take access from the
library's settings, but only openly: it is recorded under Documents activity.

## Setting up encryption

Control panel › Applications › Documents › Settings › **Set up encryption**.

1. Choose a passphrase of at least 12 characters. A few unrelated words work well.
2. The **recovery key** is shown once: thirteen groups of four characters. Print
   it or write it down, and keep it away from the server and from its backups.

The passphrase and the recovery key are the only things that open your documents.
Neither is stored anywhere. **If both are lost, everything encrypted is lost.**

![Document settings: under Encryption, rows for Documents (Unlocked), Lock now, After a restart, Change passphrase, New recovery key and Replace the documents key](images/136-documents-encryption.png)

From then on, what your libraries hold (titles, file names, tags, the text of every
page and the search index) is kept in one encrypted database, for every document
library, whichever kind it is.

## Locked and unlocked

After the server restarts, Documents is **locked**. No document library can be
opened, searched, scanned or read until an administrator enters the passphrase on
the same settings page. Other parts of the app are not affected.

- **Lock now** closes Documents at once. A file already downloaded, or a page
  already open in someone's browser, cannot be taken back.
- **After a restart** lets you choose. *Ask for the passphrase* (the default)
  keeps nothing on the server that opens documents. *Unlock by itself* keeps a key
  on the server so Documents opens without anyone typing; someone who copies the
  whole server then gets that key with the data. A backup, or a single drive
  taken from the server, is still protected either way.

What encryption protects against: a drive taken out of the server, a copied data
folder, a stolen backup. What it does not: someone with access to the running
server while Documents is unlocked.

## Connecting the text reader

Documents uses the paired **isputnik.faces** engine to read text. It receives
readable copies of files, including files from encrypted libraries.

Use an **HTTPS** engine address (Infrastructure › Services) with a certificate
the home server trusts. Reading refuses redirects, including HTTPS to HTTP.

If your engine uses **HTTP**, reading is paused until an administrator on the home
network turns on **Trust this HTTP connection for reading documents** under
Applications › Documents › Settings › **OCR connection**. This also applies to an
engine on the same Unraid host, such as one with its own `br0` address: the app
cannot determine whether an address belongs to that host.

Only enable this if you trust the engine and its network path. HTTP carries the
readable document without encryption; the pairing secret authenticates requests
but does not hide their contents. Permission applies to the exact address shown.
A different address needs its own permission. Turning the setting off stops new
requests; it cannot recall a document already sent. Once configured, **Read the text again**
on a document retries it, or the next scheduled text-reading job picks it up.

## Adding and finding documents

- **Upload** on the Documents page, into any library you may add to. Under
  **Details for these documents** you can give every file of that upload a
  category, a correspondent and tags before you drop them; what you leave empty
  is filled in from each paper's text once it has been read.
- **Camera** in the upload window photographs a paper page by page: **Take a
  photo** opens the phone's camera (on a computer it picks pictures), each page
  can be turned or taken out, **Black and white** makes printed paper easier to
  read, and **Upload** sends the pages as one PDF. The pages are not
  straightened: photograph them flat, from above, in good light.
- **The scanner's folder**: set one folder on Documents › Settings and point your
  scanner at it. What arrives waits on Documents › **To file** (Settings shows how
  many, as a link there). Each scan opens on a page of its own, laid out like a
  document's: pick the library, and give it whatever you know — title, category,
  date on the paper, valid until, tags, correspondent, note — then **File**. The
  page moves on to the next scan waiting, so a pile is sorted in one go; the note
  at the top says where the last one went, with **Open it**. **Discard** deletes a
  scan from the folder for good, after asking. Files in that
  folder are not encrypted until they are filed. Administrators always sort the
  tray; **Who sorts new scans** on the same page adds other people. They see
  every scan that is waiting, and can file only into libraries they may add to.
- **From Gallery**: photos of paper already in your photos — select them in
  Gallery and choose **Documents** in the toolbar. Pick the library (or **To
  file**, where there is a scanner's folder), and for several photos one PDF with
  a page per photo or a document each; a name and a category are optional. They
  are filed as an upload is — sealed in an encrypted library, read for their
  text — and the photos move to Gallery's Recycle Bin. Photos the app may not
  delete stay in Gallery and Documents gets a copy. A photo that looks like a
  sensitive paper offers the same from its panel, suggesting an encrypted library.
- **Phone photos** in HEIC (the iPhone camera's usual format) are shown as a
  picture and read like any other page, in the To file tray and in every
  library, encrypted ones included. The picture is made in memory each time;
  no unencrypted copy is written anywhere.
- **Plain text** files are shown as text and searchable at once: they need no reading,
  so they are found even without the **isputnik.faces** engine. A file is taken only if it
  is what its name says — a `.txt` that is really a picture or a program is turned away.
  The kinds are fixed, so a documents library's edit window lists them rather than
  offering extensions to add.
- **Search** looks at titles, at who a document is from, at notes, and at what
  documents say. A word in the text finds its other forms, in English and Russian.
- **Filter** by category, tag, correspondent, library, year and file kind.
- **Document details**: an open document shows its details on the left, beside
  the page. Whoever may edit the library changes them in place — title, category,
  the date on the paper, tags, **correspondent** (who it is from or to: a bank,
  a clinic; names already used are offered as you type) and a **note** — and
  presses **Save**, which only lights up once something has changed. Someone who
  may only read sees the same details as text. Administrators manage the list of
  categories under Applications › Documents › Document categories.
- **Category icons**: each category has an icon, shown beside its name on the
  document cards, in a document's details and in the list of categories. The
  starter categories come with one; open a category to pick another from the
  grid, then **Save**.
- **Category keywords**: open a category there and give it keywords ("tax return",
  "HMRC", a bank's name). A document with no category gets it when its title,
  file name, correspondent or text holds one of them — when its text has been
  read, and when it is filed from the tray without a category. Whole words only:
  "tax" does not match "taxi". If several categories match, the higher priority
  wins (then the longer keyword). A category someone chose is never changed.
  **Apply keywords** at the top of the page does the same for every document
  that has no category yet. The keywords are kept with the documents, encrypted,
  so they can be seen and changed only while documents are unlocked.
- **Filled in from the text**: when a document's text has been read, or when it is
  filed from the tray, the app fills in what was left empty. **Date on the
  paper** comes from a date in the file name (`Scan 20240315.pdf`), or else the
  latest date written on the paper that is not the end of a period — a letter is
  written after what it mentions, and "to 31 December" or "valid until" say when
  something ends. **Correspondent** is one already used in the same library whose
  name, or one of its **match words**, stands in the text; names never come over
  from another library.
  **Category** comes from the category keywords below. A detail filled in this way
  says **From the text — check it** until someone saves it, and a detail someone
  set is never changed.
- **On the paper** under a date, correspondent or category offers what else the
  text says for it, one click each: the other dates written on it, other
  correspondents of the library named in it, the category its keywords point to.
  For a correspondent nobody has used yet it offers the name at the head of the
  first page when that reads like an organisation ("Northwind Insurance Ltd",
  "ООО «Ромашка»") — offered only, never filled in by itself.
  Nothing is filled in until you press **Save**.
- Under **Tags**, **On the paper** offers the tags already used in the same library
  whose name stands in the text. Tags are only ever offered, never put on by the
  app: a tag is your own label, and a word in passing is no reason for one.
- **Tags for several documents**: **Select** on the Documents page, pick the
  documents, then **Tags**. The window opens on the tags they already wear, each
  saying on how many when it is not all of them; × takes a tag off every chosen
  document and a tag picked in the box goes on every one. Nothing changes before
  **Apply**, and nothing else about their tags changes. Documents in a library you
  may not edit are left as they are, and the page says how many.
- **Fill in from the text** (Control panel › Applications › Documents ›
  Overview, administrators) does the same for every document at once — for
  papers read before this existed, or after you added correspondents or keywords —
  and says how many dates, correspondents and categories it filled in.
- Under the details, **Security & access** says whether the file is encrypted and
  who may open it, **File information** gives its file name, size, pages and how
  it came in, and **Extracted text** says whether its text has been read, with
  **Show text** to see it in place of the page.
- **Correspondents** (Control panel › Applications › Documents › Correspondents,
  administrators) lists every correspondent on documents in the libraries you may
  edit, with how many documents each is on. Rename one to fix its spelling; rename
  it to a name already in use to merge the two; or remove it from its documents.
  **Match words** are other spellings that count as the name ("BRCL", "Barclays
  plc" for Barclays Bank), separated by commas; a word belongs to one
  correspondent only, and the page says which you typed already belong to another.
  While documents are locked the page says so: the names are kept encrypted.
- **OCR**, the badge beside a document's title, says how reading its text went
  (read, waiting, failed). Click it to see the text in place of the page; click it
  again for the page.
- **Read the text again** (people who may edit) sends one document's text to be
  read again in the background — after a poor scan was replaced, say. It is above
  the text when the text is shown, and on the **File** tab beside **Show text**.
- **History** (administrators) lists who opened, downloaded, edited, moved or
  re-read the document, newest first, says when an open came from outside the
  home network, and ends with how the document came in.
- **Tags** are the same tags the rest of the app uses, kept with the documents'
  other details in their own database. Renaming, merging or deleting a tag on
  Control panel › Tags changes it on documents too; if Documents is locked at
  the time, the change is made at the next unlock. **Remove unused** keeps a tag
  a document wears, and while Documents is locked it asks you to unlock first.
  The Tags page does not count documents, so it never shows which tag names are
  on papers in libraries you cannot open.

![A document open: on the left the actions (Save, Download, Move, Read again, History, Delete) over its details — title, category, date on the paper, tags, correspondent and note — and Security & access; on the right the page itself](images/135-document-view.png)

## Expiry dates and the archive

- **Valid until**: give a passport, an insurance policy or a warranty the date it
  stops being valid, under the date on the paper. Nothing happens to a document
  when that date passes; it is only marked.
- **Reminders**: when papers you can open expire within 60 days, or already have,
  the Documents page says how many, with **Show them**, and the Documents card on
  Home shows the count. Cards say **Expires …**, **Expired** or **Archived**.
  Nothing is stored for this: it is worked out when you look.
- **Email reminders** are off until an administrator turns on Control panel ›
  Notifications › **Email reminders about documents** (it needs an
  outgoing mail server). Then, once a night, each person who can open such papers
  gets an email that only counts them and links to Documents: it never names a
  document. Each document is mentioned once per valid-until date.
- **Archive** (in the row of actions) takes a document out of the everyday list,
  search and counts. It stays in its library, with the same access and the same
  encryption, and its own page still opens; **Restore** brings it back. Filter ›
  Status › Archived shows what is archived.
- **Archive it by itself when it expires**: a box under Valid until. The
  **Document lifecycle** job (Control panel › Infrastructure › Scheduled jobs,
  nightly) archives such documents once the date has passed. While documents are
  locked it waits, and runs at the next unlock.
- **Status** in the Filter: Active, Expiring soon, Expired, Archived. With none
  chosen, the list shows everything that is not archived.
- An archive is never a deletion: no document is ever deleted because it expired
  or was archived.

## Moving a document into an encrypted library

Open a document and choose **Move**, or press **Select** on the
Documents page, tick several, and move them together.

Moving into an encrypted library encrypts the file, checks the copy against the
original, and then **deletes the original** from its folder. Its title, date,
category, tags, correspondent, note and text go with it. Deleting a file does not scrub the disk
underneath; for that the disk itself must be encrypted or erased.

To move **every** document of a library — say, a folder you already had into a
new encrypted library — open the library in Control panel › Libraries & Scanning
and choose **Move all documents** under Advanced. It runs as a task in the
background (Infrastructure › Tasks shows how far it has got), one document at a
time with the same checks. Documents in the recycle bin stay with their library,
and you need the right to take documents out of one library and add them to the
other.

## Papers that look sensitive

Once a document's text has been read, the app looks at what it says for signs
of a sensitive paper: an identity document (a passport's machine-readable lines),
a bank card number, bank details (an IBAN, a Russian account with its БИК), a tax
or social number (ИНН, СНИЛС, a US social security number), a medical paper, or
passwords and codes. Numbers count only when their check digits agree, so a
receipt full of figures is not taken for a card; words alone make a guess.

What counts as which:

| Looks like | Found by a number that checks out | Or by two of its words |
|---|---|---|
| An identity document | A passport's or ID card's machine-readable lines | passport, date of birth, driver's license, certificate of birth, паспорт, дата рождения… |
| A bank card | A card number from a real card network, grouped as cards print it, or written in one piece right after words such as "card number" | card number, cardholder, CVV, valid thru, номер карты… |
| Bank details | An IBAN; a Russian account with its БИК | account number, routing number, bank statement, расчетный счет, БИК… |
| A tax or social number | A US SSN or ITIN (123-45-6789 anywhere; 123 45 6789 or 123456789 right after "Social security number"); ИНН; СНИЛС | social security, tax id, wage and tax statement, form 1040, ИНН, СНИЛС, 2-НДФЛ… |
| A medical paper | — | diagnosis, prescription, patient, vaccination, диагноз… |
| Passwords and codes | — | password, recovery codes, seed phrase, пароль… |

**Which paper it is.** When a paper's title says what it is, the check names it
("Looks like a W-2") instead of only the kind, and that comes first:

| Paper | Its title | And one of |
|---|---|---|
| Passport | passport, паспорт (or its machine-readable lines) | nationality, date of birth, surname, кем выдан… |
| ID card | identification card, удостоверение личности (or its machine-readable lines) | date of birth, expires… |
| Driver's license | driver license, driver's license, водительское удостоверение | DOB, class, expires, категории… |
| Birth certificate | certificate of birth, birth certificate, свидетельство о рождении | mother, father, place of birth, мать… |
| Social Security card | "This number has been established for" | social security |
| W-2 | Wage and Tax Statement (or Wage & Tax Statement), Form W-2 | wages, employer, Medicare… |
| 1099 form | Form 1099, 1099-MISC, 1099-NEC… | payer, recipient, dividends… |
| Tax return | Form 1040, individual income tax return, налоговая декларация, 3-НДФЛ | taxable income, filing status, налог… |
| Income statement | справка о доходах, 2-НДФЛ | налоговый агент, доход… |
| СНИЛС | СНИЛС, страховое свидетельство | обязательного пенсионного страхования… |
| ИНН certificate | свидетельство о постановке на учет | ИНН… |

The title alone is not enough, so a letter that only says "bring your birth
certificate" is not one. **Your own phrases:** on Control panel › Applications ›
Documents › Overview, **Phrases that name a paper** (shown while the check is on)
takes the words your own papers carry, each with the paper it means, for example
"Payroll summary" → W-2. A phrase you add is enough by itself, the way a
category keyword is, and every document is looked at again when the list changes.

The check reads the same text the **OCR** badge shows: a PDF's own text, or what
was read from a scan.

A paper that looks sensitive and sits in a **Standard** library is pointed out:

- its card on the Documents page says what it looks like ("Looks like a bank card");
- the Documents page says how many such papers there are, with **Show them**;
- **Looks sensitive** in the Filter picks them by kind;
- the document itself offers **Move to an encrypted library** (see above) and
  **Not sensitive**.

It only suggests: nothing is moved, hidden or locked unless someone does it.
Anyone who may edit a document can say **Not sensitive**; it then stays quiet,
unless a later version of the check finds a kind on it that it did not find before.
Papers already in an encrypted library are not pointed out.

Only the kind is noted, never the number or words that were found, and nothing
leaves the server. Administrators turn the check on or off on Control panel ›
Applications › Documents › Overview (**Notice sensitive papers**; on by default).
New documents are checked as they are read; **Check documents for sensitive
papers** on Infrastructure › Scheduled jobs looks at the rest once a week.

## Keeping documents on your phone

Away from home a document library does not answer at all. For a trip, keep the
papers you need on your phone (or laptop) while you are at home, and they open
there with no network.

- In a document's **⋯** menu choose **Keep offline**, and say until when: *until
  a date* (it offers the paper's own *Valid until* if that is within a year, else
  two weeks) or *until I remove it*. You need to be allowed to download it.
- The copy keeps the file and a picture of each page (up to 30), drawn by the
  isputnik.faces container. Without it, the copy keeps only the file, and
  **Open in…** hands it to another app on the phone.
- **A whole category or tag, for a trip.** Filter Documents to one category or
  one tag and choose **Keep offline** in the toolbar: everything in it is saved,
  and from then on what is added to it at home is saved the next time the phone
  is home, and what leaves it goes (up to 100 documents). A document you kept on
  its own keeps its own date. To keep a few documents, **Select** them and
  choose **Keep offline**.
- **Documents › On this device** (the phone icon in the toolbar) and
  **Downloads** list what is kept, with **Remove** and **Remove all**. Opened with
  no network or away from home, Documents shows the way to them.
- **From an encrypted library** the copy is sealed on the phone with a **PIN**
  you choose the first time: 4 to 12 digits, asked for when you open sealed
  copies and remembered for 15 minutes. Five wrong PINs in a row delete the
  sealed copies. Forgotten PINs cannot be recovered: remove the copies and keep
  them again at home. Sealing needs the app's HTTPS address. A kept category's
  documents from an encrypted library wait for the PIN: **Unlock** on On this
  device saves them.
- A copy goes by itself the day after its date, when you **sign out**, and,
  next time the phone is home, when the document was deleted or you may no
  longer download it. A document changed at home since says *Changed since
  saved*: keep it offline again to update it.
- Every copy is recorded in **Activity** (who, when, until when). Administrators
  can turn the feature off on Control panel › Applications › Documents ›
  Overview (**Keep documents on devices**); copies already made stay until their
  date.

A copy from a Standard library is protected only by the phone's own lock. On an
iPhone, add the app to the home screen: Safari clears a site's storage after
about a week without a visit, the home-screen app keeps it.

## Papers kept twice

The same paper often ends up twice: a statement downloaded twice, a letter
scanned twice, a scan copied into two libraries. Documents notices, and says
**N papers may be kept more than once** at the top of the page; **Show them**
opens **Possible duplicates**. The filter has **Possible duplicates** too, and a
paper's own page says where else it is kept.

Copies are found three ways, the surest first:

| Shown as | What it means |
|---|---|
| **The same file** | Byte for byte the same file, wherever it is kept, an encrypted library included. |
| **The same text** | Two scans of one paper: nearly all the words, and the numbers and dates, match. |
| **May be the same paper** | Much alike: a rougher scan, or a photo of a paper also kept as a PDF; or two photos of a card or a check whose numbers (the ID number, the amount, the dates) all agree, even when the words were read differently. Look before you keep one. |

Papers of one kind that differ only in their figures, such as a bank's monthly
statements, are not taken for copies: their numbers differ. Nor are two papers
someone gave different dates on the paper, or papers with too little text (a
receipt, a blank page), which are matched only as the same file.

On **Possible duplicates** each group's papers are side by side, with what differs
marked.

- **Keep this one** sends the other copies to the **recycle bin**, where they can
  be restored. First, whatever they have and the kept one has not moves to it: tags,
  the category, who it is from, the dates, the note, the expiry reminder and its
  people, a name a person gave it, and a **Not sensitive** mark. The confirmation
  lists what moves; when both have a different date, it asks which to keep. A copy
  that is protected from deletion cannot go: keep that one instead.
- **Not duplicates** says they are different papers. They are not suggested again
  unless one of the files changes. The answer counts for everyone.
- **Keep one of each** (when some papers are the same file) keeps one copy of each
  in one go: the one in an encrypted library, else the one someone named, else the
  oldest. Papers found only by their text are left for you to look at.

You see a group only when you can open every paper in it, and keeping one needs
the right to edit it and to delete the others. A paper waiting in **To file** that
is already filed says **Already filed**, with where, so it can be discarded instead.
Administrators also get a daily alert counting papers kept twice (Control panel ›
System Settings › Alerts can mute it).

## Deleting a document

**Delete** on an open document, or Select and Delete for several, moves it to the
**recycle bin**. It needs the right to delete in that library.

- **Documents › Recycle bin** (in the toolbar whenever something is there) lists
  what was deleted, by whom or by a retention rule, and when each goes for good.
  **Restore** puts a document back where it was, under a new name if something
  else has taken its place. **Delete now** deletes it for good, after asking.
- A deleted document waits **30 days** by default; an administrator chooses 7, 30
  or 90 under Applications › Documents › Settings › **Recycle bin and retention**.
  A change applies to documents deleted from then on.
- In an ordinary library the file waits in a hidden `.isputnik-bin` folder inside
  the library, still as an ordinary file. In an encrypted library it stays where it
  is, sealed.
- Deleted for good means the file, its picture, its tags and the text read from it.
  Backups made before keep their own copy until they are deleted themselves, but a
  restored backup does not bring a document back into the app once it has been
  deleted for good. Deleting does not scrub the disk underneath.
- **Retention rules** say when a document goes to the recycle bin by itself. Under
  **Retention & lifecycle** in its panel, whoever may delete in the library picks
  **Keep forever** (the default for every document), **Follow its category**, or
  **Delete automatically**: counted from the valid-until date, archiving, the date
  on the paper, when it was added, or a date you choose, after 30 or 90 days, 6
  months, or 1, 3, 5, 7 or 10 years. The panel says in words when that is, or why
  it cannot be worked out ("it has no date on the paper").
- **A category's rule** (Control panel › Applications › Documents › Document
  categories, administrators) applies only to documents set to Follow its
  category; Keep forever on a document always wins. Before saving, the window says
  how many documents the rule would schedule and how many are already due.
- **Nothing is deleted by a rule until an administrator turns on Delete by
  retention rules** (Documents › Settings › Recycle bin and retention, off by
  default). Then, each night, documents whose time has come go to the recycle bin,
  where they wait like any deleted document; one restored from there is kept
  forever until someone decides again. Filter › Status › **Scheduled for deletion**
  lists what a rule sends to the bin within 30 days. With email reminders on,
  whoever may delete in the library is emailed two weeks ahead how many of its
  documents a rule will send to the bin and on what date the first goes; the
  email never names them.
- **Protect from deletion** (under **Retention & lifecycle** in the document's
  panel, for whoever may delete in the library) means it cannot be deleted at all,
  by hand or by a retention rule, and its library cannot be deleted while it is
  there. It can still be moved.

## Backups

A backup (zip) carries the documents database. With encryption set up it goes in
as it is, encrypted; the key that lets a server unlock by itself is never put in a
backup. Restoring a backup restores the documents database with it.

The pictures of first pages are never put in a backup. After a restore, documents
in an ordinary library are read again, which draws them.

A restore keeps the documents database it replaced beside the new one, as
`documents.sqlite.previous`. Once encryption is set up, an unencrypted one left
there is deleted (at set-up, at each unlock and at each start), so no readable
copy of your documents' text lingers on the server.

The copies the app takes of its main database before an upgrade or a restore
hold no title, name or word of any document: those live only in the documents
database.

The app does not back up any library's files. Back up an encrypted library's folder
with whatever backs up your server: what it copies is encrypted, and the folder
holds a small file (`isputnik-keys.json`) with the keys it needs, themselves locked
by your passphrase and recovery key.

## Getting your documents back without the app

An encrypted library can be opened without iSputnik, from a copy of its folder and
your passphrase or recovery key. The tool is one file,
[`scripts/recover-documents.mjs`](https://github.com/isputnikdotnet/isputnik.home/blob/main/scripts/recover-documents.mjs),
and needs only [Node.js](https://nodejs.org) 24.7 or newer: no install, no network.

```
node recover-documents.mjs <library folder> <empty output folder>
```

It asks for the passphrase or the recovery key and writes every document out as an
ordinary file under the name it was added with. Titles, dates, categories and tags
are in the app's database, not in the folder, so they are not recovered this way.

**Try it once now**, on another computer, with a copy of the folder and the
recovery key you printed. A recovery you have rehearsed is one you can rely on.

The documents database (titles, dates, categories, tags, the text) can be opened
without iSputnik too. Add `--database-key` and the tool prints its key; any
SQLCipher 4 tool, such as the `sqlcipher` command on Linux, then opens a copy of
`documents.sqlite` with `PRAGMA key = "x'…'";`. This is checked on every
release.

## If a key may have leaked

The settings page shows how long checking the passphrase takes on your server
("Checking it takes 0.4 s"). That delay is deliberate: it is what every guess
costs someone trying passphrases against a stolen copy.

- **Change passphrase** if someone may know it.
- **New recovery key** if the printed one may have been seen. The old one stops
  working with the current key files. Old copies still open with the key that
  worked when they were made.
- **Replace the documents key** if an old backup *and* the passphrase of its time
  may both be in the wrong hands. Changing the passphrase alone does not help
  there: the old backup still opens with the old passphrase. Replacing the key
  protects the current documents database with a new key and shows a new recovery
  key. Library keys do not change: someone who recovered a library key from an old
  copy can still decrypt files they obtain from that library, including files
  added later. To replace those keys and encrypt the files again, move the
  documents into a new encrypted library. Copies already taken remain readable
  with their old keys.

## What is not there yet

- Opening a document library from outside the home network.
