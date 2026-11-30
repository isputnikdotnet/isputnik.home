import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd().includes(path.join("apps", "server"))
  ? path.resolve(process.cwd(), "..", "..")
  : process.cwd();
const packageInfo = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8")) as {
  version: string;
  // The release stage ("beta"), shown beside the version. Kept out of the version
  // string on purpose: a "-beta" suffix would stop docker.yml moving `latest`, and
  // leaving the stage is then a one-line change rather than a version scheme change.
  stage?: string;
  description: string;
};

// APP_URL is the operator's own statement of how the app is reached, and it's the
// only thing the process knows about its own scheme: TLS terminates at a proxy, so
// every request arrives over plain http regardless of how the visitor got there.
// Both HTTPS behaviours below hang off it, so neither can fire on a plain-http LAN
// deployment — the default, which has to keep working.
const appUrlIsHttps = (process.env.APP_URL ?? "").startsWith("https://");

// Secure cookies are never sent over plain http, so getting this wrong doesn't
// degrade the deployment — it locks everyone out of it: the session and CSRF
// cookies are dropped by the browser and sign-in fails outright.
//
//   true / false  the operator decides, and is obeyed
//   unset         production defaults to secure, as it always has
//   anything else follows APP_URL, the same signal HSTS and the redirect use
//
// That last line is the important one. The Unraid template shipped "auto",
// described as automatic HTTPS detection, and no such branch existed: being
// neither "true" nor "false" it fell into the production default and turned
// secure cookies ON for exactly the plain-http home installs that cannot use
// them. Unrecognised values now resolve the way "auto" always claimed to,
// which repairs those installs on update instead of only new ones.
function resolveCookieSecure(): boolean {
  const value = (process.env.COOKIE_SECURE ?? "").trim().toLowerCase();
  if (value === "true") return true;
  if (value === "false") return false;
  if (value === "") return process.env.NODE_ENV === "production";
  return appUrlIsHttps;
}

const dbPath = process.env.DB_PATH ?? path.join(rootDir, "data", "db", "isputnik.sqlite");

export const config = {
  host: process.env.HOST ?? "127.0.0.1",
  port: Number(process.env.PORT ?? 4000),
  appUrl: process.env.APP_URL ?? "http://127.0.0.1:5173",
  staticPath: process.env.STATIC_PATH ?? "",
  dbPath,
  thumbnailPath: process.env.THUMBNAIL_PATH ?? "",
  metadataPath: process.env.METADATA_PATH ?? "",
  // Beside the database's folder when BACKUP_PATH is unset: <app>/data/backups on a
  // bare install, /config/backups in Docker since the image stopped setting the
  // variable (docs/system-data-plan.md). A backups folder of its own or system data
  // wins over this once chosen (core/system-data.ts).
  backupPath: process.env.BACKUP_PATH ?? path.join(path.dirname(path.dirname(dbPath)), "backups"),
  backupRetention: Number(process.env.BACKUP_RETENTION ?? 10),
  cookieSecure: resolveCookieSecure(),
  // HSTS=false opts out where the reverse proxy sends its own header.
  hsts: appUrlIsHttps && process.env.HSTS !== "false",
  // Redirect http → https. Opts out separately from HSTS: a proxy that already
  // redirects is a different situation from one that already sends HSTS, and an
  // operator can have either without the other.
  httpsRedirect: appUrlIsHttps && process.env.HTTPS_REDIRECT !== "false",
  sessionDays: Number(process.env.SESSION_DAYS ?? 14),
  // A linked display gets a much longer session than a browser does, because the
  // alternative is a wall screen that signs itself out every fortnight and needs
  // someone with a remote control — the exact chore the feature exists to remove.
  // Affordable because the session is named, listed in Profile → Security, emailed
  // to its owner at creation, revocable in one click, and barred from admin routes.
  deviceSessionDays: Number(process.env.DEVICE_SESSION_DAYS ?? 365),
  inviteDays: Number(process.env.INVITE_DAYS ?? 7),
  // How far back the "Prune the activity log" job (off by default) keeps the
  // activity log and sign-in attempts — the two tables that hold visitor IPs.
  activityLogRetentionDays: Math.max(1, Number(process.env.ACTIVITY_LOG_RETENTION_DAYS ?? 365) || 365),
  // The games (isputnik.games, a container of its own) reached through this server
  // at /games — docs/games-platform-plan.md. Unset = no games, no nav entry. The
  // secret signs every forwarded request so the games server knows it is this
  // server, and nobody else, telling it who is signed in.
  gamesUrl: (process.env.GAMES_URL ?? "").trim().replace(/\/+$/, ""),
  gamesGatewaySecret: (process.env.GAMES_GATEWAY_SECRET ?? "").trim(),
  // The video engine (isputnik.video) behind /video — docs/video-architecture.md.
  // Unset = no video libraries. Its secret is usually paired on Settings › Apps;
  // set here, it wins.
  videoUrl: (process.env.VIDEO_URL ?? "").trim().replace(/\/+$/, ""),
  videoGatewaySecret: (process.env.VIDEO_GATEWAY_SECRET ?? "").trim(),
  // The face engine (isputnik.faces) behind /faces — docs/face-engine-plan.md.
  // Unset = faces are found in this process, while the image still carries the
  // models. Its secret is usually paired on Settings › Apps; set here, it wins.
  facesUrl: (process.env.FACES_URL ?? "").trim().replace(/\/+$/, ""),
  facesGatewaySecret: (process.env.FACES_GATEWAY_SECRET ?? "").trim(),
  version: packageInfo.version,
  stage: packageInfo.stage ?? null,
  description: packageInfo.description
};

// Where the MFA encryption key file lives when MFA_ENCRYPTION_KEY isn't set: beside
// the database, so it travels with the data folder. It is named here rather than in
// core/mfa.ts because three unrelated places need it — the key loader, the backup
// writer and the restore applier in db.ts — and db.ts must not pull otplib into the
// startup path just to ask where a file is.
export function mfaKeyFilePath(): string {
  return path.join(path.dirname(config.dbPath), "mfa.key");
}

// Where "remember on this server" keeps the key that lets document encryption
// unlock itself at start (modules/library/document/keys/lock.ts). Beside the
// database, like mfa.key — and unlike mfa.key it is NEVER put in a backup: a
// backup must hold wrapped keys only. Nothing in modules/backups may name it.
export function documentsKeyFilePath(): string {
  return besideDatabase("documents.key");
}

// A file that lives beside the main database. With the database in memory (the
// test suite) there is no "beside": such a file goes in the working directory
// under a name of this process's own, since test files run side by side there.
const IN_MEMORY_TAG = `${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
export function besideDatabase(name: string): string {
  return config.dbPath === ":memory:"
    ? path.join(process.cwd(), `${IN_MEMORY_TAG}-${name}`)
    : path.join(path.dirname(config.dbPath), name);
}
