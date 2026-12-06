// Static proposal screens only: the Device Sync setup wizard (docs/photo-sync-plan.md).
// No application API, account or database is used. Example addresses throughout.
// Run: node docs/mockups/device-sync-setup/render.mjs
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const dir = import.meta.dirname;
const css = `
*{box-sizing:border-box}
body{margin:0;background:#0b1520;color:#dbe6ee;font:15px/1.5 'Segoe UI',Arial,sans-serif}
.app{display:grid;grid-template-columns:230px 1fr;min-height:100vh}
.side{background:#0a131c;border-right:1px solid #1b2b3a;padding:18px 14px;color:#8ea3b5;font-weight:600}
.side .brand{color:#e8f0f6;font-weight:800;font-size:17px;margin:4px 8px 26px}
.side div{padding:9px 10px;border-radius:8px;margin:2px 0}
.side .on{background:#132433;color:#e8f0f6}.side .sub{padding-left:26px;font-weight:500;font-size:13.5px}
.side .sub.on{background:#18293a}
.work{padding:26px 44px;position:relative}
.crumbs{color:#8ea3b5;font-size:13px}.tabs{display:flex;gap:24px;margin:14px 0 18px;border-bottom:1px solid #1e3142}
.tabs span{padding:8px 0;color:#8ea3b5;font-weight:600}.tabs .on{color:#58c3d0;border-bottom:2px solid #58c3d0}
h1{font-size:30px;margin:0 0 2px;letter-spacing:-.5px}.lead{color:#8ea3b5;margin:0 0 20px}
.card{background:#122130;border:1px solid #20354a;border-radius:12px;padding:18px 20px}
.muted{color:#8ea3b5}.small{font-size:13px}
.btn{display:inline-flex;align-items:center;gap:7px;border:1px solid #2b4459;background:#162a3b;color:#dbe6ee;border-radius:9px;padding:9px 16px;font-weight:650;font-size:14px}
.btn.primary{background:#45b3c1;border-color:#45b3c1;color:#06222a}.btn.text{background:transparent;border-color:transparent;color:#a9bccb}
.btn.compact{padding:6px 12px;font-size:13px}
.banner{display:flex;align-items:center;gap:18px;background:linear-gradient(90deg,#13303a,#122130);border:1px solid #2a5260;border-radius:12px;padding:18px 20px;margin-bottom:18px}
.banner .ico{width:44px;height:44px;border-radius:11px;background:#1b4350;display:grid;place-items:center;font-size:22px}
.banner h3{margin:0;font-size:17px}.banner p{margin:2px 0 0;color:#a9c2cc;font-size:14px}.banner .btn{margin-left:auto}
.tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:18px}
.tile{background:#122130;border:1px solid #20354a;border-radius:10px;padding:12px 16px}.tile small{color:#8ea3b5}.tile b{display:block;font-size:22px}
.tile.warn b{color:#e0b25a}
.ghost{opacity:.45}
.list .row{display:flex;align-items:center;gap:12px;padding:12px 0;border-top:1px solid #1e3142}.list .row:first-of-type{border-top:0}
.list h4{margin:0 0 6px;font-size:12px;letter-spacing:1.2px;color:#8ea3b5;text-transform:uppercase}
/* the wizard */
.scrim{position:fixed;inset:0;background:rgba(3,8,13,.66)}
.modal{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:1000px;max-height:900px;background:#101d2a;border:1px solid #2a4257;border-radius:16px;box-shadow:0 30px 80px rgba(0,0,0,.55);display:grid;grid-template-columns:250px 1fr;overflow:hidden}
.rail{background:#0d1823;border-right:1px solid #1e3142;padding:22px 16px}
.rail .title{font-weight:800;font-size:17px;margin:0 6px 18px;display:flex;gap:9px;align-items:center}
.st{display:flex;gap:11px;padding:10px 10px;border-radius:9px;color:#8ea3b5;margin-bottom:3px}
.st i{font-style:normal;width:24px;height:24px;border-radius:50%;border:1.5px solid #3a5468;display:grid;place-items:center;font-size:12px;font-weight:700;flex:none}
.st b{display:block;font-size:14px;color:inherit}.st small{display:block;font-size:12px;color:#6f879b}
.st.done{color:#bfe9e1}.st.done i{background:#1f5551;border-color:#1f5551;color:#9de6cf}
.st.on{background:#15303a;color:#e8f6f7}.st.on i{border-color:#58c3d0;color:#58c3d0}
.body{padding:26px 30px 0;display:flex;flex-direction:column;min-height:640px}
.eyebrow{color:#58c3d0;font-size:12px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase}
.body h2{font-size:24px;margin:6px 0 6px;letter-spacing:-.3px}.body .intro{color:#a3b7c7;margin:0 0 18px;max-width:640px}
.foot{margin-top:auto;display:flex;align-items:center;gap:10px;padding:16px 0 20px;border-top:1px solid #1e3142}
.foot .grow{flex:1}
.why{background:#13283a;border:1px solid #284459;border-radius:10px;padding:12px 14px;color:#b9cad6;font-size:13.5px;margin:14px 0}
.why b{color:#dfeaf2}
.flow{display:flex;align-items:stretch;gap:0;margin:6px 0 18px}
.node{flex:1;background:#132536;border:1px solid #24405a;border-radius:11px;padding:14px 12px;text-align:center}
.node .big{font-size:26px}.node b{display:block;margin-top:4px}.node small{color:#8ea3b5;font-size:12.5px}
.node.lock{border-color:#2f6a72;background:#123039}
.arrow{width:34px;display:grid;place-items:center;color:#5d7c92;font-size:20px}
.facts{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.fact{background:#122130;border:1px solid #20354a;border-radius:10px;padding:12px 14px}.fact b{display:block;margin-bottom:3px}.fact span{color:#9fb3c3;font-size:13.5px}
.opt{display:flex;gap:12px;align-items:flex-start;background:#122130;border:1px solid #20354a;border-radius:11px;padding:13px 15px;margin-bottom:9px}
.opt.sel{border-color:#45b3c1;background:#12303a}
.opt .mark{width:20px;height:20px;border-radius:50%;border:2px solid #4a6478;flex:none;margin-top:2px}
.opt.sel .mark{border-color:#58c3d0;box-shadow:inset 0 0 0 4px #12303a;background:#58c3d0}
.opt .box{width:20px;height:20px;border-radius:5px;border:2px solid #4a6478;flex:none;margin-top:2px;display:grid;place-items:center;font-size:13px;font-weight:800}
.opt.sel .box{background:#58c3d0;border-color:#58c3d0;color:#06222a}
.opt b{display:block}.opt span{color:#9fb3c3;font-size:13.5px}
.opt .tag{margin-left:auto;align-self:center;font-size:12px;font-weight:700;color:#9de6cf;background:#17403b;border-radius:20px;padding:3px 10px;white-space:nowrap}
.opt .tag.here{color:#ffd99a;background:#3a301c}
.label{font-size:13px;font-weight:650;margin:14px 0 6px;color:#c6d4df}
.field{background:#0b1621;border:1px solid #2f475c;border-radius:8px;padding:10px 13px;color:#dbe6ee;display:flex;justify-content:space-between}
.field.ph{color:#5f778b}
.seg{display:inline-flex;border:1px solid #2b4459;border-radius:9px;overflow:hidden}
.seg span{padding:8px 15px;font-weight:600;font-size:14px;color:#a9bccb;border-left:1px solid #2b4459}.seg span:first-child{border-left:0}
.seg .on{background:#1d4450;color:#e8f6f7}
.two{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.addr{background:#0b1621;border:1px solid #2f475c;border-radius:10px;padding:12px 14px;display:grid;grid-template-columns:120px 1fr;gap:6px 12px;font-size:14px}
.addr dt{color:#8ea3b5}.addr dd{margin:0;font-family:Consolas,monospace;color:#e8f0f6}
.ok{color:#7fe0c4}.warnc{color:#e0b25a}
.checks>div{display:flex;gap:12px;align-items:flex-start;padding:11px 0;border-top:1px solid #1e3142}.checks>div:first-child{border-top:0;padding-top:0}.checks>div:last-child{padding-bottom:0}
.checks .ok{font-weight:800}
.done-hero{background:#15352f;border:1px solid #2f6152;border-radius:12px;padding:18px 20px;margin-bottom:16px}
.done-hero h3{margin:0 0 4px;color:#a8ecd9;font-size:19px}.done-hero p{margin:0;color:#c3dbd5}
.note{font-size:12px;color:#6f879b;margin-top:8px}
`;

