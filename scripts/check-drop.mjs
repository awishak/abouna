// Drives the show card and watchabouna.com/drop in the installed Google Chrome at phone and laptop widths:
// the card shows on the front page with ?card=1 (Dropbox and Info; Support only with a link set), an empty
// send is refused, a message with a picture goes through, the row has the words, the picture and nothing the
// page could have made up, then the two design rules on every screen (nothing under 13px, every text colour
// at 4.5:1 or better). The test rows and pictures it writes are removed at the end with the service key.
// Screenshots land in mockups/drop/.
//
// Needs scripts/dev.mjs running first:
//   node scripts/dev.mjs &
//   node scripts/check-drop.mjs
// Playwright is borrowed from ../fieldtime.
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outdir = process.argv[2] || join(root, 'mockups', 'drop');
await mkdir(outdir, { recursive: true });
const require = createRequire(join(root, '..', 'fieldtime', 'package.json'));
const { chromium } = require('playwright');
const base = process.env.BASE || 'http://127.0.0.1:8771';

const CONTRAST = `(() => {
  const lum = (r, g, b) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const rgb = (s) => { const m = s.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(',').map(Number); if (p.length > 3 && p[3] < 0.5) return null; return p.slice(0, 3); };
  const out = [];
  for (const el of document.querySelectorAll('#showcard *, main *')) {
    if (!Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden' || !el.offsetParent) continue;
    const fg = rgb(cs.color); if (!fg) continue;
    let bg = null, p = el;
    while (p && !bg) { bg = rgb(getComputedStyle(p).backgroundColor); p = p.parentElement; }
    if (!bg) bg = [10, 9, 8];
    const a = lum(...fg), b = lum(...bg), ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (ratio < 4.5) out.push(el.tagName + '.' + el.className + ' ' + ratio.toFixed(2) + ' ' + cs.color + ' on ' + JSON.stringify(bg));
  }
  return out;
})()`;
const SMALL = `Array.from(document.querySelectorAll('#showcard *, main *')).filter((el) => Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim()) && el.offsetParent && parseFloat(getComputedStyle(el).fontSize) < 13).map((el) => el.tagName + '.' + el.className + ' ' + getComputedStyle(el).fontSize)`;

const browser = await chromium.launch({ channel: 'chrome' });
let bad = 0;
const fail = (...a) => { bad++; console.log('FAIL', ...a); };
async function design(page, name) {
  const small = await page.evaluate(SMALL);
  const low = await page.evaluate(CONTRAST);
  if (small.length) fail(name, 'type under 13px:', JSON.stringify(small.slice(0, 10)));
  if (low.length) fail(name, 'contrast under 4.5:', JSON.stringify(low.slice(0, 10)));
}

for (const [w, h, t] of [[390, 844, 'phone'], [1280, 900, 'laptop']]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => fail(t, 'pageerror', e.message));

  /* the front page on an ordinary day has no card */
  await page.goto(base + '/');
  await page.waitForTimeout(900);
  const plain = await page.locator('#showcard').isVisible();
  console.log(t, 'card on an ordinary day:', plain);

  /* the card, forced */
  await page.goto(base + '/?card=1');
  await page.waitForSelector('#showcard:not([hidden])');
  const doors = await page.locator('#showcard .sc1:visible .big').allTextContents();
  console.log(t, 'card:', await page.locator('#scWhen').textContent(), '|', await page.locator('#scCity').textContent(), '|', doors.join(', '));
  if (doors[0] !== 'Dropbox' || doors[doors.length - 1] !== 'Info') fail(t, 'the card does not read Dropbox ... Info');
  await page.screenshot({ path: join(outdir, 'card-' + t + '.png') });
  await design(page, 'card ' + t);
  await page.click('#showcard a[href="#site"]');
  await page.waitForTimeout(700);
  if (!(await page.evaluate(() => scrollY > 100))) fail(t, 'Info did not go down to the site');

  /* the dropbox */
  await page.goto(base + '/?card=1');
  await page.waitForSelector('#showcard:not([hidden])');
  await page.click('#showcard a[href="/drop"]');
  await page.waitForSelector('#f');
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(outdir, 'drop-' + t + '.png'), fullPage: true });
  await design(page, 'drop ' + t);

  await page.click('#go');
  await page.waitForTimeout(300);
  const refused = await page.locator('#msg').textContent();
  console.log(t, 'empty send:', refused);
  if (!/message or a picture/i.test(refused)) fail(t, 'an empty send was not refused');

  await page.fill('textarea[name=text]', 'A test from check-drop.mjs (' + t + '). An idea: show it at a retreat.');
  await page.setInputFiles('#pick', [join(root, 'screening-01.jpg'), join(root, 'ep2-still.jpg')]);
  await page.waitForSelector('#thumbs figure:nth-child(2)');
  await page.click('#thumbs figure:nth-child(2) button');
  await page.fill('input[name=name]', 'Claude Check');
  await page.fill('input[name=contact]', 'claude-test@example.com');
  await page.screenshot({ path: join(outdir, 'drop-filled-' + t + '.png'), fullPage: true });
  await design(page, 'drop filled ' + t);
  await page.click('#go');
  await page.waitForSelector('#done', { state: 'visible', timeout: 30000 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(outdir, 'drop-done-' + t + '.png') });
  await design(page, 'drop done ' + t);
  await page.click('#again');
  const kept = await page.inputValue('input[name=name]');
  if (kept !== 'Claude Check' || (await page.inputValue('textarea[name=text]'))) fail(t, 'Send another did not keep the name and clear the message');
  await ctx.close();
}
await browser.close();

