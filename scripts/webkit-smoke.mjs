// Safari smoke test: opens the main pages in WebKit — the engine behind every
// browser on an iPhone or iPad — and fails when one of them throws, logs an
// error, gets a 5xx from the server, or never draws anything.
//
// It is NOT a real iPhone. Playwright's WebKit build has no home-screen (PWA)
// mode, no Safari HLS and no real touch; it catches the engine's own
// differences (missing APIs, CSS, date parsing) before a phone has to.
//
// The dev server has to be running (`npm run dev`), as for `docs:shots`. A
// short-lived admin session is minted straight into the dev database so signed-in
// pages render, and deleted again on the way out.
//
//   npm run test:webkit                     # every page, iPhone and iPad
//   npm run test:webkit -- gallery control  # only pages whose path has these
//   BASE=http://localhost:4000 npm run test:webkit
//   HEADED=1 npm run test:webkit            # watch it
//
// One-time setup on a new machine: `npx playwright install webkit`.
/* global document -- the waitForFunction and evaluate callbacks run in the page */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { webkit, devices } from "playwright";

const ROOT = path.join(import.meta.dirname, "..");
const DB_PATH = process.env.DB_PATH ?? path.join(ROOT, "data", "db", "isputnik.sqlite");
const BASE = (process.env.BASE ?? "http://localhost:5173").replace(/\/$/, "");
const SETTLE_MS = Number(process.env.SETTLE_MS ?? 1500);
const DEVICE_NAME = "webkit-smoke";

// The phone layout (four-tab bar, ≤740px) and the iPad's top-bar layout. Not
// "iPad (gen 11)": Playwright gives it a 656px viewport, under the phone
// breakpoint, so it would only test the phone layout again.
//
// iPadOS Safari asks for desktop sites by default and so says it is a Mac, with
// touch. Send what it sends, so code that guesses the device from the user agent
// meets the real thing here rather than on someone's iPad.
const IPAD_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 "
  + "(KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const PROFILES = [
  { name: "iPhone", device: devices["iPhone 16"] },
  { name: "iPad", device: { ...devices["iPad Pro 11"], userAgent: IPAD_UA } }
];

// The pages people actually open. A section that is turned off (no video
// engine, no ebooks library) still has to render something without throwing.
const PAGES = [
  { path: "/login", auth: false },
  { path: "/" },
  { path: "/gallery" },
  { path: "/videos" },
  { path: "/audiobooks" },
  { path: "/ebooks" },
  { path: "/documents" },
  { path: "/stories" },
  { path: "/family" },
  { path: "/tags" },
  { path: "/collections" },
  { path: "/profile" },
  { path: "/profile/security" },
  { path: "/control" },
  { path: "/control/members" },
  { path: "/control/apps/gallery/setup" },
  { path: "/control/settings/storage" }
];

// Console noise that says nothing about the app: a resource the browser could
// not fetch is reported again, better, by the response listener below.
const IGNORED_CONSOLE = [/^Failed to load resource/];

function mintSession() {
  // The driver is a dependency of the server workspace, not of the repo root.
  const require = createRequire(new URL("../apps/server/package.json", import.meta.url));
  const Database = require("better-sqlite3");
  if (!fs.existsSync(DB_PATH)) throw new Error(`No database at ${DB_PATH}`);
  const db = new Database(DB_PATH);
  const admin = db.prepare("SELECT id FROM users WHERE role = 'admin' AND deleted_at IS NULL LIMIT 1").get();
  if (!admin) throw new Error("No admin account — complete first-run setup first.");
  const token = crypto.randomBytes(24).toString("hex");
  db.prepare(`
    INSERT INTO sessions (id, token_hash, user_id, expires_at, device_name)
    VALUES (?, ?, ?, ?, ?)
  `).run(
    `${DEVICE_NAME}-${Date.now()}`,
    crypto.createHash("sha256").update(token).digest("hex"),
    admin.id,
    new Date(Date.now() + 3600_000).toISOString(),
    DEVICE_NAME
  );
  return {
    token,
    release: () => {
      db.prepare("DELETE FROM sessions WHERE device_name = ?").run(DEVICE_NAME);
      db.close();
    }
  };
}