const steps = [
  ['How it works', 'Over home Wi-Fi only'],
  ['Where photos go', 'A library for each member'],
  ['Which networks', 'The lock on backups'],
  ['The address', 'What phones are told'],
  ['Done', 'Add a phone']
];
const rail = (at) => `<aside class="rail"><div class="title">📱 Set up phone backup</div>${steps.map(([b, s], i) =>
  `<div class="st ${i < at ? 'done' : i === at ? 'on' : ''}"><i>${i < at ? '✓' : i + 1}</i><div><b>${b}</b><small>${s}</small></div></div>`).join('')}
  <div class="note" style="margin:18px 8px 0">Nothing is saved until the last step. Close it any time; Device Sync stays as it was.</div></aside>`;
const foot = (at, next) => `<div class="foot">${at > 0 ? '<span class="btn text">← Back</span>' : ''}<span class="grow"></span><span class="btn">Cancel</span><span class="btn primary">${next}</span></div>`;

// The page behind: Device Sync while phone backup is off.
const page = (dim) => `<div class="app ${dim ? '' : ''}"><nav class="side"><div class="brand">🛰 iSputnik</div><div>Home</div><div>Dashboard</div><div>Infrastructure</div><div>Libraries &amp; Scanning</div><div class="on">Applications</div><div class="sub on">Gallery</div><div class="sub">Videos</div><div class="sub">Ebooks</div><div class="sub">Audiobooks</div><div class="sub">Documents</div><div>Security &amp; Members</div><div>System Settings</div></nav>
<main class="work"><div class="crumbs">← Back │ Applications › Gallery</div><div class="tabs"><span>Overview</span><span class="on">Device Sync</span><span>Settings</span></div>
<h1>Device Sync</h1><p class="lead">Members' phones back up their photos to this server.</p>
<div class="banner"><div class="ico">📱</div><div><h3>Phone backup is off</h3><p>Five short steps: where photos go, which networks may send them, and what phones are told.</p></div><span class="btn primary">Set up phone backup</span></div>
<div class="tiles"><div class="tile"><small>Phones</small><b>0</b></div><div class="tile"><small>Personal libraries</small><b>Off</b></div><div class="tile"><small>Last backup</small><b>Never</b></div><div class="tile warn"><small>Phone backup</small><b>Off</b><small>needs a network</small></div></div>
<div class="two"><div class="card list"><h4>Allowed networks</h4><div class="row muted">＋ Add network</div><div class="row warnc">No network yet: phones can't back up from anywhere</div></div>
<div class="card list"><h4>Server address</h4><div class="row"><span>🔗</span><div><b>The address each member uses</b><div class="small muted">Shown to members from home · set one to override</div></div><span class="btn compact" style="margin-left:auto">Set address</span></div></div></div>
<p class="small muted" style="margin-top:14px">Every setting stays on this page after the wizard; it only walks through them once.</p></main></div>`;