/* the function, without a browser */
const post = (b) => fetch(base + '/api/drop', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
const none = await post({ text: '   ' });
if (none.status !== 400) fail('an empty post was taken', none.status);
const trap = await post({ text: 'spam', web: 'x' });
if (trap.id !== 'x') fail('the hidden box did not stop a script');
const forged = await post({ id: '20200101000000-deadbeef', text: 'A test from check-drop.mjs (forged id).', name: 'Claude Check', pics: ['20200101000000-deadbeef/0.jpg'] });
if (!forged.ok || forged.id === '20200101000000-deadbeef' || forged.pics !== 0) fail('a made-up id or picture was kept', JSON.stringify(forged));
const badType = await post({ sign: [{ type: 'application/pdf' }] });
if (badType.status !== 400) fail('a PDF got an upload link');

/* read the rows back, then take the test rows and pictures out again */
// With SUPABASE_URL in the environment (scripts/dev-standin.mjs) the stand-in is read; otherwise the real project, as dev.mjs uses.
const env = {};
if (process.env.SUPABASE_URL) Object.assign(env, { SUPABASE_URL: process.env.SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY });
else for (const line of readFileSync('/Users/ishak/Projects/encore/.env', 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
const hd = { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY, 'content-type': 'application/json' };
const rows = await (await fetch(env.SUPABASE_URL + '/rest/v1/andrewishak_data?select=key,data&key=like.' + encodeURIComponent('abouna-drop:*') + '&order=key.desc', { headers: hd })).json();
const mine = rows.filter((r) => r.data && r.data.name === 'Claude Check');
const withPic = mine.filter((r) => r.data.pics.length === 1);
console.log('test rows:', mine.length, 'with one picture:', withPic.length, 'show:', JSON.stringify(mine[0] && mine[0].data.show), 'kind:', JSON.stringify(mine[0] && mine[0].data.kind));
if (mine.length !== 3 || withPic.length !== 2) fail('expected three test rows, two with one picture each');
for (const r of withPic) {
  const o = await fetch(env.SUPABASE_URL + '/storage/v1/object/abouna-drop/' + r.data.pics[0], { headers: hd });
  const bytes = (await o.arrayBuffer()).byteLength;
  console.log('picture', r.data.pics[0], o.status, o.headers.get('content-type'), bytes, 'bytes');
  if (!o.ok || bytes < 10000) fail('the picture is not in the bucket');
  const pub = await fetch(env.SUPABASE_URL + '/storage/v1/object/public/abouna-drop/' + r.data.pics[0]);
  if (pub.ok) fail('the picture is public');
}
for (const r of mine) {
  const id = r.key.slice('abouna-drop:'.length);
  const prefixes = [0, 1, 2, 3, 4, 5].flatMap((i) => ['jpg', 'png', 'webp', 'heic', 'heif'].map((x) => id + '/' + i + '.' + x));
  const s = await fetch(env.SUPABASE_URL + '/storage/v1/object/abouna-drop', { method: 'DELETE', headers: hd, body: JSON.stringify({ prefixes }) });
  const d = await fetch(env.SUPABASE_URL + '/rest/v1/andrewishak_data?key=eq.' + encodeURIComponent(r.key), { method: 'DELETE', headers: hd });
  console.log('removed test row', id, d.status, 'pictures', s.status);
}

console.log(bad ? bad + ' checks FAILED' : 'Card, dropbox, the function, type floor and contrast pass.');
console.log('Screenshots in', outdir);
process.exit(bad ? 1 : 0);