async function visit(context, page, problems, warnings) {
  const tab = await context.newPage();
  const fail = (msg) => problems.push(msg);
  tab.on("pageerror", (err) => fail(`uncaught ${err.name}: ${err.message}`));
  tab.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (!IGNORED_CONSOLE.some((re) => re.test(text))) fail(`console.error: ${text}`);
  });
  tab.on("response", (res) => {
    const status = res.status();
    const url = res.url().replace(BASE, "");
    if (status >= 500) fail(`HTTP ${status} ${url}`);
    else if (status >= 400 && status !== 401) warnings.push(`HTTP ${status} ${url}`);
  });

  try {
    await tab.goto(`${BASE}${page.path}`, { waitUntil: "load", timeout: 30_000 });
    // A render error unmounts the whole tree, so an empty #root after load is
    // the clearest sign the page crashed.
    await tab.waitForFunction(
      () => (document.getElementById("root")?.childElementCount ?? 0) > 0,
      null,
      { timeout: 15_000 }
    ).catch(() => fail("the page never rendered"));
    await tab.waitForTimeout(SETTLE_MS);
    if (page.auth !== false && new URL(tab.url()).pathname.startsWith("/login")) {
      fail("sent to the sign-in page — the session was not accepted");
    }
    const rendered = await tab.evaluate(() => (document.getElementById("root")?.childElementCount ?? 0) > 0);
    if (!rendered) fail("the page went blank after loading");
  } catch (err) {
    fail(err.message.split("\n")[0]);
  } finally {
    await tab.close();
  }
}

async function main() {
  const filters = process.argv.slice(2);
  const pages = filters.length > 0
    ? PAGES.filter((p) => filters.some((f) => p.path.includes(f)))
    : PAGES;
  if (pages.length === 0) {
    console.error(`Nothing matched. Pages:\n  ${PAGES.map((p) => p.path).join("\n  ")}`);
    process.exit(1);
  }

  const health = await fetch(`${BASE}/`, { redirect: "manual" }).catch(() => null);
  if (!health) throw new Error(`${BASE} is not responding — is \`npm run dev\` running?`);

  const session = pages.some((p) => p.auth !== false) ? mintSession() : null;
  const browser = await webkit.launch({ headless: !process.env.HEADED });
  const { hostname } = new URL(BASE);
  let failed = 0;
  try {
    for (const profile of PROFILES) {
      console.log(`\n${profile.name} (${profile.device.viewport.width}×${profile.device.viewport.height})`);
      for (const page of pages) {
        const context = await browser.newContext({
          ...profile.device,
          locale: "en-US",
          // The PWA's service worker would answer from its precache on a built
          // site; always talk to the server.
          serviceWorkers: "block"
        });
        await context.addInitScript(() => {
          try { localStorage.setItem("isputnik-language", "en"); } catch { /* private mode */ }
        });
        if (page.auth !== false) {
          await context.addCookies([{
            name: "isputnik_sid", value: session.token, domain: hostname, path: "/", httpOnly: true
          }]);
        }
        const problems = [];
        const warnings = [];
        await visit(context, page, problems, warnings);
        await context.close();

        const unique = (list) => [...new Set(list)];
        if (problems.length > 0) {
          failed += 1;
          console.log(`  ✗ ${page.path}`);
          for (const p of unique(problems)) console.log(`      ${p}`);
        } else {
          console.log(`  ✓ ${page.path}`);
        }
        if (process.env.VERBOSE) for (const w of unique(warnings)) console.log(`      (${w})`);
      }
    }
  } finally {
    await browser.close();
    session?.release();
  }

  const total = pages.length * PROFILES.length;
  console.log(`\n${total - failed}/${total} passed in WebKit.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => { console.error(err.message); process.exit(1); });
