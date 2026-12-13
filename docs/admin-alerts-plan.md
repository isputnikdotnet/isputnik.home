# Admin alerts: one place for what needs an administrator

*2026-12-13. Status: proposed, nothing built. Questions for the owner at the end.*

The owner asked for alerts in the app that tell an administrator about sensitive
documents and photos, attacks on the app, and critical problems with it.

## Why

The app already notices most of these things, but each in its own corner, and
mostly only when someone is looking:

| What is noticed | Where it is said today | Who hears |
|---|---|---|
| Account locked, IP blocked or escalated, a new admin, repeated failed MFA, a device linked, password/email/MFA changed (`core/security-alerts.ts`) | Email, fire-and-forget, throttled | Admins, **only if mail is set up**; nothing kept in the app |
| Library folder missing or slow, scan failed, no backup / backup old / backup failed, a container not answering or refusing its secret (`modules/diagnostics/overview.ts`) | Diagnostics page | Whoever opens it, worked out when it opens |
| Failed jobs and tasks | Tasks, Logs | Whoever looks |
| Storage use | Dashboard › storage history | Whoever looks |
| Papers and photos that look sensitive (`documents` P1, `gallery` P2) | The Documents and Gallery pages | Whoever browses them |

Nothing tells an administrator "something new needs you", and with no mail
relay, an attack leaves no trace an admin would come across.

## What it is

One **Needs attention** list for administrators, inside the app.

- **Where:** a badge with the count of open alerts on the Control panel icon in
  the top bar (and the phone's tab bar for admins), and an **Alerts** card on the
  Control panel Dashboard opening the list. The list is a Dashboard tab beside
  Sign-ins and Sign-in locations (`DASHBOARD_AREA`), so the control panel keeps
  its five groups.
- **An alert** says what happened, when it began, when last, how many times, and
  links to the page where it is dealt with (a Blocked IPs row, Diagnostics,
  a Tasks filter, Documents filtered to *Looks sensitive*).
- **Three levels:**
  - **Critical**: act now. Shown in red and, when mail is set up, emailed at once.
  - **Warning**: something is broken or soon will be.
  - **Info**: worth knowing, not urgent. In the daily summary only.
- **Repeats roll up.** One alert per thing, with a count: "40 failed sign-ins
  from 3 addresses in the last hour", not forty alerts. Each kind has a
  roll-up key (the IP, the library, the container).
- **Clears itself** when the problem goes: a container answering again, a backup
  made, space freed. A cleared alert stays in the list, greyed, for 30 days.
- **Dismiss** for the rest; a dismissed alert comes back only when its thing
  happens again.
- **Every admin sees the same list**, and anyone's dismiss is everyone's. Who
  dismissed what goes to Activity.

## Which alerts (proposed list)

| Kind | Level | Rolled up by | Clears when |
|---|---|---|---|
| **Attack:** failed sign-ins past the lockout threshold, IPs auto-blocked or escalated | Critical | One per hour window | An hour passes quietly |
| Account locked | Warning | Account | Unlocked |
| A new admin made; MFA turned off for an admin | Critical | Account | Dismissed |
| Device linked from outside the home network | Warning | Account | Dismissed |
| **Backup failed**, or none for longer than the backup policy | Critical | Backup kind | A backup succeeds |
| **Disk nearly full**: a storage root or app data under 5% or 10 GB free | Critical | Storage root | Space back above 10% |
| Library folder missing (unmounted share) | Critical | Library | Folder back |
| Library scan failed; folder slow | Warning | Library | Next scan succeeds |
| A container (video, games, faces) not answering, or its secret refused | Warning | Container | Answers again |
| A scheduled job failed three runs in a row | Warning | Job | It succeeds |
| **Sensitive papers or photos:** new ones found since yesterday, in libraries the admin can open | Info | Day | Dismissed, or all reviewed |
| A new release of the app is available | Info | Version | Updated |

Sensitive findings are counts by kind, never which document or photo: "2 new
photos look like identity documents, 1 paper looks like bank details", linking
to the *Looks sensitive* filter. An admin who cannot open a library is not told
about it.

## How it is built

- **Server:** a core table, `admin_alerts` (id, kind, level, roll-up key,
  parameters as JSON, first/last seen, count, state open/cleared/dismissed,
  dismissed by), in core, since alerts are platform infrastructure. One function,
  `raiseAlert(kind, key, params)`, and `clearAlert(kind, key)`.
- **Who raises them:**
  - each `alert…` in `security-alerts.ts` also raises one (email stays as it is);
  - a **health sweep** every 10 minutes reuses Diagnostics' own checks (folders,
    backups, containers) and the storage figures, raising and clearing;
  - the job runner raises after a third failure in a row;
  - the sensitive checks (Documents and Gallery) add their day's new findings.