const wizard = (at, html, next) => `${page(true)}<div class="scrim"></div><div class="modal">${rail(at)}<section class="body">${html}${foot(at, next)}</section></div>`;

const pages = {
  '0-entry': page(false),
  '1-how': wizard(0, `<div class="eyebrow">Step 1 of 5</div><h2>How phone backup works</h2>
<p class="intro">Each member's phone sends new photos to this server with the free PhotoSync app. Nothing goes through the internet: the phone has to be on your home Wi-Fi, or on a VPN into it.</p>
<div class="flow"><div class="node"><div class="big">📱</div><b>Phone</b><small>PhotoSync, its own password</small></div><div class="arrow">→</div>
<div class="node lock"><div class="big">🏠</div><b>Home network</b><small>Wi-Fi or a VPN you list — the lock</small></div><div class="arrow">→</div>
<div class="node"><div class="big">🛰</div><b>iSputnik</b><small>Checks room left, skips repeats</small></div><div class="arrow">→</div>
<div class="node"><div class="big">🖼</div><b>Their library</b><small>Private to that member</small></div></div>
<div class="facts"><div class="fact"><b>Private by default</b><span>A member's photos go into their own library. You see how big it is, never what is in it.</span></div>
<div class="fact"><b>One password per phone</b><span>Lost a phone? Revoke it alone; the others keep backing up.</span></div>
<div class="fact"><b>Mobile data is refused</b><span>Photos wait on the phone until it is home again, then go in one batch.</span></div>
<div class="fact"><b>Members set up their own phones</b><span>Once you finish here, each member adds a phone from Profile › My library.</span></div></div>`, 'Continue →'),
  '2-where': wizard(1, `<div class="eyebrow">Step 2 of 5</div><h2>Where photos go</h2>
<p class="intro">Each member gets a private photo library the first time they add a phone. Choose the folder that holds them and how big each may grow.</p>
<div class="opt sel"><span class="box">✓</span><div><b>Members may have a personal library</b><span>Made for them when they add their first phone. Off: phones back up only into libraries you give them.</span></div><span class="tag">Recommended</span></div>
<div class="label">Library location</div>
<div class="opt sel"><span class="mark"></span><div><b>/media/photos</b><span>Your Photos share · 3.1 TB free · Gallery's libraries already live here</span></div><span class="tag">Found</span></div>
<div class="opt"><span class="mark"></span><div><b>/media/backup</b><span>12.4 TB free</span></div></div>
<div class="opt"><span class="mark"></span><div><b>Another folder…</b><span>Browse the folders this container can see</span></div></div>
<div class="note" style="margin:2px 0 0">Each member's library is a folder under it: <code>/media/photos/Phones/Anna</code>.</div>
<div class="label">Size limit for each library</div>
<div class="seg"><span>No limit</span><span class="on">100 GB</span><span>250 GB</span><span>Custom…</span></div>
<div class="why"><b>Why a limit?</b> A phone backs up everything it has, videos too. A limit stops one phone filling the disk; the member is warned at 90% and backups pause at the limit.</div>`, 'Continue →'),
  '3-networks': wizard(2, `<div class="eyebrow">Step 3 of 5</div><h2>Which networks may send photos</h2>
<p class="intro">A phone is let in only from a network on this list. This is what keeps backups at home: the same phone on mobile data, or at a café, is refused.</p>
<div class="opt sel"><span class="box">✓</span><div><b>Your home network · 192.168.2.0/24</b><span>Where you are now: this browser is at 192.168.2.37, so your phones on the same Wi-Fi are too</span></div><span class="tag here">You are here</span></div>
<div class="label">Also from your trusted networks</div>
<div class="opt"><span class="box"></span><div><b>WireGuard VPN · 10.8.0.0/24</b><span>Lets phones back up away from home, over the VPN</span></div></div>
<div class="opt"><span class="box"></span><div><b>Guest Wi-Fi · 192.168.30.0/24</b><span>Usually left off</span></div></div>
<div class="label">Another range (optional)</div>
<div class="field ph"><span>e.g. 10.10.0.0/24 — with its size</span></div>
<div class="why"><b>Separate from sign-in.</b> Listing a VPN here lets phones back up from it; it doesn't skip two-factor sign-in or lockout for anyone. You can change this list later on Device Sync.</div>`, 'Continue →'),
  '4-address': wizard(3, `<div class="eyebrow">Step 4 of 5</div><h2>What phones are told</h2>
<p class="intro">PhotoSync doesn't find the server on its own: it needs a server and a port, typed in once. iSputnik runs in a container, which can't see the address your network gives the server. Your browser can: it just reached it.</p>
<div class="opt sel"><span class="mark"></span><div style="flex:1"><b>The address each member opens iSputnik at</b><span>Shown to each member on their setup card, from home only. For you that is:</span>
<dl class="addr" style="margin-top:10px"><dt>Server</dt><dd>photos.example.org</dd><dt>Port</dt><dd>443</dd><dt>SSL</dt><dd>On</dd></dl></div><span class="tag" style="align-self:flex-start">Recommended</span></div>
<div class="opt"><span class="mark"></span><div style="flex:1"><b>One address for every phone</b><span>When phones should use another, such as the server's own IP rather than a domain name</span>
<div class="field ph" style="margin-top:9px"><span>http://192.168.2.10:4000</span></div></div></div>
<div class="why"><b>Using a domain name?</b> Phones on your Wi-Fi must reach it inside the house — through local DNS, or a router that loops it back — and the proxy must pass on the phone's own address. If a phone is refused, Device Sync shows the address it came from.</div>`, 'Continue →'),
  '5-done': wizard(4, `<div class="eyebrow">Step 5 of 5</div><h2>Ready to turn on</h2>
<p class="intro">Check what will be saved. Everything here can be changed later on Device Sync.</p>
<div class="card checks"><div><span class="ok">✓</span><div><b>Personal libraries</b><div class="small muted">On · in /media/photos · up to 100 GB each</div></div></div>
<div><span class="ok">✓</span><div><b>Allowed networks</b><div class="small muted">Home network 192.168.2.0/24</div></div></div>
<div><span class="ok">✓</span><div><b>Server address</b><div class="small muted">Each member's own · photos.example.org, port 443, SSL on for you</div></div></div></div>
<div class="done-hero" style="margin-top:16px"><h3>Next: add your own phone</h3><p>Try it on one phone before you tell the family. The setup card shows what to type into PhotoSync and says when the first photo arrives.</p></div>
<div class="small muted">Members find it in Profile › My library › Phones. Device Sync shows each phone and when it last backed up.</div>`, 'Turn on and add my phone')
};

const shell = (title, body) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>${title} — Device Sync setup (proposal)</title><style>${css}</style><body>${body}</body></html>`;
for (const [name, body] of Object.entries(pages)) fs.writeFileSync(path.join(dir, `${name}.html`), shell(name, body));

const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
if (!chrome) throw new Error('Chrome or Edge is required to render these local mockups.');
for (const name of Object.keys(pages)) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'isputnik-mockup-'));
  const out = path.join(dir, `${name}.png`);
  const result = spawnSync(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, '--hide-scrollbars', '--window-size=1440,980', `--screenshot=${out}`, pathToFileURL(path.join(dir, `${name}.html`)).href], { windowsHide: true, timeout: 45000, encoding: 'utf8' });
  if (result.error || result.status !== 0 || !fs.existsSync(out)) throw new Error(`Capture failed: ${name}: ${result.error ?? result.stderr}`);
  console.log(`Rendered ${name}.png`);
}
