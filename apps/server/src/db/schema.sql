-- iSputnik Home — canonical database schema (baseline, migration 0).
--
-- Design rules (see docs/database.md):
--   * Generic spine: `library_items` is the universal item; per-type detail
--     tables (`audiobook_details`, `ebook_details`) extend it 1:1 by item_id.
--   * Shared concerns (metadata, people, series, categories, tags, collections,
--     permissions, sharing, trash) are media-agnostic and keyed to items.
--   * People and series are GLOBAL (not library-scoped) so they span libraries.
--   * Timestamps are ISO-8601 UTC with milliseconds ('YYYY-MM-DDThh:mm:ss.sssZ')
--     — the strftime() default below matches JS `new Date().toISOString()`, so a
--     column never holds two formats. Use nowIso() for app-written timestamps.
--   * Booleans are INTEGER 0/1 with a CHECK. Enums are CHECK (... IN ...).
--   * Polymorphic links (assignments, taggables, collection_items, shares,
--     trashed_items) carry no FK on the polymorphic id — app code cleans them.
--
-- The `libraries.type` and polymorphic `*_type` columns are intentionally NOT
-- CHECK-constrained so new media types need no schema change (enforced in app
-- code via Zod).

PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;

-- ════════════════════════════════════════════════════════════════════════════
--  Identity & access
-- ════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS users (
  id                    TEXT PRIMARY KEY,
  email                 TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash         TEXT NOT NULL,
  display_name          TEXT NOT NULL,
  role                  TEXT NOT NULL CHECK (role IN ('admin', 'member')),
  theme                 TEXT NOT NULL DEFAULT 'minimalist',
  -- Interface language ('en', 'ru', …). Validated in code (like theme) so a new
  -- language doesn't need a schema change.
  language              TEXT NOT NULL DEFAULT 'en',
  protected_from_delete INTEGER NOT NULL DEFAULT 0 CHECK (protected_from_delete IN (0, 1)),
  is_active             INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  -- Delivery address for "Send to e-reader" (Kindle/Kobo).
  ereader_email         TEXT,
  -- Two-factor auth: enable flag, the chosen second factor, the encrypted TOTP
  -- secret (NULL when the method is 'email' — those codes live on the challenge
  -- row), and hashed single-use backup codes (JSON array). See core/mfa.ts.
  mfa_enabled           INTEGER NOT NULL DEFAULT 0,
  mfa_method            TEXT NOT NULL DEFAULT 'totp' CHECK (mfa_method IN ('totp', 'email')),
  mfa_secret            TEXT,
  mfa_backup_codes      TEXT,
  created_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  deleted_at            TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  id            TEXT PRIMARY KEY,
  token_hash    TEXT NOT NULL UNIQUE,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at    TEXT NOT NULL,
  last_seen_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  device_name   TEXT,
  ip_address    TEXT,
  -- 'device' marks a session minted by the link-a-device flow (see
  -- core/device-link.ts) rather than by someone typing a password here. It lives
  -- much longer than a browser session and is refused on admin routes, because
  -- the thing holding it is a TV in a room, not a person at a keyboard.
  kind          TEXT NOT NULL DEFAULT 'browser' CHECK (kind IN ('browser', 'device')),
  -- What the owner calls this device ("Living Room TV"). device_name above is the
  -- raw user agent and is never editable; this is, and takes precedence in the UI.
  label         TEXT,
  revoked_at    TEXT,
  -- The viewing profile this session wears (docs/tv-profiles-plan.md; migration 91):
  -- a TV switched to Kids stays in Kids. NULL is the account itself.
  profile_id    TEXT REFERENCES viewing_profiles(id) ON DELETE SET NULL,
  -- When THIS session last passed a second factor (a code, a backup code, a
  -- passkey), or NULL if it never did: a password-only sign-in, a sign-in that
  -- skipped the factor inside a trusted zone, a linked device. Step-up checks
  -- read it (docs/documents-plan.md, R4; migration 95).
  mfa_at        TEXT
);

-- Short-lived second-factor step between password success and a full session.
-- One row per in-progress MFA sign-in; cleared on success, expiry, or attempt cap.
-- Also carries the emailed one-time code for the 'email' method: code_hash is the
-- sha256 of the digits last sent, and sends/last_sent_at bound resending. TOTP
-- challenges leave those NULL — the factor is the user's own secret.
-- `purpose` reuses the same mechanics (expiry, attempt cap, resend budget) for the
-- code that confirms an email enrollment; one row per user per purpose.
CREATE TABLE IF NOT EXISTS mfa_challenges (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose       TEXT NOT NULL DEFAULT 'login' CHECK (purpose IN ('login', 'enroll')),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at    TEXT NOT NULL,
  attempts      INTEGER NOT NULL DEFAULT 0,
  code_hash     TEXT,
  sends         INTEGER NOT NULL DEFAULT 0,
  last_sent_at  TEXT
);

-- Passkeys (WebAuthn). A registered credential is a public key the browser signs
-- challenges with; the private half never leaves the user's device or keychain, so
-- unlike a password or a TOTP secret there is nothing here worth stealing.
-- `credential_id` and `public_key` are base64url, the encoding simplewebauthn hands
-- back. `counter` is the authenticator's use count for clone detection — synced
-- iCloud/Google passkeys always report 0, so only a DECREASE from a non-zero stored
-- value means anything (see core/webauthn.ts).
-- `backed_up` records whether the credential syncs: a device-bound key is lost with
-- the device, which is worth telling the user before it happens.
CREATE TABLE IF NOT EXISTS webauthn_credentials (
  id             TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  credential_id  TEXT NOT NULL UNIQUE,
  public_key     TEXT NOT NULL,
  counter        INTEGER NOT NULL DEFAULT 0,
  transports     TEXT,
  backed_up      INTEGER NOT NULL DEFAULT 0 CHECK (backed_up IN (0, 1)),
  label          TEXT,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_used_at   TEXT,
  last_ip        TEXT
);
CREATE INDEX IF NOT EXISTS idx_webauthn_credentials_user ON webauthn_credentials (user_id);

-- The random challenge a passkey ceremony signs, held server-side for the seconds
-- it takes the user to touch their sensor. Same short-lived shape as
-- mfa_challenges. `user_id` is NULL for a sign-in: passkeys here are discoverable,
-- so the browser names the account and the challenge is opened before we know who
-- is knocking.
CREATE TABLE IF NOT EXISTS webauthn_challenges (
  id          TEXT PRIMARY KEY,
  user_id     TEXT REFERENCES users(id) ON DELETE CASCADE,
  purpose     TEXT NOT NULL DEFAULT 'login' CHECK (purpose IN ('login', 'register')),
  challenge   TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at  TEXT NOT NULL
);

-- Link a device: one row per pending "sign this display in" request, between the
-- device putting a code on screen and someone approving it from their phone. The
-- OAuth 2.0 device-authorization shape, narrowed to one household (core/device-link.ts).
--
-- Two secrets, doing different jobs. `device_code` is the long one only the asking
-- device ever holds, and — like sessions, share links and API tokens — only its
-- sha256 is stored. `user_code` is the short one shown on the TV and typed or
-- scanned on the phone; it is not a credential (holding it approves nothing on its
-- own — approving needs a signed-in account and that account's password), so it is
-- stored as-is and bounded by its short expiry. Guessing user codes is answered
-- per-IP by the route's rate limit and the abuse counter, not per-row: a guess that
-- is wrong matches no row at all, so there is nothing here for it to count against.
--
-- `attempts` is therefore about the other end — wrong passwords typed on the
-- confirmation screen. Enough of them kill the request rather than the account,
-- which is what someone holding an unlocked phone would be up against.
--
-- There is deliberately no 'expired' status: expiry is `expires_at <= now`, asked
-- in every query. A stored state has to be swept to become true, and until the
-- sweep runs the screen would still say "waiting".
--
-- `session_id` links a redeemed request to the session it became, so revoking a
-- device from Profile → Devices can be traced back to how it got there.
CREATE TABLE IF NOT EXISTS device_link_requests (
  id                TEXT PRIMARY KEY,
  device_code_hash  TEXT NOT NULL UNIQUE,
  user_code         TEXT NOT NULL UNIQUE,
  status            TEXT NOT NULL DEFAULT 'pending'
                      CHECK (status IN ('pending', 'approved', 'denied', 'consumed')),
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at        TEXT NOT NULL,
  attempts          INTEGER NOT NULL DEFAULT 0,
  user_agent        TEXT,
  ip_address        TEXT,
  approved_by       TEXT REFERENCES users(id) ON DELETE CASCADE,
  approved_at       TEXT,
  session_id        TEXT REFERENCES sessions(id) ON DELETE SET NULL,
  -- Whether this request came from outside the house, decided when it was created
  -- and remembered because approval cannot re-derive it: by then the caller is the
  -- phone, and the phone's address says nothing about where the television is.
  -- A remote request may only be approved by someone holding a live registration
  -- window (see device_link_windows).
  remote            INTEGER NOT NULL DEFAULT 0 CHECK (remote IN (0, 1))
);
CREATE INDEX IF NOT EXISTS idx_device_link_expires ON device_link_requests (expires_at);

-- An administrator's temporary permission for ONE person to link ONE device from
-- outside the home network. The rest of the time linking is refused out there and
-- the app does not offer it, which is the default this exists to make survivable:
-- the alternative was a global setting that opens the door for everyone, forever.
--
-- "Live" is derived, never stored: not used, not revoked, not past expires_at.
-- The first device linked against it fills used_at and session_id, and it is over
-- — so an admin may grant as often as they like and each grant is worth one device.
CREATE TABLE IF NOT EXISTS device_link_windows (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at  TEXT NOT NULL,
  used_at     TEXT,
  session_id  TEXT REFERENCES sessions(id) ON DELETE SET NULL,
  revoked_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_device_link_windows_user ON device_link_windows (user_id, expires_at);

-- Brute-force defense & source-IP access control.
-- Every sign-in attempt, used to derive per-account lockout and per-IP auto-block.
-- Rows with a NULL email are anonymous abuse hits (scanner probe paths, unknown
-- share/API tokens): they count only toward the per-IP block, never a lockout.
-- `kind` says what the row actually was, so the auto-block can report what it
-- counted: 'signin' is a real sign-in attempt (password, code, or passkey),
-- 'probe' a scanner path sweep, 'token' a share/API token or device code that
-- matched nothing.
CREATE TABLE IF NOT EXISTS login_attempts (
  id          TEXT PRIMARY KEY,
  email       TEXT,
  ip_address  TEXT,
  successful  INTEGER NOT NULL DEFAULT 0 CHECK (successful IN (0, 1)),
  kind        TEXT NOT NULL DEFAULT 'signin' CHECK (kind IN ('signin', 'probe', 'token')),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_login_attempts_email ON login_attempts (email, created_at);
CREATE INDEX IF NOT EXISTS idx_login_attempts_ip ON login_attempts (ip_address, created_at);

-- Blocked source IPs: manual (auto = 0, usually no expiry) or automatic
-- (auto = 1, with a cooldown expiry).
CREATE TABLE IF NOT EXISTS blocked_ips (
  ip_address  TEXT PRIMARY KEY,
  reason      TEXT,
  auto        INTEGER NOT NULL DEFAULT 0 CHECK (auto IN (0, 1)),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at  TEXT,
  created_by  TEXT REFERENCES users(id)
);
-- The sweep that sheds lapsed automatic blocks (clearLapsedBlocks).
CREATE INDEX IF NOT EXISTS idx_blocked_ips_expires_at ON blocked_ips (expires_at);

-- Admin alerts (docs/admin-alerts-plan.md): what needs an administrator, one
-- row per thing (kind + roll_key), its repeats counted on it. Reopened, not
-- duplicated, when it happens again. Parameters are ids and counts, never a
-- title, a file name or text read from a page.
CREATE TABLE IF NOT EXISTS admin_alerts (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL,
  roll_key    TEXT NOT NULL,
  level       TEXT NOT NULL CHECK (level IN ('critical', 'warning', 'info')),
  params      TEXT NOT NULL DEFAULT '{}',
  first_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  count       INTEGER NOT NULL DEFAULT 1,
  state       TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'cleared', 'dismissed')),
  closed_at   TEXT,
  closed_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (kind, roll_key)
);
CREATE INDEX IF NOT EXISTS idx_admin_alerts_state ON admin_alerts (state, last_at);

-- Which flagged papers and photos the daily sensitive-findings alert has already
-- counted (modules/library/sensitive-alerts.ts), so it says how many are NEW. An
-- item that stops being flagged leaves; flagged again, it is new again.
CREATE TABLE IF NOT EXISTS sensitive_alert_seen (
  source   TEXT NOT NULL CHECK (source IN ('document', 'photo')),
  item_id  TEXT NOT NULL,
  PRIMARY KEY (source, item_id)
);

-- Cached AbuseIPDB lookups for IPs local detection has already flagged. Written
-- only when an admin has configured an API key; refreshed after 24 hours.
CREATE TABLE IF NOT EXISTS ip_reputation (
  ip_address        TEXT PRIMARY KEY,
  score             INTEGER,        -- abuseConfidenceScore 0..100
  total_reports     INTEGER,
  last_reported_at  TEXT,
  country_code      TEXT,           -- ISO 3166-1 alpha-2, as AbuseIPDB reports it
  isp               TEXT,
  checked_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Trusted networks (CIDR). A request from one is a relaxed zone: rate limits,
-- lockout, and MFA are skipped. Empty by default — admins opt in their LAN range.
CREATE TABLE IF NOT EXISTS trusted_networks (
  id          TEXT PRIMARY KEY,
  cidr        TEXT NOT NULL UNIQUE,
  label       TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  created_by  TEXT REFERENCES users(id)
);

-- Phone-sync networks (docs/photo-sync-plan.md, decision 2): where a phone may back up
-- from. Its own list, apart from trusted_networks, which also skip MFA, lockout and rate
-- limits — adding a VPN range for phones must not relax sign-in for it. Empty = sync off.
CREATE TABLE IF NOT EXISTS sync_networks (
  id          TEXT PRIMARY KEY,
  cidr        TEXT NOT NULL UNIQUE,
  label       TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  created_by  TEXT REFERENCES users(id)
);

-- What each phone sent over /dav (docs/photo-sync-plan.md, decisions 8 and 9). The
-- phone sees its own namespace — the paths it used (`/Samsung SM-X820/Camera/x.jpg`) —
-- while the library files every photo by date under the phone's folder; PROPFIND
-- answers from these rows, so PhotoSync (which lists a folder before each file and
-- skips names already there) never sends a photo twice. device_id is the phone's
-- photo-sync token. An intentional deletion is recorded before item_id goes NULL;
-- missing files must remain eligible for upload, even after catalogue cleanup.
-- stored_path is where a PUT put bytes the scanner could not catalogue yet (item_id
-- NULL); a later PUT checks that file and adopts its item instead of storing a copy.
-- Folders the phone made with MKCOL are in photo_sync_folders; nothing is made
-- on disk for them.
CREATE TABLE IF NOT EXISTS photo_sync_files (
  id           TEXT PRIMARY KEY,
  device_id    TEXT NOT NULL REFERENCES api_tokens(id) ON DELETE CASCADE,
  client_path  TEXT NOT NULL,
  size         INTEGER NOT NULL,
  client_mtime TEXT,
  sha256       TEXT NOT NULL,
  item_id      TEXT REFERENCES library_items(id) ON DELETE SET NULL,
  received_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  intentionally_deleted_at TEXT,
  stored_path  TEXT,
  UNIQUE(device_id, client_path)
);
CREATE INDEX IF NOT EXISTS idx_photo_sync_files_sha ON photo_sync_files(sha256);
CREATE INDEX IF NOT EXISTS idx_photo_sync_files_item ON photo_sync_files(item_id) WHERE item_id IS NOT NULL;

-- Owner-only transfer history. Receipts above describe the latest bytes at a
-- client path; these events describe actual PUT attempts and never name files.
CREATE TABLE IF NOT EXISTS photo_sync_activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  library_id TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL REFERENCES api_tokens(id) ON DELETE CASCADE,
  outcome TEXT NOT NULL CHECK(outcome IN ('stored', 'present', 'failed', 'suppressed')),
  bytes INTEGER NOT NULL DEFAULT 0 CHECK(bytes >= 0),
  problem TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_photo_sync_activity_owner ON photo_sync_activity(user_id, library_id, created_at);
CREATE INDEX IF NOT EXISTS idx_photo_sync_activity_device ON photo_sync_activity(device_id, created_at);
CREATE INDEX IF NOT EXISTS idx_photo_sync_activity_age ON photo_sync_activity(created_at);

-- First observation and last verified success survive the 90-day event retention.
CREATE TABLE IF NOT EXISTS photo_sync_activity_devices (
  library_id TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL REFERENCES api_tokens(id) ON DELETE CASCADE,
  started_at TEXT NOT NULL,
  last_success_at TEXT,
  PRIMARY KEY(library_id, user_id, device_id)
);

CREATE TABLE IF NOT EXISTS photo_sync_folders (
  device_id    TEXT NOT NULL REFERENCES api_tokens(id) ON DELETE CASCADE,
  client_path  TEXT NOT NULL,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (device_id, client_path)
);

-- The last thing that went wrong for each phone (docs/photo-sync-plan.md, phase 4), for
-- its status on Profile › My library › Phones: a refused file ("type", detail ".dng"),
-- a full disk, a request from outside the phone-sync networks (detail: the address).
-- One row per phone, rewritten at most once a minute per problem (sync/status.ts).
-- Counts and the last photo come from photo_sync_files; last contact is
-- api_tokens.last_seen_at. Never a file name.
CREATE TABLE IF NOT EXISTS photo_sync_device_status (
  device_id         TEXT PRIMARY KEY REFERENCES api_tokens(id) ON DELETE CASCADE,
  last_error_code   TEXT NOT NULL,
  last_error_detail TEXT,
  last_error_at     TEXT NOT NULL,
  resolved_at       TEXT
);

-- Libraries a phone's photos may already be in (docs/photo-sync-plan.md, phase 6): set by an
-- admin on the library's Phone backups tab. A photo the phone sends that is already in one
-- of them (same bytes) is recorded against that item and not stored again. A link counts
-- only while the phone's owner can open the library (sync/links.ts).
CREATE TABLE IF NOT EXISTS photo_sync_library_links (
  device_id   TEXT NOT NULL REFERENCES api_tokens(id) ON DELETE CASCADE,
  library_id  TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (device_id, library_id)
);
CREATE INDEX IF NOT EXISTS idx_photo_sync_library_links_library ON photo_sync_library_links(library_id);

-- Networks an account has already signed in from, keyed on the coarse /24 (IPv4)
-- or /64 (IPv6) so a rotating home or mobile address doesn't look new every time.
-- Recorded on every sign-in regardless of policy; the optional "new network"
-- alert (security_policy.alertNewIpSignIn) reads it and is seeded from history
-- when an admin first turns it on.
CREATE TABLE IF NOT EXISTS known_login_networks (
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  network_key    TEXT NOT NULL,
  last_ip        TEXT,
  first_seen_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_seen_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (user_id, network_key)
);

CREATE TABLE IF NOT EXISTS invites (
  id          TEXT PRIMARY KEY,
  token_hash  TEXT NOT NULL UNIQUE,
  role        TEXT NOT NULL CHECK (role IN ('admin', 'member')),
  created_by  TEXT NOT NULL REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at  TEXT NOT NULL,
  used_at     TEXT,
  used_by     TEXT REFERENCES users(id),
  revoked_at  TEXT
);

-- The groups an invite's person joins when they sign up, so a relative arrives
-- with access in place (docs/people-sharing-plan.md, D19). A group deleted
-- meanwhile simply drops out.
CREATE TABLE IF NOT EXISTS invite_groups (
  invite_id TEXT NOT NULL REFERENCES invites(id) ON DELETE CASCADE,
  group_id  TEXT NOT NULL REFERENCES user_groups(id) ON DELETE CASCADE,
  PRIMARY KEY (invite_id, group_id)
);

CREATE TABLE IF NOT EXISTS user_groups (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
  kind        TEXT NOT NULL DEFAULT 'normal' CHECK (kind IN ('normal', 'system')),
  created_by  TEXT NOT NULL REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS group_members (
  group_id   TEXT NOT NULL REFERENCES user_groups(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'manager')),
  joined_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (group_id, user_id)
);

-- Unified access model. One row = "this subject (user/group) holds this role on
-- this object". subject_id/object_id are polymorphic (no FK). Public access is
-- the built-in Everyone group's row; an owner is just a 'manager' row.
CREATE TABLE IF NOT EXISTS assignments (
  subject_type  TEXT NOT NULL CHECK (subject_type IN ('user', 'group')),
  subject_id    TEXT NOT NULL,
  object_type   TEXT NOT NULL,            -- 'library' | 'library_item' | 'collection' | …
  object_id     TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('viewer', 'member', 'contributor', 'manager', 'deny')),
  created_by    TEXT REFERENCES users(id),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (subject_type, subject_id, object_type, object_id)
);

-- Settings that ride along with a subject's grants (docs/people-sharing-plan.md,
-- D10 and D15): whether photos they see only through a person grant show where
-- they were taken, and whether living family-tree relatives show their details.
-- No row = the defaults. subject_id is polymorphic like assignments', so app code
-- removes the row with the user or group.
CREATE TABLE IF NOT EXISTS access_settings (
  subject_type        TEXT NOT NULL CHECK (subject_type IN ('user', 'group')),
  subject_id          TEXT NOT NULL,
  show_location       INTEGER NOT NULL DEFAULT 0 CHECK (show_location IN (0, 1)),
  show_living_details INTEGER NOT NULL DEFAULT 0 CHECK (show_living_details IN (0, 1)),
  updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (subject_type, subject_id)
);