- **Delivery:**
  - in the app always;
  - email only when mail is set up: Critical at once (throttled per kind, as now),
    the rest as **one daily summary** at a chosen hour, off by default;
  - later, **push** to the installed phone app (Web Push). Its own phase: it
    needs keys, a subscription per device, and an iPhone home-screen install.
- **Settings:** System Settings › Alerts. On/off per kind, email for Critical
  on/off, daily summary on/off and its hour. Defaults: everything in the app;
  Critical by email if mail works; no daily summary.
- **Privacy:** an alert carries ids and counts, never a title, a file name, text
  read from a page or a number found. Kept 90 days.
- **Labels in `t()`:** the server stores kind and parameters, the web words them,
  so alerts read in the admin's own language.

## Phases

1. **A1, the list:** the table, the badge, the Dashboard tab and card, Dismiss,
   with the security events and the health sweep as producers. Most of the value.
2. **A2, sensitive and jobs:** the daily sensitive-findings alert and repeated job
   failures.
3. **A3, email summary:** the daily digest; Critical already goes by email from
   A1 where it did before.
4. **A4, push to the phone:** Web Push, for the installed app. **Not planned**
   (owner, 2026-12-13): see below.

## Built: A1 (2026-12-13)

- **Server.** `admin_alerts` in schema.sql (one row per kind + roll-up key,
  `UNIQUE (kind, roll_key)`; a repeat counts on the open row, a thing that comes
  back after it was cleared or dismissed reopens the same row). `core/alerts.ts`:
  `raiseAlert` (level only rises while open; never throws), `clearAlert`,
  `clearAlertsExcept` (a sweep clears what it no longer sees), `clearQuietAlerts`,
  `pruneAlerts` (closed 30 days, anything 90), and the admin routes
  `GET /api/admin/alerts`, `GET /api/admin/alerts/count` (the badge),
  `POST /api/admin/alerts/dismiss` (logged to Activity as
  `admin.alerts_dismissed`).
- **Security producers** (`core/security-alerts.ts`), each before its email
  throttle: IP auto-blocked → one `ipBlocked` alert for all blocks until an hour
  passes quietly (**critical** once sign-in attempts are among what was counted,
  **info** while only scanners probe for software that isn't here, which an
  internet-facing server sees every day); escalated to a permanent block → info;
  account locked → warning, cleared after the lockout time; repeated wrong MFA
  codes → critical; new admin → critical; MFA off → critical for an admin, info
  for anyone else; a device linked from outside → warning.
- **Health sweep** (`modules/diagnostics/health-sweep.ts`, a minute after start
  and every 10 minutes, the Diagnostics page's own checks): folder missing
  (critical), slow or scan failed (warning), backup failed or older than a week
  (critical), no backup yet (warning), a drive under 5% or 10 GB free (critical,
  cleared above 10% and 10 GB), a container down two sweeps in a row (warning).
  A sweep that sees the same thing again doesn't add to its count.
- **Web.** Dashboard › **Alerts** tab (`sections/AlertsSection.tsx`): open
  ones worst first with Dismiss and the page that deals with each, then the
  closed ones greyed; an **Alerts** card at the top of the Dashboard (the worst
  three); a badge on the Control panel link in the top bar, the sidebar and the
  phone's Profile sheet (a dot on the Profile tab), counting critical + warning,
  red while any is critical. The words are the web's (`alerts/alertText.ts`,
  `controlDash:alerts.*`).
- **Not in A1:** a container refusing its secret (the probe needs a signed-in
  admin to sign as; the Dashboard still says it), the settings page, and
  everything in A2–A4.

## Built: A2 (2026-12-13)

- **A job failing.** `modules/maintenance/scheduler.ts` notes each run's
  outcome: the third failure in a row (counted from Activity's
  `maintenance.job_failed` / `job_ran` lines, back to the last success) raises a
  warning per job, `jobFailing`, with the job's key and built-in name, not its
  error, which may name files; a run that works clears it.
