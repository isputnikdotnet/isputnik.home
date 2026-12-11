# Setting up phone backups

Members back their phones up into a personal library of their own with the PhotoSync app (see
[Backing up your phone](phone-backup.md)). Nothing works until you allow it, on purpose: three
settings, once per install. After that each member turns on their own library and adds their
own phones, and you see how each phone is doing, never what it sent.

![Three settings you make once (personal libraries, the phone-backup networks, the address phones use) let each member turn on My library, add a phone and set up PhotoSync. You then see every phone and each library's size, never what is in it.](images/diagrams/phone-sync-setup.svg)

<div class="guide-cards">
<div class="guide-card">

### What you see of a member's backups

| | You see it |
| --- | --- |
| Their phones, last contact, the network | Yes |
| A problem with the phone or the server | Yes |
| How full their library is | Yes |
| The photos, how many, their names | No |

</div>
<div class="guide-card">

### Rules that always hold

- **Phones only back up from listed networks.** Never over the open internet.
- **Only the member opens their library.** Not other members, not administrators.
- **Deleting on a phone never deletes at home.** Backup only adds.
- **It is one copy, not a backup.** The server's own backups cover it like any library.

</div>
</div>

## The quick way: Set up phone backup

While phone backup is off, Device Sync opens with **Phone backup is off** and a **Set up
phone backup** button. It opens a window that walks through everything below in five
steps — how it works, where photos go, which networks, the address, done — and explains
each as it asks. It already knows three of the answers:

- **Where photos go** picks the storage location that already holds your libraries
  (tagged *Found*), and offers a size limit for each member's library.
- **Which networks** ticks the network your browser is on now (*You are here*), worked
  out by the server, and offers your trusted networks as extra ticks. Opened on the
  server itself or from away, it asks you to type the range instead.
- **The address** offers the address you opened iSputnik at, such as
  `http://192.168.2.10:4000` (*Recommended*), or **Another address** to type, say the
  server's IP instead of a domain name. Whichever you pick is saved as the **Server address**
  every phone is told. Opened on the server itself or by a public name, you type it.

Nothing is saved until the last step, **Turn on phone backup**, which saves the answers and
opens your own page under **Users**: turn on your **Personal library** there, then add your
phone from **Profile › My library**, so you can try it on your own phone first. Every answer
stays on Device Sync afterwards, as described below.

## Allowing personal libraries

Device Sync is one page. On a computer's screen it opens with **How phone backup works**:
the four checks a photo passes on its way from a phone to a personal library (allowed
network, signed in, room left, not already stored), each amber when it is stopping a phone
now. Below that: a row of numbers (phones, personal libraries, last backup,
allowed networks), the settings in the main column, and on the right links to **Statistics**,
the **Log** (Logs filtered to phone backup) and this guide.
**Statistics** is a page of its own: phones and members backing up, refusals in the last 30 days,
each personal library against the size limit, and each device with its member, network and last
contact — ten to a page. It never shows what a phone sent.

Turning on a member's library, or making an existing one theirs, is done in one place only:
their page under **Users** (step 3 below).
A removed member's library shows on Device Sync with **Delete**; to give it to someone, use
**Use an existing library** on that person's page.

1. Open **Applications › Gallery › Device Sync** in the control panel. The first section,
   **Personal libraries**, starts with the switch **Members may have a personal library**.
2. Turn it on. The first time, the window for where they are made opens first: choose a
   library location and a folder name, then **Save and switch on** (cancel, and it stays
   off). Three rows appear, each saying what it is set to, with **Change**:
   **Personal libraries location** (a library location and a folder name — the dialog shows the
   path before you save), **Who has one** (a pointer to **Users**), and **Size limit for each**.
   Members see how full theirs is; phones are refused once a library is full. Under them,
   **Owners may use face recognition** (off by default) lets each member turn it on for their
   own library; you can't turn it on for them, and you never see what it finds — the Recognition
   page lists personal libraries only with how far each scan got. Switching the row off while
   some are on asks first, then removes the faces found in them (hand tags stay).
3. Turn on each member's library on their page: **Security & Members › Users**, open the
   person, and on **Overview** open **Personal library & phones** and turn on **Personal
   library**. Turning it off pauses it — the
   library and its photos stay, but they can't open it and their phones are refused until it is
   on again. **Use an existing library**, on the same card, makes a gallery library theirs (say,
   photos imported from their phone) or hands them a removed member's library. While their own
   library is still empty it offers **Use an existing library instead**, which replaces it and
   moves their phones across. The setup wizard
   ends on your own page, so you turn yours on the same way.

![Applications › Gallery › Device Sync › Personal libraries: on, the folder, a size limit](images/123-personal-libraries.png)

**Statistics** lists the libraries: whose each is, its size against the limit, how many phones
back up into it, and when it last got a backup. Yours opens its Manage page; someone else's is private, even to you, and leads to its owner's page. More in
[Storage](storage.md#personal-libraries).

## Listing the networks

Phones are refused unless they come from a **phone-backup network**.

1. Open **Applications › Gallery › Device Sync**.
2. Under **Allowed networks**, press **Add network** and add your home network, for example
   `192.168.2.0/24`. **Copy trusted networks**, in the same window, is a starting point.
3. That is all phone backup needs: the **Phone backup** card says **On** once a network is
   listed. Then set the **Server address**, the one address every phone is told: the row shows
   it, or **Not set**. **Set** (or **Change**) offers the address you have iSputnik open at,
   recommended, when it is a home-network one (an IP such as `http://192.168.2.10:4000`, or a
   name like `tower.local`), or **Another address** to type. Until one is set, a member adding
   a phone at home is shown the address they opened iSputnik at, again only when it is a
   home-network one.

**If you open iSputnik by a domain name** (such as `https://hub.example.com` through a reverse
proxy), that name is never offered or handed to phones by itself: set the server's own address
instead, which the **Docker** tab on Unraid shows. Behind a proxy the server can't see that a
phone is at home, and refuses it. You can still type the name under **Another address**:

- If the server doesn't trust the proxy (`TRUST_PROXY` is not set), the window warns that
  phones will be refused, and Device Sync keeps saying so until the address is changed.
- If it does, the window only reminds you that the name must not be reachable from the
  internet. It also has to reach the proxy from inside the house (local DNS, or a router that
  loops it back).

The list is separate from Trusted networks, so adding a VPN range for phones does not relax
sign-in for it.

> [!CAUTION]
> **Never publish `/dav` through a public proxy or tunnel.** Phone backup is for the home
> network and VPNs into it.

## Backups away from home

For backups away from home, add the **VPN's own range**: the addresses phones get on the VPN,
not your home network's, with its size. `192.168.12.0/24`, not `192.168.12.0`, which is one
address.

- On a **UniFi** gateway it is under *UniFi Network › Settings › VPN › VPN Server*.
- For **WireGuard** it is often `10.6.0.0/24`; for **Tailscale** `100.64.0.0/10`.

The VPN must route to the server without hiding the phone's address (UniFi's VPN server does).
A phone that tries from an unlisted network shows on **Device Sync** as *Needs attention*; its
page offers **Allow 192.168.12.0/24 for phone backup** (the /24 it came from).

## Watching the phones

**Applications › Gallery › Device Sync** lists every member's phones, with one word each for how it
stands: last contact, not seen for some days, a library nearly full, or *Needs attention*. A
phone opens its own page: its member, last contact, the address and network it last came from,
what is wrong now, the libraries it is linked to, **This phone's history** in the logs, and
**Remove this phone**.

![Applications › Gallery › Device Sync: how phone backup works, the numbers, personal libraries, the allowed networks and the address phones use](images/122-phone-sync.png)

- **A member's page › Account** has a *Personal library and phones* card: the library's size
  (with a warning near the limit), each phone with when it was added and last made contact, and
  a problem when it is about the phone or the server. You can **Revoke** a phone there.
- **Infrastructure › Logs**, filtered to the *photo_sync* event, is the history: phones added and
  revoked, a phone's first contact and each move to another network (home Wi-Fi to the VPN),
  refusals (an unlisted network, a revoked or unknown password), a full disk or library, and
  "backing up again" afterwards. At most once an hour per phone and problem, never a file name.

### Checking an individual user's backup health

Open **Applications › Gallery › Device Sync › Backup health** for a searchable,
paged list of users. **Needs attention** narrows it to connection, library or storage
warnings. Users without a personal library or phone are listed too, with their setup
state. Disabled accounts are labelled separately.

Select a user to see their current phones, last contact, last successful transfer,
library storage usage and operational problems. Each phone links to its existing
management page. A user's **Personal library and phones** card also links directly
to their Backup health page.

Last contact may just be a folder check. Last successful transfer means a file was
stored or verified as already present; intentionally deleted files do not count.
Success timestamps start with the activity feature and cover current phone
connections only. Revoked connections are excluded. **No operational alerts** does
not mean every photo on the phone has been backed up: check PhotoSync for that.

Administrators see connection and storage health, not transfer counts, individual
transfer history, filenames or file-type errors. The detailed graphs remain in the
owner's **Profile › My library › Backup activity**.

## Photos already on the server

If a member's phone was backed up some other way into a shared photo library (Immich, say),
link the phone to that library **before** they switch PhotoSync on, so nothing is stored twice.
See [Linking a phone to a library](phone-backup-linking.md).