-- ════════════════════════════════════════════════════════════════════════════
--  Libraries & items
-- ════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS storage_roots (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  path        TEXT NOT NULL UNIQUE,
  created_by  TEXT NOT NULL REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS libraries (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  type            TEXT NOT NULL,           -- 'audiobook' | 'ebook' | 'gallery' | … (app-enforced)
  source_path     TEXT NOT NULL,
  owner_id        TEXT,                    -- logical owner (polymorphic by owner_type)
  owner_type      TEXT CHECK (owner_type IN ('user', 'group')),
  policy_json     TEXT NOT NULL DEFAULT '{}',  -- { mode: 'managed'|'external', allowUpload, allowDelete, … }
  settings_json   TEXT NOT NULL DEFAULT '{}',
  scan_status     TEXT NOT NULL DEFAULT 'idle' CHECK (scan_status IN ('idle', 'scanning', 'error')),
  last_scanned_at TEXT,
  -- A system library the app made for itself (gallery only): 'inbox' = the Photo
  -- Inbox, 'app-files' = App files. At most one of each (unique index made by
  -- migration 75, not here: this file runs before the migration on old databases).
  role            TEXT CHECK (role IN ('inbox', 'app-files')),
  -- A member's personal library (docs/photo-sync-plan.md, decision 3): only they can
  -- open it. Orphaned when they are removed; adopted when an admin made an existing
  -- library theirs. One live one per member (unique index made by migration 87).
  personal_user_id     TEXT REFERENCES users(id),
  personal_orphaned_at TEXT,
  personal_adopted_at  TEXT,
  -- Paused by an admin (migration 98): kept, but neither the member nor their phones
  -- can reach it until it is turned on again.
  personal_paused_at   TEXT,
  -- Where the library answers from (docs/documents-plan.md, R2; migration 95):
  -- 'home' = only a trusted zone or a private address; from anywhere else it is
  -- not there for anyone, admins included (modules/library/shared/library-network.ts).
  network_rule    TEXT NOT NULL DEFAULT 'anywhere' CHECK (network_rule IN ('anywhere', 'home')),
  created_by      TEXT NOT NULL REFERENCES users(id),
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- The universal item. One row per item folder, regardless of media type. The
-- `type` mirrors its library's type and selects the detail/file tables used.
CREATE TABLE IF NOT EXISTS library_items (
  id            TEXT PRIMARY KEY,
  library_id    TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  type          TEXT NOT NULL,            -- 'audiobook' | 'ebook' | …
  folder_path   TEXT NOT NULL,           -- relative to the library source_path
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready', 'error')),
  -- 'manual' = the item's series membership is user-curated; the scanner won't touch it.
  series_source TEXT NOT NULL DEFAULT 'scan' CHECK (series_source IN ('scan', 'manual')),
  -- The custom scan rule that produced this item; NULL = the default scanner.
  -- Forward reference: library_scan_rules is created further down this file,
  -- which SQLite resolves lazily (the column is nullable and only set later).
  scan_rule_id  TEXT REFERENCES library_scan_rules(id) ON DELETE SET NULL,
  discovered_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  deleted_at    TEXT,
  UNIQUE (library_id, folder_path)
);

-- Shared descriptive metadata, 1:1 with library_items. `source` = 'manual'
-- protects the row from scanner overwrites.
CREATE TABLE IF NOT EXISTS item_metadata (
  item_id           TEXT PRIMARY KEY REFERENCES library_items(id) ON DELETE CASCADE,
  source            TEXT NOT NULL DEFAULT 'scan' CHECK (source IN ('scan', 'manual')),
  title             TEXT,
  sort_title        TEXT,
  -- Alphabet index (see modules/library/shared/alphabet.ts): the letter this
  -- item files under, the script that letter belongs to, an administrator's
  -- override of the bucket, and the normalized form the browse lists sort by.
  -- Derived from sort_title on write — SQLite can't compute them (ASCII-only
  -- UPPER, no custom collations).
  alpha_key         TEXT,
  alpha_script      TEXT,
  alpha_override    TEXT,
  sort_key          TEXT,
  description       TEXT,
  language          TEXT,
  publisher         TEXT,
  year_published    INTEGER,
  isbn              TEXT,
  openlibrary_id    TEXT,
  cover_storage_key TEXT,
  rating            REAL,
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Type-specific extensions, 1:1 with library_items.
CREATE TABLE IF NOT EXISTS audiobook_details (
  item_id          TEXT PRIMARY KEY REFERENCES library_items(id) ON DELETE CASCADE,
  asin             TEXT,
  duration_seconds INTEGER
);

CREATE TABLE IF NOT EXISTS ebook_details (
  item_id     TEXT PRIMARY KEY REFERENCES library_items(id) ON DELETE CASCADE,
  page_count  INTEGER
);

-- Gallery (photo/video) detail, 1:1 with library_items. Unlike book-like types a
-- gallery item is a SINGLE asset (one file = one item, like ebooks), so the file
-- itself is described here rather than in a separate media-files table.
-- `taken_at` (from EXIF, falling back to file mtime) drives the date Timeline;
-- `relative_path`'s directory drives the Folder view. GPS/camera feed the Map
-- view, the lightbox Info panel, and the location/camera filters.
CREATE TABLE IF NOT EXISTS gallery_details (
  item_id             TEXT PRIMARY KEY REFERENCES library_items(id) ON DELETE CASCADE,
  kind                TEXT NOT NULL DEFAULT 'photo' CHECK (kind IN ('photo', 'video', 'audio')),
  relative_path       TEXT NOT NULL,
  mime_type           TEXT,
  size                INTEGER,
  width               INTEGER,
  height              INTEGER,
  orientation         INTEGER,
  -- User-applied clockwise rotation in degrees (0/90/180/270), baked into the
  -- generated thumbnails on top of EXIF orientation. Owned by the user, so a
  -- rescan preserves it (the gallery_details UPSERT never writes this column).
  rotation            INTEGER NOT NULL DEFAULT 0,
  duration_seconds    REAL,
  taken_at            TEXT,
  -- 'manual' = the date was set by a user (edit modal) and a rescan must not
  -- overwrite it; 'scan' = derived from EXIF / file mtime.
  taken_at_source     TEXT NOT NULL DEFAULT 'scan' CHECK (taken_at_source IN ('scan', 'manual')),
  modified_at         TEXT,
  gps_lat             REAL,
  gps_lng             REAL,
  -- 'manual' = the location was set by a user (Info panel) and a rescan must not
  -- overwrite it; 'scan' = derived from EXIF.
  gps_source          TEXT NOT NULL DEFAULT 'scan' CHECK (gps_source IN ('scan', 'manual')),
  -- How much of taken_at was actually known (docs/photo-review-plan.md, phase 1).
  -- 'time' is what EXIF gives; everything coarser is a person's answer about an
  -- old print, stored as the first instant of the period (1962 -> 1962-01-01T00:00Z)
  -- so sorting and bucketing still work. taken_approx = 1 reads "around 1962".
  -- Manual-only: the scan UPSERT never writes either (migration 70).
  taken_precision     TEXT NOT NULL DEFAULT 'time' CHECK (taken_precision IN ('time', 'day', 'month', 'year', 'decade')),
  taken_approx        INTEGER NOT NULL DEFAULT 0,
  -- What a person called the place ("the dacha in Ratomka"). Shown in preference
  -- to the geocoded label; the pin, if any, is still gps_lat/gps_lng. Manual-only.
  place_text          TEXT,
  -- Set when someone finished this photo in Review mode (Next or "I don't know"),
  -- so a batch can count its progress. Survives Keep. No FK on reviewed_by, like
  -- activity_logs: a deleted account leaves its mark behind.
  reviewed_at         TEXT,
  reviewed_by         TEXT,
  camera_make         TEXT,
  camera_model        TEXT,
  preview_storage_key TEXT,
  -- Video only: 1 = a browser <video> can play the file as-is, 0 = unsupported
  -- container/codec (legacy AVI/MJPEG, WMV, …), NULL = unknown/photo/not probed.
  -- We serve originals untranscoded, so this drives the "download to view" hint.
  playable            INTEGER,
  -- Photo only: 64-bit dHash perceptual fingerprint (16 hex chars) computed from the
  -- cached preview thumbnail; near-identical photos (bursts, re-takes) hash within a
  -- few bits of each other. NULL = video / not yet hashed (the scan backfills).
  -- Used by memory suggestions to pick visually distinct photos (similarity.ts).
  phash               TEXT,
  -- sha256 of the ORIGINAL file's bytes, written only by the duplicate scan
  -- (duplicates/items.ts) and only for assets whose `size` collides with another asset —
  -- byte-identical files must share a size, so most rows never need hashing and the
  -- catalog scan never has to read a whole file. `content_hash_at` records the file's
  -- own mtime at the moment it was hashed — read by stat during the duplicate scan, NOT
  -- copied from `modified_at`, so a file edited in place between catalog scans still
  -- rehashes. NULL = not a size-collision candidate / not hashed.
  content_hash        TEXT,
  content_hash_at     TEXT,
  -- Video only: a browser-playable H.264/AAC copy of a video the browser can't decode
  -- (playable = 0), produced by the weekly "convert unplayable videos" job and stored in
  -- the thumbnail bucket (see transcode.ts). NULL = native-playable / not converted /
  -- can't be converted. web_video_attempts guards against retrying a bad file forever.
  web_video_key       TEXT,
  web_video_attempts  INTEGER NOT NULL DEFAULT 0,
  -- Video only: 1 = the MP4 index (`moov`) sits in front of the picture data, so a
  -- player can start without first fetching the end of the file; 0 = it is at the
  -- back (what most editors write). NULL = photo / WebM / not probed. Read from the
  -- file's first few boxes by the scan; 0 is what Maintenance -> Videos offers to fix
  -- (faststart.ts), which rewrites the file in place.
  faststart           INTEGER,
  -- Why the last rewrite left the file as it was (a camera track an optimised copy
  -- cannot keep, say). Maintenance -> Videos labels the video with it and "Optimise
  -- all" passes over it; cleared by a rewrite that works, or when the file changes.
  faststart_error     TEXT,
  -- A picture the app made FROM another one (a family-tree portrait cut from a
  -- group photo): the source item. The face scan skips these, or the crop would
  -- grow a second copy of the same face (migration 82).
  derived_from_item_id TEXT,
  -- The BACK of a scanned print (docs/back-sides-proposal.md, migration 84): a second
  -- image file beside the front, recorded here rather than catalogued as a photo of
  -- its own, so every grid, album, slideshow and scan sees one photo. Paired by the
  -- library's back-sides rule (settings_json.back_sides) or by hand; a file recorded
  -- here is never catalogued separately, rule or no rule. back_rotation is the back's
  -- own turn (user-owned, the scan never writes it); size/modified_at are change
  -- detection for its preview; back_text is "Written on the back", manual only.
  back_relative_path  TEXT,
  back_rotation       INTEGER NOT NULL DEFAULT 0,
  back_size           INTEGER,
  back_modified_at    TEXT,
  back_preview_storage_key TEXT,
  back_text           TEXT,
  -- A Live Photo's MOTION (docs/photo-sync-plan.md, phase 5; live-photos.ts, migration
  -- 90): the short .mov beside a still of the same name, recorded here rather than
  -- catalogued as a video of its own. size/modified_at are change detection (a pair
  -- on record is not probed again); duration is the clip's; web_key is an H.264
  -- copy in the thumbnail store when the clip is HEVC, which most browsers can't play.
  motion_relative_path TEXT,
  motion_size         INTEGER,
  motion_modified_at  TEXT,
  motion_duration     REAL,
  motion_web_key      TEXT,
  updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_gallery_taken_at ON gallery_details(taken_at);
-- Drives the duplicate scan's size-collision candidate query.
CREATE INDEX IF NOT EXISTS idx_gallery_size ON gallery_details(size);
-- Finds the other copies of a digest during the duplicate scan's grouping pass.
-- Partial: most photos are never hashed, because only a size collision earns a read.
CREATE INDEX IF NOT EXISTS idx_gallery_content_hash ON gallery_details(content_hash) WHERE content_hash IS NOT NULL;

-- The named place a photo's coordinates fall in, from the optional place names
-- database (docs/map-approach-proposal.md, phase 2; modules/maps/places). Only the
-- place's id is kept: its name is looked up in each viewer's own language. `lat`/
-- `lng` are the coordinates it was named from, so a moved pin reads as not named
-- yet rather than as the old place; `dataset` is the database build it came from,
-- so a rebuild re-names. place_id NULL = no place close enough (asked, and the
-- answer was none). Emptied when the database is removed: names go with it.
CREATE TABLE IF NOT EXISTS gallery_places (
  item_id     TEXT PRIMARY KEY REFERENCES library_items(id) ON DELETE CASCADE,
  place_id    INTEGER,
  distance_km REAL,
  lat         REAL NOT NULL,
  lng         REAL NOT NULL,
  dataset     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gallery_places_place ON gallery_places(place_id) WHERE place_id IS NOT NULL;

-- Places the household pins photos to again and again — home, the dacha — so
-- setting a location is one click instead of an address typed each time
-- (gallery/saved-places.ts). ONE list for the whole house, offered to whoever may
-- edit photos in a gallery library. `source` 'home' is the row copied once from
-- the Home location setting (dashboard/home-location.ts); its name stays '' until
-- someone renames it, and the page says "Home" in the reader's language.
-- `use_count` orders the chips: the places used most come first. No FK on
-- created_by, like activity_logs: a deleted account leaves its places behind.
CREATE TABLE IF NOT EXISTS gallery_saved_places (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  lat          REAL NOT NULL,
  lng          REAL NOT NULL,
  source       TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'home')),
  use_count    INTEGER NOT NULL DEFAULT 0,
  last_used_at TEXT,
  created_by   TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- The last few points each person pinned photos to by hand, offered after the
-- saved places. Their own, unlike the list above. `label` is what the search
-- called the point, NULL for one picked on the map. Coordinates are rounded to
-- five decimals (about a metre) so the same spot is one row.
CREATE TABLE IF NOT EXISTS gallery_recent_places (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lat     REAL NOT NULL,
  lng     REAL NOT NULL,
  label   TEXT,
  used_at TEXT NOT NULL,
  PRIMARY KEY (user_id, lat, lng)
);

-- People in photos. A `gallery_people` row is a named person (e.g. "Mum") that spans
-- every gallery library (people are global, like book contributors). It doubles as
-- the auto-grouping "cluster": `centroid` (a mean face embedding) is filled by the
-- optional face-recognition pass; manual whole-photo tagging leaves it NULL.
-- `linked_person_id` is a future bridge to the global `people` table (unused today).
CREATE TABLE IF NOT EXISTS gallery_people (
  id               TEXT PRIMARY KEY,
  name             TEXT NOT NULL,
  linked_person_id TEXT REFERENCES people(id) ON DELETE SET NULL,
  cover_face_id    TEXT,                          -- chosen representative face (Phase 2)
  -- An explicit "use this photo" pick, same shape as gallery_albums/gallery_slideshows
  -- .cover_item_id. Takes priority over cover_face_id and the most-recent-photo
  -- fallback when set; NULL leaves the cover fully automatic.
  cover_item_id    TEXT REFERENCES library_items(id) ON DELETE SET NULL,
  hidden           INTEGER NOT NULL DEFAULT 0,    -- hide a noisy auto-cluster from the People list
  curated          INTEGER NOT NULL DEFAULT 0,    -- user-shaped (a merge target): anchors reclustering like a name does
  face_count       INTEGER NOT NULL DEFAULT 0,    -- distinct accessible items; recomputed on change
  centroid         BLOB,                          -- mean embedding for fast auto-assign (Phase 2)
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- A member's own name for a person, seen by nobody else (docs/personal-faces-plan.md,
-- decision 7): "Mom" for the family's "Anna", or "Alex from work" for a person with no
-- family name. What a viewer sees is theirs, else the family name (gallery_people.name);
-- every read goes through gallery_person_name() (people-names.ts).
CREATE TABLE IF NOT EXISTS gallery_person_private_names (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  person_id  TEXT NOT NULL REFERENCES gallery_people(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (user_id, person_id)
);
CREATE INDEX IF NOT EXISTS idx_gallery_person_private_names_person ON gallery_person_private_names(person_id);

-- Gallery albums: hand-curated photo sets spanning every gallery library (the
-- everyday organization tool; Collections stay the cross-user presentation
-- feature). Viewable by every member — items are filtered per viewer's library
-- access on read — and editable by the creator + admins. sort_mode 'taken_at'
-- shows members chronologically; 'manual' uses position (append order today;
-- REAL so a future drag-reorder can insert between neighbors).
CREATE TABLE IF NOT EXISTS gallery_albums (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  description   TEXT,
  cover_item_id TEXT REFERENCES library_items(id) ON DELETE SET NULL,
  sort_mode     TEXT NOT NULL DEFAULT 'taken_at' CHECK (sort_mode IN ('taken_at', 'manual')),
  created_by    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS gallery_album_items (
  album_id TEXT NOT NULL REFERENCES gallery_albums(id) ON DELETE CASCADE,
  item_id  TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  position REAL NOT NULL,
  added_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (album_id, item_id)
);

CREATE INDEX IF NOT EXISTS idx_gallery_album_items_item ON gallery_album_items (item_id);

-- Gallery slideshows: an ordered photo set PLUS presentation settings (see
-- docs/gallery-slideshows-proposal.md). Distinct from albums — an album ORGANIZES,
-- a slideshow PRESENTS (order + transition + timing). Same access model as albums:
-- viewable by every member (items access-filtered per viewer on read), editable by
-- creator + admins. Spans all gallery libraries.
--
-- `source_kind`/`source_ref` record where a slideshow came from so a customized
-- Memory remembers its origin (used from Phase 3). `music_track_id` (Phase 2) and
-- the render_* columns + `gallery_music_tracks` (Phase 4, MP4 export) are declared
-- now so later phases add no migration; Phase 1 leaves them at their defaults.
CREATE TABLE IF NOT EXISTS gallery_music_tracks (
  id               TEXT PRIMARY KEY,
  title            TEXT NOT NULL,
  artist           TEXT,
  builtin          INTEGER NOT NULL DEFAULT 0,   -- 1 = shipped starter track (undeletable)
  storage_key      TEXT NOT NULL,                -- '' once the track is a library item
  duration_seconds REAL,
  uploaded_by      TEXT REFERENCES users(id) ON DELETE SET NULL,  -- NULL for builtin
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  -- The audio asset in the Made in the app library that IS this track, once a
  -- house library exists (docs/app-storage-plan.md, phase 3). Deleting the asset
  -- deletes the track; slideshows pointing at it go silent via their own FK.
  item_id          TEXT REFERENCES library_items(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS gallery_slideshows (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  source_kind    TEXT NOT NULL DEFAULT 'manual' CHECK (source_kind IN ('manual', 'memory', 'album')),
  source_ref     TEXT,
  music_track_id TEXT REFERENCES gallery_music_tracks(id) ON DELETE SET NULL,
  transition     TEXT NOT NULL DEFAULT 'crossfade'
                   CHECK (transition IN ('none', 'crossfade', 'fade', 'slide', 'kenburns', 'dipblack', 'random')),
  slide_seconds  REAL NOT NULL DEFAULT 4,
  -- Cross-fade length in seconds (0.5–5, route-validated); drives both the live
  -- player's playback animations and the rendered movie's xfade duration.
  transition_seconds REAL NOT NULL DEFAULT 2,
  -- The opening title card of the rendered movie (slideshow-title-card.ts). Defaults
  -- reproduce the card every earlier render made: the slideshow's name over black for
  -- three seconds, with a photo-count subline.
  title_enabled  INTEGER NOT NULL DEFAULT 1,       -- 0 = open straight on the first photo
  title_text     TEXT,                             -- NULL = use the slideshow's name
  title_subtitle_mode TEXT NOT NULL DEFAULT 'count'
                   CHECK (title_subtitle_mode IN ('count', 'custom', 'none')),
  title_subtitle TEXT,                             -- the line shown when mode = 'custom'
  title_seconds  REAL NOT NULL DEFAULT 3,          -- how long the card holds the screen
  -- What the words sit on. 'photo'/'blur' use title_photo_item_id (or the first slide
  -- when it is NULL or no longer a member); 'collage' tiles a spread of the slideshow's
  -- own photos. Anything but 'black' is darkened behind the text so it stays readable.
  title_background TEXT NOT NULL DEFAULT 'black'
                   CHECK (title_background IN ('black', 'photo', 'blur', 'collage')),
  title_photo_item_id TEXT REFERENCES library_items(id) ON DELETE SET NULL,
  -- Lettering: which bundled face the card's text is set in, and how large
  -- (slideshow-title-card.ts CARD_FONTS/CARD_SIZES). The defaults reproduce the
  -- card every pre-3.26 movie rendered: DejaVu Sans at today's size.
  card_font      TEXT NOT NULL DEFAULT 'classic'
                   CHECK (card_font IN ('classic', 'serif', 'bold', 'script', 'typewriter')),
  card_size      TEXT NOT NULL DEFAULT 'medium'
                   CHECK (card_size IN ('small', 'medium', 'large')),
  -- The closing card: an end title over black or the slideshow's own photos, with
  -- up to six lines of credits (closing_lines, newline-separated) and the music
  -- fading out underneath it. OFF by default — a movie ends as it always did
  -- until someone turns it on. closing_text NULL = "The End".
  closing_enabled INTEGER NOT NULL DEFAULT 0,
  closing_text   TEXT,
  closing_lines  TEXT,
  closing_seconds REAL NOT NULL DEFAULT 5,
  closing_background TEXT NOT NULL DEFAULT 'black'
                   CHECK (closing_background IN ('black', 'photo', 'blur', 'collage')),
  closing_photo_item_id TEXT REFERENCES library_items(id) ON DELETE SET NULL,
  -- The post-credit clip: a gallery VIDEO (any the picker can access, not just a
  -- member) that plays LAST, after the closing card — the stinger after a film's
  -- credits. Same 20s cap as member videos; the render skips a clip it can't reach
  -- rather than failing. (A clip before the title card was offered until 3.42.0
  -- and dropped: nobody wanted a movie that opens on one.)
  outro_item_id  TEXT REFERENCES library_items(id) ON DELETE SET NULL,
  -- The clip's own sound (on by default): the clip's audio plays and the music
  -- pauses underneath it, resuming where it left off. A clip whose file has no
  -- audio stream simply keeps the music running.
  outro_sound    INTEGER NOT NULL DEFAULT 1,
  -- The list-card / detail-header cover. NULL falls back to the first slide in
  -- presentation order that has one — same "explicit pick, else first" shape as
  -- gallery_albums.cover_item_id.
  cover_item_id  TEXT REFERENCES library_items(id) ON DELETE SET NULL,
  -- Render state of the LATEST MP4 export (Phase 4). 'draft' = never rendered.
  render_status  TEXT NOT NULL DEFAULT 'draft'
                   CHECK (render_status IN ('draft', 'queued', 'rendering', 'ready', 'failed')),
  -- 1 = a 'ready' movie predates the slideshow's current settings/content (an edit
  -- since the last render), so it stays visible + playable but is flagged out of date.
  render_stale   INTEGER NOT NULL DEFAULT 0,
  render_job_id  TEXT REFERENCES jobs(id) ON DELETE SET NULL,
  output_storage_key TEXT,
  output_bytes   INTEGER,
  rendered_at    TEXT,
  render_error   TEXT,
  -- Saving the movie into a gallery library, chosen PER SLIDESHOW (3.43.0; before that
  -- one server-wide default library took every render, which nobody opted into).
  --
  -- movie_target_library_id NULL = don't save, which is the default for a new slideshow.
  -- movie_on_conflict is the answer given when the target name was already taken, kept so
  -- a re-render never has to ask again — and a background render could not ask anyway.
  -- movie_file_stem is set only by Rename (NULL = follow the slideshow's own name).
  -- movie_save_error carries why the last save failed (a read-only mount, a name taken by
  -- someone else's video) so the editor can say so; NULL when the last save was fine.
  movie_target_library_id TEXT REFERENCES libraries(id) ON DELETE SET NULL,
  movie_on_conflict   TEXT NOT NULL DEFAULT 'keep_both'
                        CHECK (movie_on_conflict IN ('overwrite', 'keep_both')),
  movie_file_stem     TEXT,
  movie_save_error    TEXT,
  -- Where the LATEST successful render actually landed as a gallery video item. The path
  -- follows the slideshow's CURRENT name unless movie_file_stem overrides it: the same
  -- name overwrites the same file/item on re-render (no duplicates); after a rename the
  -- movie saves under the new name and the old file/item are retired (see
  -- saveMovieToLibrary). All NULL until a render is saved to a library. movie_item_id is
  -- SET NULL if that item is later removed.
  movie_library_id    TEXT REFERENCES libraries(id) ON DELETE SET NULL,
  movie_relative_path TEXT,
  movie_item_id       TEXT REFERENCES library_items(id) ON DELETE SET NULL,
  created_by     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Ordered membership. Mirrors gallery_album_items (position REAL lets a drag-reorder
-- insert between neighbors); `dwell_seconds` overrides the slideshow default for one
-- slide (NULL = use gallery_slideshows.slide_seconds).
CREATE TABLE IF NOT EXISTS gallery_slideshow_items (
  slideshow_id  TEXT NOT NULL REFERENCES gallery_slideshows(id) ON DELETE CASCADE,
  item_id       TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  position      REAL NOT NULL,
  dwell_seconds REAL,
  added_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (slideshow_id, item_id)
);

CREATE INDEX IF NOT EXISTS idx_gallery_slideshow_items_item ON gallery_slideshow_items (item_id);

-- One appearance of a person in one asset. A manual whole-photo tag is a row with a
-- NULL box (box_* / det_score / embedding all NULL, source 'manual'); an
-- auto-detected face fills the normalised [0,1] box + embedding (source 'scan'). The
-- two share this table so the manual-first feature and the optional ML pass are one
-- data model. `assignment` tracks how a face reached its person: a confirmed manual
-- tag, an auto guess, a user-confirmed/-rejected suggestion.
CREATE TABLE IF NOT EXISTS gallery_faces (
  id                TEXT PRIMARY KEY,
  item_id           TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  person_id         TEXT REFERENCES gallery_people(id) ON DELETE SET NULL,
  box_x             REAL,                          -- normalised [0,1]; NULL = whole-photo tag
  box_y             REAL,
  box_w             REAL,
  box_h             REAL,
  det_score         REAL,
  embedding         BLOB,                          -- face descriptor (Phase 2)
  embedding_model   TEXT,                          -- tag for invalidation when the model changes
  assignment        TEXT NOT NULL DEFAULT 'confirmed'
                      CHECK (assignment IN ('auto', 'suggested', 'confirmed', 'rejected')),
  source            TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'scan')),
  thumb_storage_key TEXT,                          -- cropped face thumbnail (Phase 2); NULL = use item cover
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ── Dismissals: "not the same, stop showing me this" ──────────────────────────
--
-- The four tables below outlived the caches they were built beside. Those held one
-- install-wide scan and were rebuilt whole every time; a duplicate cleanup keeps its
-- own snapshot instead (duplicate_job_*), and the caches are gone. Dismissals could
-- not go with them: a decision that two things are NOT duplicates has to outlive the
-- scan that proposed them, or every re-scan asks again. So a cleanup writes these,
-- and every scan consults them before it groups anything.

-- "Leave this one alone." Ordered, unlike the equal-contents dismissals: dismissing
-- "A is already inside B" says nothing about whether B is inside A.
CREATE TABLE IF NOT EXISTS gallery_duplicate_contained_ignores (
  library_id         TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  folder_path        TEXT NOT NULL,
  target_library_id  TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  target_folder_path TEXT NOT NULL,
  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (library_id, folder_path, target_library_id, target_folder_path)
);

-- "These two just share some photos — stop pairing them." A pair, like the
-- equal-contents dismissals: the overlap is symmetric and the decision has to
-- survive a rebuild. Side A is the lexically smaller (library, path).
CREATE TABLE IF NOT EXISTS gallery_duplicate_folder_overlap_ignores (
  library_a  TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  path_a     TEXT NOT NULL,
  library_b  TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  path_b     TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (library_a, path_a, library_b, path_b)
);

-- "These two folders are not duplicates", as a pair, for the same reason the
-- item-level dismissals are pairs: the decision has to survive a rebuild that
-- regroups the set. The lexically smaller (library, path) is always side A.
CREATE TABLE IF NOT EXISTS gallery_duplicate_folder_ignores (
  library_a  TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  path_a     TEXT NOT NULL,
  library_b  TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  path_b     TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (library_a, path_a, library_b, path_b)
);

-- "These two are not duplicates." Stored as an EDGE rather than against a group id
-- so the decision survives a rebuild: when a third copy appears and regrouping
-- changes the member set, the dismissed pair still refuses to link. `item_a` is
-- always the lexically smaller id, so a pair has exactly one row.
CREATE TABLE IF NOT EXISTS gallery_duplicate_ignores (
  item_a     TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  item_b     TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (item_a, item_b)
);

-- ── Duplicate cleanup JOBS (duplicates/jobs.ts) ─────────────────────────────
--
-- Everything above this line is a CACHE over the last scan: rebuilt from scratch by
-- every rebuild, pruned by every deletion, and identified by ids that do not survive
-- either. That is fine for a page you open, act on, and leave.
--
-- A cleanup job is the opposite: a piece of work someone owns, puts down, and comes
-- back to days later. So a job takes its own SNAPSHOT of what a scan found and never
-- references the cache's ids — a job pointing at them would be emptied by the next
-- rebuild, including one pressed on the older duplicate pages, which stay available.
-- See docs/duplicate-detection.md.

CREATE TABLE IF NOT EXISTS duplicate_jobs (
  id                 TEXT PRIMARY KEY,
  -- Whose job it is. Only the owner may change or act on it; an admin may cancel,
  -- delete or hand it over. Deliberately not ON DELETE CASCADE: a deleted user's
  -- cleanup history is still an audit record of files that left the library.
  owner_user_id      TEXT NOT NULL REFERENCES users(id),
  status             TEXT NOT NULL DEFAULT 'draft'
                     CHECK (status IN ('draft', 'scanning', 'review', 'processing',
                                       'paused', 'completed', 'failed', 'cancelled')),
  -- What the wizard asked for. Locked once scanning starts; changing either means a
  -- new scan, because the snapshot below was taken under them.
  -- Folders OR files, never both. They are different jobs of work: clearing whole
  -- folders is a few decisions about a lot of photos, and going through single
  -- copies is a lot of decisions about a few. Mixing them produced one list nobody
  -- could work through in a sitting, and every folder cleared re-ordered the file
  -- half underneath it.
  duplicate_type     TEXT NOT NULL DEFAULT 'folders' CHECK (duplicate_type IN ('folders', 'files')),
  media_type         TEXT NOT NULL DEFAULT 'both' CHECK (media_type IN ('photo', 'video', 'both')),
  -- Set for a Photo Inbox check (docs/photo-inbox-proposal.md, phase 2): a 'files'
  -- job whose only candidates are this library's photos, with twins looked for in
  -- the job's other libraries and the outside copy kept by default. The API reads
  -- it back as duplicateType 'inbox'; the CHECK above is left alone on purpose,
  -- since widening it means rebuilding the table.
  inbox_library_id   TEXT REFERENCES libraries(id) ON DELETE SET NULL,
  -- Which wizard step to reopen on, for a draft put down mid-way.
  current_step       INTEGER NOT NULL DEFAULT 1,
  scan_progress      INTEGER NOT NULL DEFAULT 0,
  -- Why a scan failed, or why the job was cancelled — shown on the job card.
  status_detail      TEXT,
  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_activity_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  scan_started_at    TEXT,
  scan_completed_at  TEXT,
  completed_at       TEXT
);

-- One active job at a time, enforced by the database rather than by a check that
-- races two browser tabs. Completed, failed, cancelled and deleted jobs are not
-- active, so they fall out of the index and never block a new one.
-- One active cleanup per person and one active check per Photo Inbox, checked when a
-- job is created (jobs.ts). Until 2026-12-11 a partial unique index allowed one active
-- job per server; migration 099 drops it.

CREATE INDEX IF NOT EXISTS idx_duplicate_jobs_owner ON duplicate_jobs(owner_user_id);

-- The libraries the job compares, with what they WERE when it was created. The
-- snapshots matter: a library turned external mid-job must not silently start
-- offering its files for deletion, and one turned internal must not start offering
-- them either — the job was reviewed under the old answer. Section 8 revalidation
-- compares these against the library as it stands and refuses on a change.
CREATE TABLE IF NOT EXISTS duplicate_job_libraries (
  job_id                TEXT NOT NULL REFERENCES duplicate_jobs(id) ON DELETE CASCADE,
  library_id            TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  included              INTEGER NOT NULL DEFAULT 1 CHECK (included IN (0, 1)),
  library_type_snapshot TEXT NOT NULL,   -- 'managed' | 'external', from policy_json
  protected_snapshot    INTEGER NOT NULL CHECK (protected_snapshot IN (0, 1)),
  PRIMARY KEY (job_id, library_id)
);

-- One duplicate group or folder answer, as the job saw it. No foreign key into the
-- cache tables: their ids are regenerated by every rebuild.
CREATE TABLE IF NOT EXISTS duplicate_job_results (
  id                TEXT PRIMARY KEY,
  job_id            TEXT NOT NULL REFERENCES duplicate_jobs(id) ON DELETE CASCADE,
  result_type       TEXT NOT NULL CHECK (result_type IN ('photo_set', 'folder_set', 'contained', 'overlap')),
  status            TEXT NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active', 'resolved', 'protected', 'error')),
  review_status     TEXT NOT NULL DEFAULT 'unreviewed'
                    CHECK (review_status IN ('unreviewed', 'reviewed', 'skipped')),
  reclaimable_bytes INTEGER NOT NULL DEFAULT 0,
  -- Why the keeper won, pre-rendered when the snapshot was taken.
  keeper_reason     TEXT,
  -- HOW SURE the result is, on two separate axes. Folding them into one label would
  -- lose the case that matters: a byte-identical set is certain about the match and
  -- can still be a coin toss about which copy to keep.
  --
  -- match_confidence — is this the same picture? 'certain' means identical bytes, which
  -- every folder answer also rests on. 'likely' and 'unsure' only ever appear on a
  -- near-identical set, graded when the snapshot is taken from how far apart the
  -- fingerprints are and whether the other evidence agrees.
  match_confidence  TEXT NOT NULL DEFAULT 'certain'
                    CHECK (match_confidence IN ('certain', 'likely', 'unsure')),
  -- keeper_rank — WHICH criterion settled which copy survives, as its index in
  -- KEEPER_CRITERIA: 0 is the first and strongest, -1 means nothing separated them and
  -- the stable tiebreak decided. The ladder is ordered rather than weighted, so the
  -- rank is the confidence; storing it saves the page re-deriving it from prose.
  keeper_rank       INTEGER NOT NULL DEFAULT -1,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_duplicate_job_results_job ON duplicate_job_results(job_id, result_type, status);

-- The FOLDERS a folder-shaped result is about. A folder has no row of its own
-- anywhere in the app — it exists only as a prefix of library_items.folder_path — so
-- a result that is about folders has to name them somewhere, and a file's directory
-- is not enough: the folder "Trip" holds "Trip/a/one.jpg", whose directory is
-- "Trip/a".
--
-- This is also where the recurring "copies sit in '.'" defect is fixed. The old
-- contained-folder cache had ONE target column, so a folder whose copies are
-- scattered over four other folders had no truthful single value and fell back to
-- the library root, which the card could only render as "everything in this library".
-- Here the covering side is a SET: one 'delete' row for the folder being cleared out
-- and one 'keep' row per folder that actually holds copies. The sentence the card
-- says is a list because the data is a list.
--
-- Empty for a photo set, whose subject is files rather than folders.
CREATE TABLE IF NOT EXISTS duplicate_job_result_folders (
  id          TEXT PRIMARY KEY,
  job_id      TEXT NOT NULL REFERENCES duplicate_jobs(id) ON DELETE CASCADE,
  result_id   TEXT NOT NULL REFERENCES duplicate_job_results(id) ON DELETE CASCADE,
  library_id  TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  folder_path TEXT NOT NULL,
  role        TEXT NOT NULL CHECK (role IN ('keep', 'delete', 'protected')),
  -- What the folder held when the snapshot was taken, for the card's counts.
  item_count  INTEGER NOT NULL DEFAULT 0,
  bytes       INTEGER NOT NULL DEFAULT 0,
  UNIQUE (result_id, library_id, folder_path)
);

CREATE INDEX IF NOT EXISTS idx_duplicate_job_result_folders_result
  ON duplicate_job_result_folders(result_id, role);

-- The snapshot's file-level rows: what revalidation checks against, and where each
-- copy's fate is recorded.
--
-- `keeper_member_id` is the point of the table. Every doomed file names the copy that
-- survives it, so "where do the copies live?" is answered by the union of the keepers'
-- folders. The older contained-folder cache stored ONE target folder per row, which
-- cannot express copies scattered across several folders — the honest single answer
-- was then the library root, and the card said "everything in this library" and
-- "copies sit in '.'". That was re-worded four times and fixed none of them; the shape
-- was what was wrong.
CREATE TABLE IF NOT EXISTS duplicate_job_result_members (
  id               TEXT PRIMARY KEY,
  job_id           TEXT NOT NULL REFERENCES duplicate_jobs(id) ON DELETE CASCADE,
  result_id        TEXT NOT NULL REFERENCES duplicate_job_results(id) ON DELETE CASCADE,
  -- Which folder of the result this file belongs to, when the result is about
  -- folders. NULL on a photo set, whose members are loose files.
  folder_id        TEXT REFERENCES duplicate_job_result_folders(id) ON DELETE CASCADE,
  -- The item as it was at scan time. Nullable and ON DELETE SET NULL: the photo may
  -- be gone by the time anyone comes back, and the snapshot still has to describe
  -- what it was in order to say so.
  item_id          TEXT REFERENCES library_items(id) ON DELETE SET NULL,
  library_id       TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  path             TEXT NOT NULL,
  size_snapshot    INTEGER,
  mtime_snapshot   TEXT,
  content_hash     TEXT,
  -- Perceptual distance from the keeper, in bits of 64. Always 0 for a byte-identical
  -- set — the copies ARE the same file — and 1..NEAR_IDENTICAL_DISTANCE for a
  -- near-identical one. This is what separates the two tiers in the snapshot: a
  -- result whose members are all at 0 is certain, and anything above it is a
  -- judgement call the page has to present as one.
  distance         INTEGER NOT NULL DEFAULT 0,
  role             TEXT NOT NULL CHECK (role IN ('keep', 'delete', 'protected')),
  status           TEXT NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending', 'deleted', 'skipped', 'missing', 'modified', 'error')),
  -- On a 'delete' row: the member whose copy survives it. NULL on keep/protected rows.
  keeper_member_id TEXT REFERENCES duplicate_job_result_members(id) ON DELETE SET NULL,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_duplicate_job_members_result ON duplicate_job_result_members(result_id, role);
CREATE INDEX IF NOT EXISTS idx_duplicate_job_members_job ON duplicate_job_result_members(job_id, status);

-- The job's own keep/clear instructions, seeded by copying the global ones at
-- creation. From then on they are the job's: editing them never writes back to the
-- set the older pages use, so the two can't disagree about what "keep here" means.
--
-- No inherited_from or locked columns. Inheritance is the most-specific covering
-- folder winning, and locking is the library's protection flag — both derived at read
-- time, so neither can drift from the data it describes.
CREATE TABLE IF NOT EXISTS duplicate_job_folder_preferences (
  job_id      TEXT NOT NULL REFERENCES duplicate_jobs(id) ON DELETE CASCADE,
  library_id  TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  folder_path TEXT NOT NULL,
  preference  TEXT NOT NULL CHECK (preference IN ('keep', 'clear')),
  updated_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (job_id, library_id, folder_path)
);

-- What was done, in order. logActivity() records the install-wide audit trail; this is
-- the job's own history, so "what happened in this cleanup" survives without reading
-- the whole activity log.
CREATE TABLE IF NOT EXISTS duplicate_job_actions (
  id          TEXT PRIMARY KEY,
  job_id      TEXT NOT NULL REFERENCES duplicate_jobs(id) ON DELETE CASCADE,
  user_id     TEXT REFERENCES users(id) ON DELETE SET NULL,
  action      TEXT NOT NULL,
  target_type TEXT,
  target_id   TEXT,
  status      TEXT NOT NULL DEFAULT 'ok',
  details     TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_duplicate_job_actions_job ON duplicate_job_actions(job_id, created_at);

CREATE TABLE IF NOT EXISTS duplicate_job_errors (
  id          TEXT PRIMARY KEY,
  job_id      TEXT NOT NULL REFERENCES duplicate_jobs(id) ON DELETE CASCADE,
  target_type TEXT,
  target_id   TEXT,
  error_code  TEXT NOT NULL,
  message     TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  resolved_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_duplicate_job_errors_job ON duplicate_job_errors(job_id, resolved_at);

-- Custom scan rules: a path-scoped override of the default scanner for specific
-- folders in a library. An enabled rule owns
-- and scans its folders with its own layout pattern; the default scanner skips
-- them. Items it catalogs carry library_items.scan_rule_id = the rule's id.
CREATE TABLE IF NOT EXISTS library_scan_rules (
  id          TEXT PRIMARY KEY,
  library_id  TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  enabled     INTEGER NOT NULL DEFAULT 1,   -- 0 = disabled; the default scanner owns its scope
  preset      TEXT,                          -- optional preset id the pattern came from (UI label)
  -- The ordered layouts (patterns, see scan-rule-pattern.ts) tried in turn; the first
  -- that fits a book key wins. Added by migration 64, which also carried the old
  -- single `pattern` column into it; migration 65 dropped that column.
  layouts_json    TEXT NOT NULL DEFAULT '[]',
  last_scanned_at TEXT,                      -- set when a scan covered this rule
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Folders a rule owns, relative to the library source. A folder belongs to at most
-- one rule (UNIQUE per library), so path specificity alone resolves ownership.
CREATE TABLE IF NOT EXISTS library_scan_rule_paths (
  rule_id        TEXT NOT NULL REFERENCES library_scan_rules(id) ON DELETE CASCADE,
  library_id     TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  relative_path  TEXT NOT NULL,
  PRIMARY KEY (rule_id, relative_path),
  UNIQUE (library_id, relative_path)
);

CREATE INDEX IF NOT EXISTS idx_scan_rules_library      ON library_scan_rules(library_id);
CREATE INDEX IF NOT EXISTS idx_scan_rule_paths_library ON library_scan_rule_paths(library_id);

-- Folder locks: an admin's "nothing under here may be deleted from the app".
-- A folder has no row of its own — it exists only as a prefix of
-- library_items.folder_path — so a lock names (library, path) the way scan-rule
-- paths and job folder preferences do. A lock covers its whole subtree. Locking
-- "" (the whole library) is the library policy's job (allowDelete/external), not
-- a row here. Deletion only: uploads, scans and metadata edits inside a locked
-- folder are unaffected. Enforced inside trashBook(), beside libraryAllowsDelete.
CREATE TABLE IF NOT EXISTS library_folder_locks (
  library_id  TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  folder_path TEXT NOT NULL,
  locked_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
  locked_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (library_id, folder_path)
);

-- ════════════════════════════════════════════════════════════════════════════
--  People, series, categories, tags  (all global / cross-library)
-- ════════════════════════════════════════════════════════════════════════════

-- Contributors of every kind — authors, narrators, editors, artists,
-- photographers. Global: the same person can appear across libraries/types.
CREATE TABLE IF NOT EXISTS people (
  id                TEXT PRIMARY KEY,
  name              TEXT NOT NULL UNIQUE COLLATE NOCASE,
  sort_name         TEXT,
  bio               TEXT,
  website           TEXT,
  location          TEXT,
  -- Life facts: the short line that sits above the biography. Dates follow the
  -- same partial-date convention as family_tree_persons ('YYYY' | 'YYYY-MM' |
  -- 'YYYY-MM-DD') — a contributor's dates are as often a bare year as a full
  -- date, and lexicographic order stays chronological either way.
  birth_date        TEXT,
  death_date        TEXT,
  -- Country of origin, and the one-line "English writer and humorist". Both are
  -- free text rather than codes: country of origin for a 19th-century author is
  -- a genuinely contested answer (Russian Empire, Austria-Hungary) and a picker
  -- would force a wrong one.
  country           TEXT,
  occupation        TEXT,
  image_storage_key TEXT,
  openlibrary_id    TEXT,
  -- The page the facts above were read from, for the source link beside them.
  wikipedia_url     TEXT,
  enriched_at       TEXT,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS item_people (
  item_id    TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  person_id  TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  role       TEXT NOT NULL DEFAULT 'author'
               CHECK (role IN ('author', 'narrator', 'editor', 'artist', 'photographer', 'contributor')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (item_id, person_id, role)
);

-- Variant-name → canonical-name merges; the scanner resolves names through this
-- before creating/looking up people, so merges survive rescans.
CREATE TABLE IF NOT EXISTS person_aliases (
  id             TEXT PRIMARY KEY,
  alias          TEXT NOT NULL UNIQUE COLLATE NOCASE,
  canonical_name TEXT NOT NULL,
  created_by     TEXT REFERENCES users(id),
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- A book series belongs to one library (unlike people, which are global). Item
-- membership + ordering live in series_items.
CREATE TABLE IF NOT EXISTS series (
  id                TEXT PRIMARY KEY,
  library_id        TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  name              TEXT NOT NULL,
  sort_name         TEXT,
  description       TEXT,
  cover_storage_key TEXT,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (library_id, name COLLATE NOCASE)
);

CREATE TABLE IF NOT EXISTS series_items (
  series_id  TEXT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  item_id    TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  position   REAL,                         -- decimals allowed (2.5 = novella)
  source     TEXT NOT NULL DEFAULT 'scan' CHECK (source IN ('scan', 'manual')),
  PRIMARY KEY (series_id, item_id)
);

-- A "work" groups library_items that are the SAME book in different editions:
-- two ebook printings/translations, two narrator recordings, or the audiobook +
-- ebook of one title. Works are GLOBAL (cross-library, cross-type) like people.
-- The work holds no descriptive metadata of its own — every display resolves
-- through a member edition, leaving room to add a canonical title/cover here
-- later. A work is meaningful only with >= 2 members; app code deletes an emptied one.
CREATE TABLE IF NOT EXISTS works (
  id         TEXT PRIMARY KEY,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Edition membership. An item belongs to at most one work (item_id is UNIQUE).
-- `is_primary` is a per-(work, media-type) PREFERENCE, not a load-bearing pointer:
-- the catalog DERIVES each work's browse representative as the preferred-then-
-- lowest-id surviving edition of a type, so deleting/unlinking a primary can never
-- strand its siblings. Both ids carry real FKs (not polymorphic, unlike taggables/
-- collection_items) — a deleted item or work cascades its membership away.
CREATE TABLE IF NOT EXISTS work_items (
  work_id    TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  item_id    TEXT NOT NULL UNIQUE REFERENCES library_items(id) ON DELETE CASCADE,
  is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
  added_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (work_id, item_id)
);

-- Fixed navigation taxonomy. `parent_id` allows an optional hierarchy.
CREATE TABLE IF NOT EXISTS categories (
  id                TEXT PRIMARY KEY,
  key               TEXT NOT NULL UNIQUE,
  name              TEXT NOT NULL,
  slug              TEXT,
  parent_id         TEXT REFERENCES categories(id) ON DELETE SET NULL,
  sort_order        INTEGER NOT NULL DEFAULT 0,
  icon              TEXT,
  image_storage_key TEXT
);

-- keyword → category map the scanner uses to assign categories.
CREATE TABLE IF NOT EXISTS category_aliases (
  id          TEXT PRIMARY KEY,
  keyword     TEXT NOT NULL UNIQUE,
  category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  priority    INTEGER NOT NULL DEFAULT 0
);

-- Many-to-many: an item may hold several categories; one is primary. `source`
-- records who set it so manual choices survive rescans.
CREATE TABLE IF NOT EXISTS item_categories (
  item_id     TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  is_primary  INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
  source      TEXT NOT NULL DEFAULT 'scan' CHECK (source IN ('scan', 'manual', 'metadata', 'ai')),
  PRIMARY KEY (item_id, category_id)
);

CREATE TABLE IF NOT EXISTS tags (
  id           TEXT PRIMARY KEY,
  key          TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Polymorphic tag links — any entity type (library_item, person, series, …).
CREATE TABLE IF NOT EXISTS taggables (
  tag_id      TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,               -- 'library_item' | 'person' | 'series' | …
  entity_id   TEXT NOT NULL,
  PRIMARY KEY (tag_id, entity_type, entity_id)
);

-- ════════════════════════════════════════════════════════════════════════════
--  Media files
-- ════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS audio_files (
  id               TEXT PRIMARY KEY,
  item_id          TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  relative_path    TEXT NOT NULL,
  mime_type        TEXT,
  track_number     INTEGER,
  title            TEXT,
  duration_seconds INTEGER,
  size             INTEGER,
  modified_at      TEXT,
  content_hash     TEXT,
  status           TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'missing')),
  discovered_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  deleted_at       TEXT,
  UNIQUE (item_id, relative_path)
);

-- Embedded chapter markers parsed from within one audio file (m4b/MP4 chapter
-- tracks, MP3 CHAP/CTOC). A file with no embedded chapters has no rows here.
CREATE TABLE IF NOT EXISTS audio_chapters (
  id            TEXT PRIMARY KEY,
  audio_file_id TEXT NOT NULL REFERENCES audio_files(id) ON DELETE CASCADE,
  ordinal       INTEGER NOT NULL,
  title         TEXT NOT NULL DEFAULT '',
  start_seconds REAL NOT NULL,
  end_seconds   REAL,
  UNIQUE (audio_file_id, ordinal)
);

-- Document files. `role` = 'content' (the ebook itself) or 'companion' (a PDF/
-- EPUB bundled alongside an audiobook). One table, two clearly-labelled roles.
CREATE TABLE IF NOT EXISTS document_files (
  id            TEXT PRIMARY KEY,
  item_id       TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  role          TEXT NOT NULL DEFAULT 'content' CHECK (role IN ('content', 'companion')),
  relative_path TEXT NOT NULL,
  format        TEXT NOT NULL,             -- 'epub' | 'pdf' | 'cbz' | 'mobi' | …
  mime_type     TEXT,
  size          INTEGER,
  status        TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'missing')),
  discovered_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  deleted_at    TEXT,
  UNIQUE (item_id, relative_path)
);

-- ════════════════════════════════════════════════════════════════════════════
--  Per-user progress & bookmarks
-- ════════════════════════════════════════════════════════════════════════════

-- Linear audiobook progress — one row per (user, item).
CREATE TABLE IF NOT EXISTS playback_progress (
  id               TEXT PRIMARY KEY,
  user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id          TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  current_file_id  TEXT REFERENCES audio_files(id) ON DELETE SET NULL,
  position_seconds INTEGER NOT NULL DEFAULT 0,
  duration_seconds INTEGER,
  percent_complete REAL,
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  completed_at     TEXT,
  UNIQUE (user_id, item_id)
);

-- Per-track progress for episodic items (radio shows, podcasts).
CREATE TABLE IF NOT EXISTS track_progress (
  id               TEXT PRIMARY KEY,
  user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id          TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  file_id          TEXT NOT NULL REFERENCES audio_files(id) ON DELETE CASCADE,
  position_seconds INTEGER NOT NULL DEFAULT 0,
  duration_seconds INTEGER,
  completed_at     TEXT,
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (user_id, file_id)
);

-- Ebook reading progress — anchored on (item, document). `location` holds an
-- EPUB CFI today; the column is named generically for other formats.
CREATE TABLE IF NOT EXISTS reading_progress (
  id               TEXT PRIMARY KEY,
  user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id          TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  document_id      TEXT NOT NULL REFERENCES document_files(id) ON DELETE CASCADE,
  location         TEXT NOT NULL,
  percent_complete REAL,
  label            TEXT,
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  completed_at     TEXT,
  UNIQUE (user_id, item_id, document_id)
);

CREATE TABLE IF NOT EXISTS audio_bookmarks (
  id                    TEXT PRIMARY KEY,
  user_id               TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id               TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  file_id               TEXT REFERENCES audio_files(id) ON DELETE SET NULL,
  position_seconds      INTEGER NOT NULL DEFAULT 0,
  item_position_seconds INTEGER,           -- absolute offset within the whole item
  label                 TEXT,
  note                  TEXT,
  created_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS reading_bookmarks (
  id               TEXT PRIMARY KEY,
  user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id          TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  document_id      TEXT NOT NULL REFERENCES document_files(id) ON DELETE CASCADE,
  location         TEXT NOT NULL,
  percent_complete REAL,
  label            TEXT,
  note             TEXT,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- One run of the bulk quote import — the file, when it was fed in, and how many
-- rows it brought. Kept so an import can be undone as the event it was ("delete
-- everything quotes-ru.json added") rather than one quote at a time.
--
-- Rows point at it with ON DELETE SET NULL: losing the record leaves its quotes
-- in place as ordinary imported ones, the same degrade-don't-cascade rule the
-- rest of this table follows. Deleting the QUOTES is a deliberate act, never a
-- side effect of tidying the record away.
CREATE TABLE IF NOT EXISTS quote_imports (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- What the admin picked, for recognising it later. Absent on an import made
  -- straight against the API.
  file_name   TEXT,
  quote_count INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_quote_imports_user ON quote_imports(user_id, datetime(created_at) DESC);

-- Quotes / highlights. A first-class entity, not just an in-book highlight: a
-- quote may be captured in the reader (item_id + document_id + cfi all set, with
-- an on-page highlight anchored by the cfi) OR brought in from outside the library
-- (all three NULL — just `text` plus a free-text source). FKs are ON DELETE SET
-- NULL (not CASCADE) so removing a book degrades its quotes to external ones rather
-- than deleting them; source_title/source_author are snapshotted at save time so
-- attribution survives that. Display prefers the live item when item_id is still set.
--
-- Famous quotes, family sayings, and reader highlights are all rows here: the
-- surfaces that show them (the Quotes page, the Quote of the day card, a family
-- tree profile) are filters over this one table, never separate stores.
CREATE TABLE IF NOT EXISTS quotes (
  id               TEXT PRIMARY KEY,
  user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id          TEXT REFERENCES library_items(id) ON DELETE SET NULL,
  document_id      TEXT REFERENCES document_files(id) ON DELETE SET NULL,
  cfi              TEXT,
  text             TEXT NOT NULL,
  note             TEXT,
  color            TEXT,
  source_title     TEXT,
  source_author    TEXT,
  percent_complete REAL,
  -- How the row got here, derived by the server rather than sent by the client.
  -- It is also what makes a bulk import reviewable afterwards: the Quotes page
  -- can list exactly what a JSON pack brought in.
  origin           TEXT NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual', 'reader', 'import')),
  -- A quote is its owner's alone until raised to 'family'. Every shared surface
  -- (Quote of the day, a person's profile) shows 'family' rows plus the viewer's
  -- own, so reading highlights never leak by simply existing.
  visibility       TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'family')),
  -- Member of the Quote-of-the-day pool. Imported packs opt in; highlights and
  -- hand-typed quotes stay out unless chosen, so the daily card is curated.
  in_rotation      INTEGER NOT NULL DEFAULT 0,
  -- BCP-47-ish short code ('en', 'ru'), NULL when unknown. The daily card prefers
  -- the reader's own UI language and falls back to the whole pool.
  language         TEXT,
  -- WHEN IT WAS SAID (not when it was saved) — partial ISO dates on the same
  -- convention as family_tree_persons.birth_date: 'YYYY' | 'YYYY-MM' | 'YYYY-MM-DD'.
  quote_date       TEXT,
  -- Free text: the circumstances it was said in.
  context          TEXT,
  -- WHO SAID IT, deliberately distinct from source_author (who wrote the source
  -- work). SET NULL plus the person_name snapshot, so deleting a family member
  -- leaves their quotes attributed rather than anonymous.
  family_tree_person_id TEXT REFERENCES family_tree_persons(id) ON DELETE SET NULL,
  person_name      TEXT,
  -- Which run of the bulk import brought this row in, so one pack can be undone
  -- without touching another. NULL for everything typed or highlighted by hand.
  import_id        TEXT REFERENCES quote_imports(id) ON DELETE SET NULL,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Likes — per-user liked items, one row per (user, item). The table name is
-- historical: this shipped as "My List", was renamed to Favorites, and is now
-- Likes. Renaming the table would need a migration; the product word is Likes.
CREATE TABLE IF NOT EXISTS item_saves (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id    TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  note       TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (user_id, item_id)
);

-- ════════════════════════════════════════════════════════════════════════════
--  Family sharing — "Send to"
-- ════════════════════════════════════════════════════════════════════════════

-- One family member pointing another at something: a pointer plus a line of
-- text, never a copy of the file. The subject is polymorphic over the resolver
-- in modules/social/subjects.ts (audiobook | ebook | gallery | family_tree_person).
--
-- Sender is SET NULL with a `from_name` snapshot rather than CASCADE: a removed
-- account should not silently erase what it sent, the same bargain `quotes`
-- makes with source_title/source_author. Recipient IS cascade — a recommendation
-- addressed to nobody has no meaning.
--
-- UNIQUE(from, to, entity) makes re-sending idempotent: sending the same book to
-- the same person twice updates the message and lifts it back to 'new' rather
-- than stacking duplicate cards in their inbox.
CREATE TABLE IF NOT EXISTS recommendations (
  id            TEXT PRIMARY KEY,
  from_user_id  TEXT REFERENCES users(id) ON DELETE SET NULL,
  to_user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entity_type   TEXT NOT NULL,
  entity_id     TEXT NOT NULL,
  message       TEXT,
  -- 'new' until the recipient acts. 'saved' means they liked it;
  -- 'dismissed' is "not now". Neither deletes the row — the Sent list stays
  -- honest about what was sent, and the feed can still cite it.
  status        TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'saved', 'dismissed')),
  -- Snapshots so the card still reads after the subject or the sender is gone.
  subject_title TEXT,
  from_name     TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  -- When the recipient last opened their inbox with this card in it. Drives the
  -- bell dot, NOT a badge count — see docs/family-sharing-proposal.md.
  seen_at       TEXT,
  -- 1 = an album sent with "Ask for notes" (docs/photo-review-plan.md, phase 3):
  -- the card opens Review mode over the album rather than the album itself, and
  -- the share that came with it carries the edit right (migration 72).
  ask_notes     INTEGER NOT NULL DEFAULT 0,
  UNIQUE (from_user_id, to_user_id, entity_type, entity_id)
);

-- "This is them" (docs/people-sharing-plan.md, Q1): a member's account linked to
-- their own gallery person. The link alone grants nothing (D12); show_photos is
-- the admin's "Show them photos of themselves" (off by default), which counts the
-- person like a grant for that user from show_since. One person per account and
-- one account per person.
CREATE TABLE IF NOT EXISTS user_gallery_person (
  user_id     TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  person_id   TEXT NOT NULL UNIQUE REFERENCES gallery_people(id) ON DELETE CASCADE,
  show_photos INTEGER NOT NULL DEFAULT 0,
  show_since  TEXT,
  linked_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
  linked_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- "New photos of Ivan" on For you (docs/people-sharing-plan.md): per person a
-- viewer was given, when they last looked (seen_at, the dot) and when they last
-- opened or put aside the row (cleared_at). Photos confirmed after cleared_at —
-- or after the grant reached them, when later — are the new ones. Nothing else
-- is stored: the row is derived from face confirmation times.
CREATE TABLE IF NOT EXISTS shared_person_seen (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  person_id  TEXT NOT NULL REFERENCES gallery_people(id) ON DELETE CASCADE,
  seen_at    TEXT,
  cleared_at TEXT,
  PRIMARY KEY (user_id, person_id)
);

-- When a person last looked at a Photo Inbox delivery on their For you page
-- (docs/for-you-plan.md). A delivery is a folder, not a row, so it cannot carry
-- seen_at itself; the stamp is compared with the delivery's newest arrival, so
-- a batch that grows lights the dot again.
CREATE TABLE IF NOT EXISTS inbox_delivery_seen (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  library_id TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  folder     TEXT NOT NULL,
  seen_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  -- "Not now" on the row: hidden from For you until the delivery grows past
  -- this stamp (a later arrival brings it back as new). Migration 73.
  dismissed_at TEXT,
  PRIMARY KEY (user_id, library_id, folder)
);

-- A voice note recorded on a photo (docs/photo-review-plan.md, phase 4): the
-- recording is an ordinary audio asset in the "Made in the app" library, under
-- Voice notes/<year>, and this row ties it to the photo it is about. Either side
-- going away takes the tie with it; the audio file follows the Recycle Bin's
-- rules like any other asset.
CREATE TABLE IF NOT EXISTS gallery_voice_notes (
  id            TEXT PRIMARY KEY,
  item_id       TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  audio_item_id TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  recorded_by   TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_gallery_voice_notes_item ON gallery_voice_notes (item_id, created_at);

CREATE INDEX IF NOT EXISTS idx_recommendations_inbox ON recommendations (to_user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_recommendations_sent ON recommendations (from_user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_recommendations_subject ON recommendations (entity_type, entity_id);

-- What the household says about a thing, kept under the thing itself. Polymorphic
-- over the same resolver as recommendations, so a note works on a book, a photo or
-- a person in the family tree without any of them knowing about notes.
--
-- Deliberately flat: no parent_id, no replies. Nesting is what turns a note box
-- into a comment section, and this is meant to be the former.
--
-- `body` is PLAIN TEXT and is rendered as plain text. No markdown, no HTML, ever.
-- That is the whole XSS story for user-authored content in this app and it stays
-- that way; anything that would render it richly has to change this comment first.
--
-- Author is SET NULL with an `author_name` snapshot, the bargain `quotes` and
-- `recommendations` already make: a removed account should not silently erase what
-- it said about the family's photographs.
--
-- deleted_at is a soft delete. With no replies there is no thread shape to keep, so
-- a deleted note simply stops being listed — the row survives so a mistake can be
-- undone by hand, and so an admin can see what was removed.
CREATE TABLE IF NOT EXISTS notes (
  id          TEXT PRIMARY KEY,
  user_id     TEXT REFERENCES users(id) ON DELETE SET NULL,
  author_name TEXT,
  entity_type TEXT NOT NULL,
  entity_id   TEXT NOT NULL,
  body        TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  deleted_at  TEXT
);

CREATE INDEX IF NOT EXISTS idx_notes_subject ON notes (entity_type, entity_id, created_at);
CREATE INDEX IF NOT EXISTS idx_notes_author ON notes (user_id, created_at);

-- ════════════════════════════════════════════════════════════════════════════
--  Collections & item-level sharing
-- ════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS collections (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  description TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Polymorphic membership (entity_type/entity_id), like taggables. No FK on
-- entity_id; module code removes rows when a resource is deleted.
CREATE TABLE IF NOT EXISTS collection_items (
  id            TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  entity_type   TEXT NOT NULL,             -- 'library_item' | …
  entity_id     TEXT NOT NULL,
  position      REAL NOT NULL,
  added_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (collection_id, entity_type, entity_id)
);

-- User-to-user item shares, module-agnostic via (module, resource_id).
CREATE TABLE IF NOT EXISTS shares (
  id          TEXT PRIMARY KEY,
  module      TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permission  TEXT NOT NULL DEFAULT 'read' CHECK (permission IN ('read', 'edit', 'manage')),
  created_by  TEXT NOT NULL REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at  TEXT,
  revoked_at  TEXT,
  UNIQUE (module, resource_id, user_id)
);

-- Guest link shares: anyone with the (hashed) token until expiry.
CREATE TABLE IF NOT EXISTS share_links (
  id          TEXT PRIMARY KEY,
  module      TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  token_hash  TEXT NOT NULL UNIQUE,
  permission  TEXT NOT NULL DEFAULT 'read' CHECK (permission IN ('read', 'edit', 'manage')),
  label       TEXT,
  expires_at  TEXT NOT NULL,
  created_by  TEXT NOT NULL REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revoked_at  TEXT,
  -- Drop links only (module 'gallery-inbox', docs/photo-inbox-proposal.md
  -- phase 3): a guest may UPLOAD into a Photo Inbox through one of these, so
  -- the link carries the quota that bounds it — at most this many files and
  -- this many bytes over its life (NULL = the library's own caps only) — and
  -- whether it closes itself after the first delivery. Ignored elsewhere.
  max_files   INTEGER,
  max_bytes   INTEGER,
  one_time    INTEGER NOT NULL DEFAULT 0,
  -- Story links only (module 'story'): may a guest open a whole album or
  -- slideshow the story embeds, or only the photos shown inline? Off by
  -- default — sharing a story is not the same as sharing everything it
  -- mentions. Ignored by every other module.
  expand_albums INTEGER NOT NULL DEFAULT 0
);

-- Members of a multi-item guest link (gallery "quick links", module
-- 'gallery_set'; resource_id self-references the link id since there is no
-- single resource). A snapshot of the selection at share time: rows cascade
-- with the link, and a hard-deleted item drops out (the public page simply
-- shows fewer photos).
CREATE TABLE IF NOT EXISTS share_link_items (
  id            TEXT PRIMARY KEY,
  share_link_id TEXT NOT NULL REFERENCES share_links(id) ON DELETE CASCADE,
  item_id       TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  position      INTEGER NOT NULL,
  UNIQUE (share_link_id, item_id)
);

CREATE INDEX IF NOT EXISTS idx_share_link_items_link ON share_link_items (share_link_id, position);

-- What a drop link received (docs/photo-inbox-proposal.md, phase 3): one row per
-- file that landed through it. Counted against the link's quota on every batch,
-- and what lets the Inbox's review say a delivery came in through a link. The
-- item link goes NULL when the photo is kept elsewhere or discarded; the size
-- stays, because the quota is about what was received, not what remains.
CREATE TABLE IF NOT EXISTS share_link_drops (
  id            TEXT PRIMARY KEY,
  share_link_id TEXT NOT NULL REFERENCES share_links(id) ON DELETE CASCADE,
  item_id       TEXT REFERENCES library_items(id) ON DELETE SET NULL,
  file_name     TEXT NOT NULL,
  size_bytes    INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_share_link_drops_link ON share_link_drops (share_link_id);
CREATE INDEX IF NOT EXISTS idx_share_link_drops_item ON share_link_drops (item_id);

-- Personal access tokens. A user mints one per device to authenticate
-- non-cookie clients (today: OPDS readers). Only the sha256(token) is stored;
-- the raw value is shown once at creation. Read-only, scoped, revocable.
CREATE TABLE IF NOT EXISTS api_tokens (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   TEXT NOT NULL UNIQUE,
  scope        TEXT NOT NULL DEFAULT 'opds',   -- only 'opds' for now; room to grow
  label        TEXT,                            -- "Kobo Clara", user-supplied
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_seen_at TEXT,
  last_ip      TEXT,
  expires_at   TEXT,                            -- NULL = no expiry
  revoked_at   TEXT,
  origin       TEXT,                            -- unused since 4.74 (was: the address a Stremio link was made on)
  library_id   TEXT                             -- photo-sync: the personal library the phone backs up into
);

-- A guest link into one online match of the games (modules/games/guest-invites.ts,
-- docs/games-platform-plan.md → Guests). A member mints it for someone with no
-- account here; opening the link sets a guest cookie, and the gateway then
-- forwards guest_id as a guest identity scoped to match_id. Only sha256(token)
-- is stored; the link is shown once and renewing it rotates the hash. match_id is
-- NULL for the moment between minting the row and the games server answering
-- with the match — a row that never got its match is unusable and swept.
CREATE TABLE IF NOT EXISTS games_guest_invites (
  id              TEXT PRIMARY KEY,
  token_hash      TEXT NOT NULL UNIQUE,
  -- The hash the last renewal retired: a guest clicking the old link is told it
  -- no longer works, not counted as someone guessing tokens.
  previous_token_hash TEXT,
  guest_id        TEXT NOT NULL UNIQUE,      -- "guest_…", the id the games server seats
  guest_name      TEXT NOT NULL,             -- typed by the inviter
  game            TEXT NOT NULL,
  match_id        TEXT,
  created_by      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at      TEXT NOT NULL,
  revoked_at      TEXT,
  revoked_by      TEXT REFERENCES users(id) ON DELETE SET NULL,
  opened_count    INTEGER NOT NULL DEFAULT 0,
  first_opened_at TEXT,
  last_seen_at    TEXT,
  last_ip         TEXT
);
CREATE INDEX IF NOT EXISTS idx_games_guest_invites_user ON games_guest_invites (created_by, expires_at);
CREATE INDEX IF NOT EXISTS idx_games_guest_invites_match ON games_guest_invites (match_id);

-- ════════════════════════════════════════════════════════════════════════════
--  Recycle bin & system
-- ════════════════════════════════════════════════════════════════════════════

-- Deleting an item moves its files into <source>/.trash/<token>/ and removes the
-- library_items row; everything needed to restore/purge is snapshotted here.
-- library_id has NO FK: a library may be deleted while its trash still needs purging.
CREATE TABLE IF NOT EXISTS trashed_items (
  id           TEXT PRIMARY KEY,
  library_id   TEXT NOT NULL,
  library_type TEXT NOT NULL,
  library_name TEXT NOT NULL,
  source_path  TEXT NOT NULL,
  title        TEXT NOT NULL,
  origin_path  TEXT NOT NULL,
  trash_path   TEXT NOT NULL,
  file_count   INTEGER NOT NULL DEFAULT 0,
  size_bytes   INTEGER NOT NULL DEFAULT 0,
  -- The item's cover/preview thumbnail, kept alive while it sits in the bin so the
  -- Recycle Bin can show what a row actually is. Deleted with the item's files on
  -- purge, and on restore (the re-catalogued item generates its own).
  cover_key    TEXT,
  -- WHY this item is here, which decides how long it stays. A byte-identical duplicate
  -- whose surviving copy was verified present at the moment it went is about the safest
  -- deletion there is; a hand-deleted audiobook is a decision someone may want a long
  -- time to reconsider. Also worth having on its own: without it a cleanup's thousands
  -- of rows are indistinguishable from a hand delete in the bin.
  source       TEXT NOT NULL DEFAULT 'manual',
  -- WHEN it will be permanently removed. NULL = kept until the bin is emptied by hand.
  --
  -- Written when the item is trashed, NOT computed at purge from whatever the global
  -- setting happens to say then. Retention used to be evaluated only at sweep time, so
  -- lowering it from 30 days to 7 retroactively condemned everything already in the bin
  -- older than 7 days — including items deleted under a promise of 30. Each item's fate
  -- is now fixed at the moment the promise was made.
  expires_at   TEXT,
  -- WHERE this row's files are, when that is not the library's own folder. trash_path is
  -- relative, so it needs a base: NULL means source_path (a .trash inside the library,
  -- the default), and a value means the install-wide bin folder chosen on the Storage
  -- page. Per row rather than read from the setting, so a row can always be found again
  -- by the app that wrote it, whatever the setting later says.
  trash_root   TEXT,
  -- A gallery photo's back side (gallery_details.back_relative_path) goes into the
  -- bin with its front and comes back paired on restore, whatever the library's
  -- back-sides rule says by then. Its library-relative path, like origin_path.
  back_path    TEXT,
  trashed_by   TEXT REFERENCES users(id),
  trashed_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS activity_logs (
  id            TEXT PRIMARY KEY,
  event         TEXT NOT NULL,
  actor_user_id TEXT REFERENCES users(id),
  target_type   TEXT,
  target_id     TEXT,
  detail        TEXT NOT NULL,
  ip_address    TEXT,
  -- The browser or device behind a sign-in event, as the request's User-Agent
  -- (4.75, migration 094). Written for the sign-in events only, so the Sign-ins
  -- page can name the device a FAILED attempt came from: a failure has no
  -- session to read it off, and the lockout alert alone never said which phone
  -- or laptop was at the door.
  user_agent    TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS app_settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_by TEXT REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- The secret this server signs a container's requests with, when it was made on
-- Control panel → Apps → Setup rather than set in the environment (which wins).
-- Sealed with the server key (core/mfa.ts sealSecret), so the database alone —
-- a backup copy, say — does not hand anyone the gateway's signature.
CREATE TABLE IF NOT EXISTS app_pairings (
  app_id        TEXT PRIMARY KEY,           -- the registry's id (modules/apps/registry.ts)
  secret_sealed TEXT NOT NULL,
  paired_by     TEXT REFERENCES users(id) ON DELETE SET NULL,
  paired_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- The newest release each person has been told about on Home ("Updated to X —
-- what changed"), so the note shows once per upgrade and never to a brand-new
-- account. See modules/home/whats-new.ts.
CREATE TABLE IF NOT EXISTS user_seen_versions (
  user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  version    TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS jobs (
  id           TEXT PRIMARY KEY,
  type         TEXT NOT NULL,
  payload      TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'completed', 'failed')),
  attempts     INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  run_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  locked_at    TEXT,
  locked_by    TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  -- When the worker actually began RUNNING the job (set on claim, never cleared),
  -- so finished-task duration reflects run time, not time spent waiting in the
  -- queue. locked_at is cleared on completion, so it can't serve this purpose.
  started_at   TEXT,
  completed_at TEXT,
  failed_at    TEXT,
  error        TEXT
);

-- Recurring maintenance tasks (clean job logs, empty recycle bin, …). The set of
-- jobs is defined in code (modules/maintenance); this table holds only their
-- per-key state: whether enabled, how often, and the last/next run. A missing row
-- means "never configured" → disabled with code defaults. Disabled by default.
CREATE TABLE IF NOT EXISTS scheduled_jobs (
  key          TEXT PRIMARY KEY,
  enabled      INTEGER NOT NULL DEFAULT 0,
  frequency    TEXT NOT NULL DEFAULT 'weekly' CHECK (frequency IN ('daily', 'weekly', 'monthly')),
  -- Admin-chosen schedule details; NULL means "use the job's built-in default".
  -- run_time is a local "HH:MM" clock time; day_of_week 0=Sunday..6=Saturday
  -- (weekly jobs); day_of_month 1..28 (monthly jobs, capped so every month has it).
  run_time     TEXT CHECK (run_time IS NULL OR run_time GLOB '[0-2][0-9]:[0-5][0-9]'),
  day_of_week  INTEGER CHECK (day_of_week IS NULL OR day_of_week BETWEEN 0 AND 6),
  day_of_month INTEGER CHECK (day_of_month IS NULL OR day_of_month BETWEEN 1 AND 28),
  next_run_at  TEXT,
  last_run_at  TEXT,
  last_status  TEXT CHECK (last_status IN ('success', 'error')),
  last_message TEXT,
  updated_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ════════════════════════════════════════════════════════════════════════════
--  Indexes
-- ════════════════════════════════════════════════════════════════════════════

CREATE INDEX IF NOT EXISTS idx_sessions_user_id        ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_token_hash      ON sessions(token_hash);
-- "Live sessions" (Security page, dashboard devices, status counts). Every
-- timestamp column here holds ISO-8601 UTC ('…T…Z', see the defaults), so these
-- ranges are compared as plain text: wrapping the column in datetime() would hide
-- it from this index and every other one on a timestamp.
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at      ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_invites_token_hash       ON invites(token_hash);
CREATE INDEX IF NOT EXISTS idx_group_members_group      ON group_members(group_id);
CREATE INDEX IF NOT EXISTS idx_group_members_user       ON group_members(user_id);
CREATE INDEX IF NOT EXISTS idx_assignments_object       ON assignments(object_type, object_id);
CREATE INDEX IF NOT EXISTS idx_assignments_subject      ON assignments(subject_type, subject_id);

CREATE INDEX IF NOT EXISTS idx_libraries_type           ON libraries(type);
CREATE INDEX IF NOT EXISTS idx_libraries_owner          ON libraries(owner_id);
CREATE INDEX IF NOT EXISTS idx_items_library            ON library_items(library_id, status);
CREATE INDEX IF NOT EXISTS idx_items_type               ON library_items(type);
-- "everything below this folder" — the shape of the gallery's Folders view, the
-- duplicate-folder fingerprints, and every folder card. Without the folder_path
-- column here each of those scans a whole library to answer a question about one
-- folder, which on a big library is the server stopping for the duration.
CREATE INDEX IF NOT EXISTS idx_items_library_folder     ON library_items(library_id, folder_path);
-- "What arrived lately": the home feed's added-books batches and the gallery's
-- Just-added card range over discovered_at inside the reader's libraries. Keyed
-- on library_id rather than type because that is what every browse query filters
-- on; a type-first index goes unused by them.
CREATE INDEX IF NOT EXISTS idx_items_library_recent     ON library_items(library_id, deleted_at, discovered_at);

CREATE INDEX IF NOT EXISTS idx_item_people_item         ON item_people(item_id);
CREATE INDEX IF NOT EXISTS idx_item_people_person       ON item_people(person_id);
CREATE INDEX IF NOT EXISTS idx_series_library          ON series(library_id);
CREATE INDEX IF NOT EXISTS idx_series_items_series      ON series_items(series_id);
CREATE INDEX IF NOT EXISTS idx_series_items_item        ON series_items(item_id);
CREATE INDEX IF NOT EXISTS idx_item_categories_item     ON item_categories(item_id);
CREATE INDEX IF NOT EXISTS idx_item_categories_category ON item_categories(category_id);
CREATE INDEX IF NOT EXISTS idx_category_aliases_cat     ON category_aliases(category_id);
CREATE INDEX IF NOT EXISTS idx_taggables_entity         ON taggables(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_person_aliases_alias     ON person_aliases(alias);
CREATE INDEX IF NOT EXISTS idx_gallery_faces_item        ON gallery_faces(item_id);
CREATE INDEX IF NOT EXISTS idx_gallery_faces_person      ON gallery_faces(person_id);
-- The person-grant rule: a granted person's confirmed faces, straight to items.
CREATE INDEX IF NOT EXISTS idx_gallery_faces_person_share ON gallery_faces(person_id, assignment, item_id);

-- Per-item record of the face-detection pass, so a (re)scan only processes items it
-- hasn't seen. A row is upserted after an item is detected; `force` deletes rows to
-- reprocess. Separate table (not a gallery_details column) so it needs no migration.
-- A decode/detect failure is recorded too (status 'failed' + attempts), so a photo
-- that can't be processed (corrupt file, unsupported codec) is retried a bounded
-- number of times and then skipped, instead of clogging every incremental scan
-- forever. A force rescan — or a model change — gives it a fresh chance.
CREATE TABLE IF NOT EXISTS gallery_face_scans (
  item_id    TEXT PRIMARY KEY REFERENCES library_items(id) ON DELETE CASCADE,
  scanned_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  model      TEXT,
  face_count INTEGER NOT NULL DEFAULT 0,
  status     TEXT NOT NULL DEFAULT 'ok',      -- 'ok' | 'failed' (decode/detect error)
  attempts   INTEGER NOT NULL DEFAULT 0       -- consecutive failures under `model`
);

-- "Model X has looked at item Y", for every recognition pass after faces: 'scene'
-- (what a photo shows, docs/scene-search-plan.md) today, 'ocr' when the document
-- library arrives. One row per item and pass. An item is due again when it has no
-- row, when the row names another model (a model change re-reads everything on
-- the next ordinary scan, no force needed), or when it failed with retry budget
-- left; a file that keeps failing is skipped after a few tries instead of sitting
-- in every backlog forever. The face scan keeps its own gallery_face_scans.
CREATE TABLE IF NOT EXISTS item_model_scans (
  item_id    TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  pass       TEXT NOT NULL,
  model      TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'ok' CHECK (status IN ('ok', 'failed')),
  attempts   INTEGER NOT NULL DEFAULT 0,      -- consecutive failures under `model`
  scanned_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (item_id, pass)
);
CREATE INDEX IF NOT EXISTS idx_item_model_scans_pass ON item_model_scans (pass, model, status);

-- What a photo shows, as the vector the scene model gave it (768 numbers for
-- SigLIP base). Stored one signed byte per number, each vector scaled to its own
-- largest value (scene/vectors.ts): a quarter of the size of 32-bit floats, and a
-- search over it returns 98% of the same top 20. Search compares what a person
-- typed against every row of the libraries they may see.
CREATE TABLE IF NOT EXISTS gallery_scene_vectors (
  item_id TEXT PRIMARY KEY REFERENCES library_items(id) ON DELETE CASCADE,
  model   TEXT NOT NULL,
  vector  BLOB NOT NULL
);

-- Photos of sensitive papers (docs/sensitive-info-plan.md, P2): the KIND a photo
-- looks like — a passport, a bank card… — never what was read on it. Found by
-- gallery/sensitive/check.ts: the photo's scene vector picks candidates, the text
-- reader confirms them.
CREATE TABLE IF NOT EXISTS gallery_sensitive (
  item_id    TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  confidence TEXT NOT NULL CHECK (confidence IN ('checked', 'likely')),
  PRIMARY KEY (item_id, kind)
);

-- Which photos have been looked at, by which version of the check, whether the
-- text reader read them (candidate), and whether someone said "Not sensitive".
CREATE TABLE IF NOT EXISTS gallery_sensitive_checked (
  item_id      TEXT PRIMARY KEY REFERENCES library_items(id) ON DELETE CASCADE,
  version      INTEGER NOT NULL,
  candidate    INTEGER NOT NULL DEFAULT 0 CHECK (candidate IN (0, 1)),
  dismissed_at TEXT,
  dismissed_by TEXT
);

-- User corrections: "this person is NOT in this photo". Recorded whenever a person is
-- removed from a photo, and re-applied after every clustering pass — so a full rescan
-- (which re-detects every face from scratch) can't silently put the photo back into
-- that person. Keyed by (item, person); cascades away if either is deleted.
CREATE TABLE IF NOT EXISTS gallery_face_exclusions (
  item_id    TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  person_id  TEXT NOT NULL REFERENCES gallery_people(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (item_id, person_id)
);

-- "Don't share this photo": never reached through a person grant, whoever is in
-- it (docs/people-sharing-plan.md). Library access and other shares are untouched.
CREATE TABLE IF NOT EXISTS gallery_share_exclusions (
  item_id    TEXT PRIMARY KEY REFERENCES library_items(id) ON DELETE CASCADE,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_audio_files_item         ON audio_files(item_id, track_number);
CREATE INDEX IF NOT EXISTS idx_audio_chapters_file      ON audio_chapters(audio_file_id);
CREATE INDEX IF NOT EXISTS idx_document_files_item      ON document_files(item_id);

CREATE INDEX IF NOT EXISTS idx_playback_user            ON playback_progress(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_playback_item            ON playback_progress(item_id);
CREATE INDEX IF NOT EXISTS idx_track_progress_item      ON track_progress(user_id, item_id);
CREATE INDEX IF NOT EXISTS idx_reading_user             ON reading_progress(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_reading_item             ON reading_progress(item_id);
CREATE INDEX IF NOT EXISTS idx_audio_bookmarks_user     ON audio_bookmarks(user_id, item_id);
CREATE INDEX IF NOT EXISTS idx_reading_bookmarks_user   ON reading_bookmarks(user_id, item_id);
CREATE INDEX IF NOT EXISTS idx_quotes_user               ON quotes(user_id, datetime(created_at) DESC);
CREATE INDEX IF NOT EXISTS idx_quotes_user_document      ON quotes(user_id, document_id);
CREATE INDEX IF NOT EXISTS idx_item_saves_user          ON item_saves(user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_api_tokens_user          ON api_tokens(user_id);

CREATE INDEX IF NOT EXISTS idx_collections_user         ON collections(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_collection_items_coll    ON collection_items(collection_id, position);
CREATE INDEX IF NOT EXISTS idx_collection_items_entity  ON collection_items(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_shares_resource          ON shares(module, resource_id);
CREATE INDEX IF NOT EXISTS idx_shares_user              ON shares(user_id);
CREATE INDEX IF NOT EXISTS idx_share_links_token        ON share_links(token_hash);
CREATE INDEX IF NOT EXISTS idx_share_links_resource     ON share_links(module, resource_id);
CREATE INDEX IF NOT EXISTS idx_share_links_owner        ON share_links(module, created_by, revoked_at, created_at);

CREATE INDEX IF NOT EXISTS idx_trashed_items_lib        ON trashed_items(library_id);
CREATE INDEX IF NOT EXISTS idx_trashed_items_at         ON trashed_items(trashed_at);
CREATE INDEX IF NOT EXISTS idx_activity_logs_created_at ON activity_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_activity_logs_dedup       ON activity_logs(event, actor_user_id, target_id, created_at);
-- The Logs page's user filter and the sign-in details page's person scope.
CREATE INDEX IF NOT EXISTS idx_activity_logs_actor       ON activity_logs(actor_user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_jobs_status              ON jobs(status, run_at);
-- Every job worker's claim: WHERE type = ? AND status = 'pending' AND run_at <= now
-- ORDER BY run_at, polled every couple of seconds by each queue.
CREATE INDEX IF NOT EXISTS idx_jobs_claim               ON jobs(type, status, run_at);
CREATE INDEX IF NOT EXISTS idx_scheduled_jobs_due        ON scheduled_jobs(enabled, next_run_at);

-- ════════════════════════════════════════════════════════════════════════════
--  Family tree (modules/familytree)
-- ════════════════════════════════════════════════════════════════════════════
-- A third, independent "person" concept: `people` are book contributors and
-- `gallery_people` are face clusters; family_tree_persons are family members.
-- gallery_person_id bridges a family member to their face cluster so tagged
-- photos surface on the profile. Any signed-in user can view; only admins edit.

CREATE TABLE IF NOT EXISTS family_tree_persons (
  id                TEXT PRIMARY KEY,
  name              TEXT NOT NULL,
  maiden_name       TEXT,
  gender            TEXT NOT NULL DEFAULT 'unknown' CHECK (gender IN ('male', 'female', 'other', 'unknown')),
  -- Partial ISO dates: 'YYYY' | 'YYYY-MM' | 'YYYY-MM-DD' (validated in app code;
  -- lexicographic order == chronological, and GEDCOM partial dates map 1:1 later).
  birth_date        TEXT,
  death_date        TEXT,
  birthplace        TEXT,
  death_place       TEXT,
  -- A pin for the place, set when it was picked from the places search; typed
  -- text has none. Both halves or neither (app code).
  birth_lat         REAL,
  birth_lng         REAL,
  death_lat         REAL,
  death_lng         REAL,
  bio               TEXT,
  -- The portrait shown is always an image in the thumbnail store (bucket
  -- 'familytree'), readable by everyone who can read the tree. When it was cut
  -- from a gallery photo, portrait_item_id is that photo, portrait_crop_json the
  -- frame ({x,y,w,h} fractions of the photo as shown) and portrait_file_item_id
  -- the cropped copy kept in App files (migration 82).
  portrait_storage_key TEXT,
  portrait_item_id  TEXT REFERENCES library_items(id) ON DELETE SET NULL,
  portrait_crop_json TEXT,
  portrait_file_item_id TEXT REFERENCES library_items(id) ON DELETE SET NULL,
  -- "Deceased (date unknown)": counts as not living for privacy even without a
  -- death date (docs/people-sharing-plan.md, D16; migration 83).
  deceased          INTEGER NOT NULL DEFAULT 0,
  gallery_person_id TEXT REFERENCES gallery_people(id) ON DELETE SET NULL,
  created_by        TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- A person's name as written in another language ("Владимир Посс" beside
-- "Vladimir Posse"). `language` is a BCP 47 code; the list is replaced whole on
-- save, `position` keeps the order it was entered in. Searchable, like maiden_name.
CREATE TABLE IF NOT EXISTS family_tree_person_names (
  person_id TEXT NOT NULL REFERENCES family_tree_persons(id) ON DELETE CASCADE,
  position  INTEGER NOT NULL,
  language  TEXT NOT NULL,
  name      TEXT NOT NULL,
  PRIMARY KEY (person_id, position)
);

-- A spouse/partner union (GEDCOM FAM). person2 NULL = single-parent family, so
-- child edges always hang off a union and never need a separate parent table.
-- Deleting a person keeps the union when the other partner survives (app code
-- promotes the survivor into person1); person2's SET NULL is the DB backstop.
CREATE TABLE IF NOT EXISTS family_tree_unions (
  id            TEXT PRIMARY KEY,
  person1_id    TEXT NOT NULL REFERENCES family_tree_persons(id) ON DELETE CASCADE,
  person2_id    TEXT REFERENCES family_tree_persons(id) ON DELETE SET NULL,
  status        TEXT NOT NULL DEFAULT 'unknown' CHECK (status IN ('married', 'partners', 'divorced', 'widowed', 'unknown')),
  married_date  TEXT,
  married_place TEXT,
  -- Pin for married_place when it was picked from the places search.
  married_lat   REAL,
  married_lng   REAL,
  divorced_date TEXT,
  note          TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- The PK deliberately allows a child in several unions (adoptive + biological,
-- GEDCOM import); v1 routes enforce at most one parent-union per child.
CREATE TABLE IF NOT EXISTS family_tree_children (
  union_id  TEXT NOT NULL REFERENCES family_tree_unions(id) ON DELETE CASCADE,
  child_id  TEXT NOT NULL REFERENCES family_tree_persons(id) ON DELETE CASCADE,
  relation  TEXT NOT NULL DEFAULT 'biological' CHECK (relation IN ('biological', 'adopted', 'step', 'foster', 'unknown')),
  added_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (union_id, child_id)
);

-- Life events beyond the birth/death/marriage columns: a person's timeline
-- (school, work, moves, service…). GEDCOM-shaped — each row maps to an INDI
-- event tag (RESI/EDUC/OCCU/…) or a custom EVEN. `label` is the short "what"
-- for every type (occupation title, school name); required in app code for
-- `custom`. Dates are partial ISO like everywhere else; `end_date` covers
-- ranges ("residence 2001–2007").
CREATE TABLE IF NOT EXISTS family_tree_events (
  id         TEXT PRIMARY KEY,
  person_id  TEXT NOT NULL REFERENCES family_tree_persons(id) ON DELETE CASCADE,
  type       TEXT NOT NULL CHECK (type IN ('residence', 'education', 'graduation', 'occupation', 'retirement', 'military', 'immigration', 'emigration', 'naturalization', 'travel', 'award', 'baptism', 'burial', 'custom')),
  label      TEXT,
  date       TEXT,
  end_date   TEXT,
  place      TEXT,
  -- Pin for place when it was picked from the places search.
  place_lat  REAL,
  place_lng  REAL,
  note       TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Gallery photos/videos attached to a life event (the trip, the ceremony…),
-- separate from the person-level wall. CASCADE like family_tree_photos.
CREATE TABLE IF NOT EXISTS family_tree_event_photos (
  event_id TEXT NOT NULL REFERENCES family_tree_events(id) ON DELETE CASCADE,
  item_id  TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  position REAL NOT NULL,
  added_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  added_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (event_id, item_id)
);
CREATE INDEX IF NOT EXISTS idx_ft_event_photos_item ON family_tree_event_photos(item_id);

-- Where a fact came from: books, record indexes, websites (GEDCOM SOUR
-- records). Shared — one source can back many citations.
CREATE TABLE IF NOT EXISTS family_tree_sources (
  id         TEXT PRIMARY KEY,
  title      TEXT NOT NULL,
  author     TEXT,
  publisher  TEXT,
  url        TEXT,
  note       TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- A citation ties a source to exactly one target: a person (optionally a
-- specific fact — name/birth/death), a life event, or a union (optionally
-- marriage/divorce). `detail` is GEDCOM PAGE ("where in the source"); `url`
-- is a citation-specific link (e.g. a Geneanet record page) as opposed to the
-- source's general URL.
CREATE TABLE IF NOT EXISTS family_tree_citations (
  id         TEXT PRIMARY KEY,
  source_id  TEXT NOT NULL REFERENCES family_tree_sources(id) ON DELETE CASCADE,
  person_id  TEXT REFERENCES family_tree_persons(id) ON DELETE CASCADE,
  event_id   TEXT REFERENCES family_tree_events(id) ON DELETE CASCADE,
  union_id   TEXT REFERENCES family_tree_unions(id) ON DELETE CASCADE,
  fact       TEXT CHECK (fact IN ('name', 'birth', 'death', 'marriage', 'divorce')),
  detail     TEXT,
  url        TEXT,
  note       TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK ((person_id IS NOT NULL) + (event_id IS NOT NULL) + (union_id IS NOT NULL) = 1)
);

CREATE INDEX IF NOT EXISTS idx_ft_citations_source ON family_tree_citations(source_id);
CREATE INDEX IF NOT EXISTS idx_ft_citations_person ON family_tree_citations(person_id);
CREATE INDEX IF NOT EXISTS idx_ft_citations_event  ON family_tree_citations(event_id);
CREATE INDEX IF NOT EXISTS idx_ft_citations_union  ON family_tree_citations(union_id);

-- Gallery photos/videos attached to a family member. CASCADE like
-- gallery_album_items — an attachment is meaningless without its item.
CREATE TABLE IF NOT EXISTS family_tree_photos (
  person_id TEXT NOT NULL REFERENCES family_tree_persons(id) ON DELETE CASCADE,
  item_id   TEXT NOT NULL REFERENCES library_items(id) ON DELETE CASCADE,
  position  REAL NOT NULL,
  added_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  added_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (person_id, item_id)
);

CREATE INDEX IF NOT EXISTS idx_ft_unions_p1             ON family_tree_unions(person1_id);
CREATE INDEX IF NOT EXISTS idx_ft_unions_p2             ON family_tree_unions(person2_id);
CREATE INDEX IF NOT EXISTS idx_ft_children_child        ON family_tree_children(child_id);
CREATE INDEX IF NOT EXISTS idx_ft_events_person         ON family_tree_events(person_id);
CREATE INDEX IF NOT EXISTS idx_ft_photos_item           ON family_tree_photos(item_id);
CREATE INDEX IF NOT EXISTS idx_ft_persons_gallery_person ON family_tree_persons(gallery_person_id);

-- Where a tree record came from when a family-tree PACKAGE (a zip from another
-- server, docs/family-tree-exchange-plan.md) created or matched it: the exporting
-- server and the record's id there. A later package from the same server finds
-- each record again exactly, with no guessing — even after a rename. entity_type
-- is 'person' | 'union' | 'event' | 'source' | 'photo' (a gallery item). No FK,
-- since the local id points into different tables; rows whose record is gone are
-- ignored and swept when the tree is replaced.
CREATE TABLE IF NOT EXISTS family_tree_origins (
  entity_type   TEXT NOT NULL,
  local_id      TEXT NOT NULL,
  source_server TEXT NOT NULL,
  source_id     TEXT NOT NULL,
  imported_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (entity_type, local_id),
  UNIQUE (entity_type, source_server, source_id)
);

-- Who an account IS in the family tree (docs/people-sharing-plan.md, D12): the
-- chart says "You", and the person's own details are never hidden from them as a
-- living relative. It grants nothing else. One tree person per account and one
-- account per tree person; the gallery face is linked separately
-- (user_gallery_person).
CREATE TABLE IF NOT EXISTS user_family_person (
  user_id   TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL UNIQUE REFERENCES family_tree_persons(id) ON DELETE CASCADE,
  linked_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  linked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- A relative who wrote books: the tree person and the author (people, the books'
-- contributors) are the same human (docs/family-tree.md, "Relatives who wrote
-- books"). An author is one person at most; a person may be several authors (a
-- name in Cyrillic and in Latin letters, a pen name). Merging two authors carries
-- the link to the one kept (people-routes.ts). Linked by an administrator, as the
-- Gallery face link is; it grants nothing — the books keep their libraries' access.
CREATE TABLE IF NOT EXISTS family_tree_person_authors (
  person_id TEXT NOT NULL REFERENCES family_tree_persons(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL UNIQUE REFERENCES people(id) ON DELETE CASCADE,
  linked_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  linked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (person_id, author_id)
);

-- ════════════════════════════════════════════════════════════════════════════
--  Stories (modules/stories)
-- ════════════════════════════════════════════════════════════════════════════
-- An authored narrative page built from content the library already holds:
-- prose, photos/videos, albums, slideshows and maps, organised into dated
-- chapters. Everything is REFERENCED, never copied — a story is a presentation
-- layer (see docs/stories-proposal.md).
--
-- Access mirrors gallery albums: every member may read a published story,
-- edit is creator + admins. Referenced content is filtered per viewer at read
-- time, so a story never widens access to anything.
CREATE TABLE IF NOT EXISTS stories (
  id            TEXT PRIMARY KEY,
  title         TEXT NOT NULL,
  subtitle      TEXT,
  cover_item_id TEXT REFERENCES library_items(id) ON DELETE SET NULL,
  status        TEXT NOT NULL DEFAULT 'draft',   -- 'draft' | 'published'
  -- What this story calls a chapter — authored text ("Day", "Part", "Stop"),
  -- rendered as "Day 1"; NULL = chapters show only their titles/dates.
  chapter_noun  TEXT,
  -- Story Home opening prose. Belongs to the story, not to any chapter.
  intro         TEXT,
  -- Optional star rating (reviews mostly, but any story may carry one).
  rating        INTEGER CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
  -- Recipe facts for the head (recipes mostly, but any story may carry them):
  -- how many it serves as free text ("6", "4–6", "one big pot" — never a
  -- number to scale by), and the total time in minutes. Migration 67.
  servings      TEXT,
  cook_minutes  INTEGER,
  -- How the story is signed: the author name shown on its cover and at its
  -- end. Free text, not a reference to users — a story may be signed with a
  -- pen name, by a couple ("Anna and Pyotr"), or by somebody no longer here,
  -- and it must keep its byline when the account that typed it is gone.
  -- NULL = unsigned, and nothing is shown.
  author_name   TEXT,
  -- What shape the story was created as: 'free' | 'memory' | 'journal' |
  -- 'review'. A kind only picked the creation template (seeded chapters and
  -- blocks, a default chapter noun) and extra surfacing — it never affects
  -- permissions, validation, or what the editor allows. App-enforced like
  -- `status`, so a future kind needs no schema change.
  kind          TEXT NOT NULL DEFAULT 'free',
  -- The shelf this story sits on; NULL = standalone (today's album rules).
  -- Forward reference: story_collections is created further down this file,
  -- which SQLite resolves lazily (nullable, only set later) — the same
  -- arrangement library_items.scan_rule_id uses.
  collection_id TEXT REFERENCES story_collections(id) ON DELETE SET NULL,
  -- Soft delete (the Recycle Bin): set when the story is deleted, cleared on
  -- restore. purge_after is stamped from the bin's retention at delete time —
  -- rows keep the window they were promised, like trashed_items.expires_at;
  -- NULL purge_after = kept until deleted by hand. Both added by migration 60,
  -- which no-ops here on a fresh database.
  deleted_at    TEXT,
  purge_after   TEXT,
  -- When the story last went from draft to published; NULL while a draft.
  -- The home feed dates "X wrote a story" from this, not created_at: a story
  -- drafted over three weeks and published today is news today. Cleared when
  -- it goes back to draft, so republishing is news again. Migration 66 stamps
  -- existing published stories with their created_at — what the feed used
  -- before — so an upgrade announces nothing that was not news already.
  published_at  TEXT,
  created_by    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- The narrative spine. Every story has at least one chapter (a new story gets
-- an untitled one), so the reader and editor only ever handle one shape — a
-- single untitled, undated chapter simply renders without chapter chrome.
-- Dates are partial ISO like the family tree ('YYYY' | 'YYYY-MM' |
-- 'YYYY-MM-DD', lexicographic = chronological); end_date makes a range, both
-- NULL means undated, and date_approx renders "around ...".
CREATE TABLE IF NOT EXISTS story_chapters (
  id           TEXT PRIMARY KEY,
  story_id     TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  position     REAL NOT NULL,
  title        TEXT,
  date         TEXT,
  end_date     TEXT,
  date_approx  INTEGER NOT NULL DEFAULT 0,
  place        TEXT,
  place_lat    REAL,
  place_lng    REAL,
  description  TEXT,
  -- Chapter-page hero: a one-line teaser under the dateline, and the cover
  -- photo the dateline/title render over (per-viewer filtered like any asset).
  standfirst   TEXT,
  hero_item_id TEXT REFERENCES library_items(id) ON DELETE SET NULL,
  -- 1 = draw the chapter's pin as its cover instead of a photo ("Use map as
  -- cover" in the editor). Ignored when the chapter has no pin, so clearing
  -- the pin degrades to the photo hero rather than to an empty banner.
  hero_map     INTEGER NOT NULL DEFAULT 0
);

-- One unit of narrative. Reference kinds (media/album/slideshow) carry the
-- polymorphic (entity_type, entity_id) pair used by collection_items and
-- taggables — deliberately without an FK, so a deleted album degrades to an
-- "unavailable" placeholder through the subjects hydrator rather than taking
-- the story's rows with it. idx_story_blocks_entity lets the delete paths
-- sweep dead references.
CREATE TABLE IF NOT EXISTS story_blocks (
  id          TEXT PRIMARY KEY,
  chapter_id  TEXT NOT NULL REFERENCES story_chapters(id) ON DELETE CASCADE,
  position    REAL NOT NULL,
  kind        TEXT NOT NULL,   -- 'text' | 'media' | 'album' | 'slideshow' | 'map'
  entity_type TEXT,
  entity_id   TEXT,
  body        TEXT,            -- 'text' kind: markdown source
  -- The block's own heading, shown above it in the reader ("Photos from Day
  -- 1"). Distinct from caption, which sits UNDER a photo and describes it.
  heading     TEXT,
  lat         REAL,            -- 'map' kind
  lng         REAL,
  zoom        INTEGER,
  label       TEXT,
  caption     TEXT,
  layout      TEXT             -- 'default' | 'wide' | 'grid'
);

-- The stops of a 'map' block, in travel order — what turns one pin into a
-- route ("Minsk → Vilnius → Riga"). A block with NO rows here is the original
-- single-pin map and still renders from story_blocks.lat/lng: that is why this
-- is a child table and not four more columns, and why no migration is needed.
-- The block's own lat/lng/zoom stay the map's frame (first stop + fit), so a
-- reader that knows nothing about routes still shows something sensible.
-- mode and geometry describe the LEG THAT ARRIVES here — how the traveller got
-- from the stop before, and the line it followed. The first stop has neither,
-- because nothing precedes it. Geometry is an encoded polyline fetched once
-- when the route is saved (core/routing.ts) and stored, so reading a story
-- never calls a routing service; a leg with none is drawn straight, which is
-- what every leg was before 3.61.0.
CREATE TABLE IF NOT EXISTS story_block_points (
  id       TEXT PRIMARY KEY,
  block_id TEXT NOT NULL REFERENCES story_blocks(id) ON DELETE CASCADE,
  position REAL NOT NULL,
  lat      REAL NOT NULL,
  lng      REAL NOT NULL,
  label    TEXT,
  mode     TEXT,
  geometry TEXT
);
CREATE INDEX IF NOT EXISTS idx_story_block_points_block ON story_block_points(block_id, position);

-- The members of a `photos` block: several gallery photos held by ONE block, in
-- the order the author arranged them, with a caption each. A single photo stays
-- a `media` block (entity_id), so a group is never a block-per-photo run the
-- reading view has to guess at — the grouping and its layout are authored.
-- item_id has no FK for the same reason story_blocks.entity_id has none: a
-- purged photo drops out of the group (stories/cleanup.ts) instead of taking
-- rows with it.
CREATE TABLE IF NOT EXISTS story_block_items (
  id       TEXT PRIMARY KEY,
  block_id TEXT NOT NULL REFERENCES story_blocks(id) ON DELETE CASCADE,
  position REAL NOT NULL,
  item_id  TEXT NOT NULL,
  caption  TEXT
);
CREATE INDEX IF NOT EXISTS idx_story_block_items_block ON story_block_items(block_id, position);
CREATE INDEX IF NOT EXISTS idx_story_block_items_item  ON story_block_items(item_id);

-- idx_stories_collection deliberately lives in migration 58, NOT here: this
-- file executes on every boot BEFORE migrations, and on an upgraded database
-- the collection_id column doesn't exist until 58 runs — an index on it here
-- aborts the whole schema pass. Migrations run on fresh databases too, so 58
-- builds the index everywhere.
CREATE INDEX IF NOT EXISTS idx_story_chapters_story ON story_chapters(story_id, position);
CREATE INDEX IF NOT EXISTS idx_story_blocks_chapter ON story_blocks(chapter_id, position);
CREATE INDEX IF NOT EXISTS idx_story_blocks_entity  ON story_blocks(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_stories_created_by   ON stories(created_by);

-- A chapter added to a story that was ALREADY published: the one edit that is
-- news to the rest of the house ("Dad added Day 4 to Alps in summer"), kept
-- apart from updated_at, which moves on every typo. Recorded at the moment
-- the chapter is created, by whoever created it — a contributor on a shared
-- shelf as much as the author. Rows go with their chapter, so a chapter
-- deleted again is not announced.
CREATE TABLE IF NOT EXISTS story_updates (
  id          TEXT PRIMARY KEY,
  story_id    TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  chapter_id  TEXT NOT NULL REFERENCES story_chapters(id) ON DELETE CASCADE,
  actor_id    TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_story_updates_story ON story_updates(story_id, created_at);

-- A story collection: the shelf above stories ("Family Story", "Trips") —
-- title, cover, description, access, member stories. Deliberately LIGHT: the
-- stories stay the heavy objects, and the collection page derives its
-- timeline from their chapter dates. Access rides `assignments` rows with
-- object_type 'story_collection' (viewer sees, contributor adds stories and
-- edits their own, manager edits everything and the access itself); a new
-- collection grants Everyone→viewer so an unrestricted one behaves exactly
-- like the flat list, and removing that row is what restricts it. Collection
-- access OVERRIDES member visibility: a story in a restricted collection is
-- invisible to non-members everywhere (docs/stories-v2-proposal.md).
CREATE TABLE IF NOT EXISTS story_collections (
  id            TEXT PRIMARY KEY,
  title         TEXT NOT NULL,
  description   TEXT,
  cover_item_id TEXT REFERENCES library_items(id) ON DELETE SET NULL,
  created_by    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- A member's favorite stories — the same heart the gallery keeps in
-- item_saves, but stories aren't library items, so they save here. Rows
-- cascade with the story and with the account.
CREATE TABLE IF NOT EXISTS story_saves (
  story_id   TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (story_id, user_id)
);

-- Narration recorded or uploaded for a story: "grandma tells this part". Owned
-- by the story rather than referenced from the library — it exists for this
-- story and goes with it, which is why this cascades where every other story
-- reference deliberately does not.
--
-- The file lives in the thumbnail store under a 'narration' bucket, the same
-- arrangement gallery_music_tracks uses for slideshow beds.
CREATE TABLE IF NOT EXISTS story_audio (
  id               TEXT PRIMARY KEY,
  story_id         TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  storage_key      TEXT NOT NULL,
  title            TEXT,
  duration_seconds REAL,
  uploaded_by      TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_story_audio_story ON story_audio(story_id);

-- The video page's rows (docs/video-home-rows-plan.md): what each row asks the
-- video engine for, as JSON, never the titles themselves. owner '' is the
-- household's layout; none stored means the default rows.
CREATE TABLE IF NOT EXISTS video_home_layouts (
  owner      TEXT PRIMARY KEY,
  rows       TEXT NOT NULL,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- A person's own video page rows: a copy of the household's they changed. None
-- means they follow the household's (video_home_layouts) as it changes.
CREATE TABLE IF NOT EXISTS video_home_user_layouts (
  user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  rows       TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- A film or show home points at (Collections, My list), with what a card needs:
-- the catalog is the video engine's, but home answers "what is this, may this
-- person see it" from its own database, by the title's library. Taken from the
-- engine whenever the title is added somewhere (modules/library/video/refs.ts).
CREATE TABLE IF NOT EXISTS video_refs (
  kind       TEXT NOT NULL CHECK (kind IN ('movies', 'shows')),
  entity_id  TEXT NOT NULL,
  library_id TEXT NOT NULL,
  title      TEXT NOT NULL,
  year       INTEGER,
  poster     TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (kind, entity_id)
);
CREATE INDEX IF NOT EXISTS idx_video_refs_library ON video_refs(library_id);

-- Viewing profiles (docs/tv-profiles-plan.md): the household's ways of watching
-- video (Kids, Russian, Classic), set up by an admin on the video page and offered on
-- every TV and browser. A profile only ever narrows what the signed-in account sees:
-- libraries NULL is every video library that account may see, else a subset of them,
-- intersected with its own access on every request. rows NULL follows the household's
-- video page. restricted marks a profile the household PIN is needed to leave.
-- Migration 92 turned 4.73.1's per-account profiles into these.
CREATE TABLE IF NOT EXISTS viewing_profiles (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  avatar      TEXT NOT NULL,
  position    INTEGER NOT NULL DEFAULT 0,
  restricted  INTEGER NOT NULL DEFAULT 0 CHECK (restricted IN (0, 1)),
  libraries   TEXT,
  rows        TEXT,
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- A viewing profile's My list (P3): what Kids means to watch is Kids', whoever is
-- signed in. Goes with the profile. The person's own list is video_my_list.
CREATE TABLE IF NOT EXISTS video_profile_my_list (
  profile_id TEXT NOT NULL REFERENCES viewing_profiles(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('movies', 'shows')),
  entity_id  TEXT NOT NULL,
  added_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (profile_id, kind, entity_id)
);

-- "Email me when it's ready" for a film being prepared for download
-- (modules/library/video/copy-notices.ts). A row per title asked for; a batch is
-- one Download, told of in one email once none of it is still waiting.
CREATE TABLE IF NOT EXISTS video_copy_notices (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  batch      TEXT NOT NULL,
  item_id    TEXT NOT NULL,
  quality    INTEGER NOT NULL,
  title      TEXT NOT NULL,
  state      TEXT NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'ready', 'failed', 'skipped')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (user_id, batch, item_id, quality)
);

-- The household PIN for leaving a restricted viewing profile (modules/profiles/pins.ts).
-- One row at most; hashed like a password, set by an admin with their password.
-- failures and locked_until cap guesses with a remote.
CREATE TABLE IF NOT EXISTS viewing_profile_pin (
  id           INTEGER PRIMARY KEY CHECK (id = 1),
  pin_hash     TEXT NOT NULL,
  failures     INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  updated_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- My list: films and shows a person means to watch, newest first. Theirs alone.
CREATE TABLE IF NOT EXISTS video_my_list (
  user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind      TEXT NOT NULL CHECK (kind IN ('movies', 'shows')),
  entity_id TEXT NOT NULL,
  added_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (user_id, kind, entity_id)
);

-- The household's photos on the TV (docs/tv-photos-plan.md): slideshows and albums an
-- admin picked, in order, each with the profiles that see it. Exactly one of
-- slideshow_id / album_id is set, each at most once; a deleted slideshow or album leaves
-- the list with it. audience: 'everyone', 'grownups' (everyone but restricted profiles)
-- or 'chosen' with profile_ids (JSON array; '' stands for watching without a profile).
CREATE TABLE IF NOT EXISTS tv_photo_picks (
  id           TEXT PRIMARY KEY,
  slideshow_id TEXT REFERENCES gallery_slideshows(id) ON DELETE CASCADE,
  album_id     TEXT REFERENCES gallery_albums(id) ON DELETE CASCADE,
  position     INTEGER NOT NULL DEFAULT 0,
  audience     TEXT NOT NULL DEFAULT 'grownups' CHECK (audience IN ('everyone', 'grownups', 'chosen')),
  profile_ids  TEXT,
  created_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK ((slideshow_id IS NULL) <> (album_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tv_photo_picks_slideshow ON tv_photo_picks(slideshow_id) WHERE slideshow_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_tv_photo_picks_album ON tv_photo_picks(album_id) WHERE album_id IS NOT NULL;

-- One measurement a day of each folder home keeps files on (control panel v2's
-- Dashboard, docs/control-panel-v2-plan.md "Storage on the dashboard"): how full the
-- filesystem under it was, so the Dashboard can show how fast a drive is filling.
-- `mount` is the folder as this container sees it; mounts of one filesystem record
-- the same numbers. holds_json: [{kind, bytes}] for the places measured that day,
-- bytes null while a folder had not been counted yet. Kept for 400 days.
CREATE TABLE IF NOT EXISTS storage_samples (
  day         TEXT NOT NULL,
  mount       TEXT NOT NULL,
  total_bytes INTEGER NOT NULL,
  free_bytes  INTEGER NOT NULL,
  holds_json  TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY (day, mount)
);

-- Saved diagnostics reports (Diagnostics › Saved reports): the text exactly as the
-- admin saved it from the report window, with the private details they chose to
-- include (none unless switched on). The last 10 are kept; saving an eleventh
-- drops the oldest. created_by, like activity_logs: a deleted account leaves its
-- reports behind. parts_json: the report's section keys ("system",
-- "container:video" …); hidden_json: the kinds left out ("people", "paths" …).
CREATE TABLE IF NOT EXISTS diagnostic_reports (
  id          TEXT PRIMARY KEY,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  created_by  TEXT,
  span        TEXT NOT NULL CHECK (span IN ('hour', 'day', 'week')),
  parts_json  TEXT NOT NULL DEFAULT '[]',
  hidden_json TEXT NOT NULL DEFAULT '[]',
  text        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_diagnostic_reports_created ON diagnostic_reports(created_at);

-- ── Documents (docs/documents-plan.md) ────────────────────────────────────────
-- A document library holds papers: PDFs and scanned page images. What the app
-- knows about what is IN one — file names, titles, dates, the text of every
-- page, which category and tags a document has — is NOT in this database: it
-- lives in the documents database, a file of its own that can be encrypted
-- (db/documents-database.ts has the tables). Here a document is an opaque
-- library_items row, and what follows is the little that is not secret.

-- Document categories (docs/documents-plan.md): what kind of paper a document is —
-- Taxes, Medical, Insurance. One per document, from a list an administrator
-- keeps, like a book's primary category; free-form tags sit on top (taggables).
-- A list of its own, apart from the book categories: those are genres, with
-- pictures and scanner keywords, and neither list makes sense in the other.
CREATE TABLE IF NOT EXISTS document_categories (
  id         TEXT PRIMARY KEY,
  key        TEXT NOT NULL UNIQUE,          -- the name, normalised: one "Taxes"
  name       TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- A category's retention rule (docs/documents-plan.md, "Document lifecycle", L3):
-- how long a document of this kind is kept, for documents set to "Follow its
-- category". A rule like "Taxes: 7 years after the date on the paper" says
-- nothing about any one document, so it lives here beside the names; which
-- documents follow it is in the documents database. No row: no rule.
CREATE TABLE IF NOT EXISTS document_category_retention (
  category_id      TEXT PRIMARY KEY REFERENCES document_categories(id) ON DELETE CASCADE,
  retention_from   TEXT NOT NULL CHECK (retention_from IN ('expiry', 'archive', 'paper', 'added')),
  retention_months INTEGER NOT NULL DEFAULT 0 CHECK (retention_months >= 0),
  retention_days   INTEGER NOT NULL DEFAULT 0 CHECK (retention_days >= 0),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- A category's icon (a key from the web app's category icon set, as a book
-- category's categories.icon). Its own table so databases made before it need
-- no new column. No row: the default icon.
CREATE TABLE IF NOT EXISTS document_category_icons (
  category_id TEXT PRIMARY KEY REFERENCES document_categories(id) ON DELETE CASCADE,
  icon        TEXT NOT NULL
);

-- An ENCRYPTED document library (docs/documents-plan.md, 2.3, phase E2): a row
-- here is what makes a library one. Its key, wrapped by the documents key
-- (app_settings, documents.encryption); useless without that key unlocked.
CREATE TABLE IF NOT EXISTS document_library_keys (
  library_id TEXT PRIMARY KEY REFERENCES libraries(id) ON DELETE CASCADE,
  wrapped_key TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);