- **Sensitive papers and photos.** `modules/library/sensitive-alerts.ts`, once a
  day after 07:00 from the health sweep: every flagged, not dismissed document in
  a library that is not encrypted (not archived), and every flagged photo, counted
  per library, by kind and as items (a paper of two kinds once). An Info alert,
  `sensitiveFound`, opens afresh only when some are NEW since the day before
  (`sensitive_alert_seen` holds which items were counted; one that stops being
  flagged leaves, so flagged again it is new again); otherwise its figures are
  refreshed in place (`refreshOpenAlert`), so a dismissal holds; it clears when
  none are left. It links to Documents filtered to *Looks sensitive*, or Gallery
  when there are only photos.
- **Each admin reads only their libraries** (question 2, answered as proposed):
  core gained `registerAlertView(kind, view)`; the list and the badge pass every
  alert through its kind's view, and the sensitive one sums only the libraries
  that admin may open, or drops out. One dismissal is still everyone's.

## Built: A3 (2026-12-13)

- **Settings** (`core/alerts.ts`, `alerts.settings` in app_settings; System
  Settings › **Alerts**, `sections/AlertSettingsSection.tsx`, also a button on
  the Alerts tab): the daily summary on/off and its time, the release check, and
  which kinds are raised. A muted kind is refused in `raiseAlert` and what is
  open of it is cleared when it is muted.
- **Daily summary** (`modules/diagnostics/alert-digest.ts`): from the health
  sweep, the first sweep at or after the set time (local), once a day — the day
  sent is kept in app_settings, so a restart does not send it twice. One email to
  each active admin with anything open in THEIR list (`listAlertsFor`), worst
  first, English lines (`digestLine`), a button to the Alerts tab. Off by
  default (question 3, as proposed).
- **A new release** (`modules/diagnostics/release-check.ts`): once a day an
  anonymous GET of GitHub's latest release; newer than `config.version` raises
  an Info `newRelease` linking to its notes (opened in a new tab); cleared when
  this server runs it, or when the check is turned off. GitHub not answering
  changes nothing.
- **A container refusing its pairing** (`appSecretRefused`, warning): the sweep
  signs one call to each container that answers as the longest-serving active
  admin (`probeSecretAs` in `modules/apps/status.ts`); a 401 raises it, a
  signed call that works clears it, an unknown answer leaves it.
- **Left:** nothing. A4 is not planned.

## After A3: documents locked (owner, 2026-12-13)

The owner noticed that locked documents raised nothing. `documentsLocked`
(`modules/library/document/keys/lock-alert.ts`): the health sweep raises a
**warning** while documents are locked after a restart (reason `restart`) or
because the remembered key could not be read (`rememberedKeyMissing`), and the
Lock button raises an **info** naming who (`byAdmin`). An unlock clears it at
once (`onDocumentsUnlock`). A shutdown also locks; it raises nothing, since only
the sweep notices a lock it was not told about. It links to the encryption card
on Documents › Settings, and sits under Security on the Alerts settings page.

## A4, push to the phone: not planned (owner, 2026-12-13)

Not for alerts. Critical alerts already reach a phone by email the moment they
happen, the rest wait in the Alerts tab behind the badge, and the daily summary
can email them; push would say the same things a second way. Its cost is real:
a key pair and a stored sign-up per device, a push handler in the service
worker, a permission asked on every device, iPhones only in the home-screen app,
every message through Apple's or Google's push servers, and no way to test it
without a phone.

It becomes worth it when **members** need notifying too: something shared with
them, a paper about to expire, a game invite or a move, Photo Sync finishing.
Then it is plan of its own, app-wide notifications, with alerts as one sender
among several, not a phase of this plan.

## Questions for the owner

1. Is the list above right? Anything to add, such as a member's account being
   used from a new country, or a share link opened by many addresses?
2. Should the sensitive-findings alert go to **every** admin, or only to the
   admin who owns the library? Proposed: every admin who can open it.
3. Email the daily summary by default when mail works? Proposed: **no**; Critical
   by email, yes. *(Built that way in A3.)*
4. Is push to the phone wanted soon, or later? *(Not planned; see A4 above.)*
