// Drives watchabouna.com/preshow in the installed Google Chrome at phone and laptop widths, on the stand-in
// database and bucket (nothing real is read or written):
//   node scripts/dev-standin.mjs &
//   node scripts/check-preshow.mjs
// The start, every slide of the pre-show and the post-show (a people slide page by page), the keys, the end of
// each part back at the start; then the editor: a wrong password, the right one, a title reworded, a slide added,
// a picture put on it, all read back from the row by a browser that never held them; notes never leave without
// the password; a save from a stale page is refused. On every screen the two design rules: nothing under 13px,
// every text colour at 4.5:1 or better. Screenshots land in mockups/preshow/. Playwright is borrowed from ../fieldtime.
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outdir = process.argv[2] || join(root, 'mockups', 'preshow');
await mkdir(outdir, { recursive: true });
const require = createRequire(join(root, '..', 'fieldtime', 'package.json'));
const { chromium } = require('playwright');
const base = process.env.BASE || 'http://127.0.0.1:8771';
const PASS = 'tiki-test';

const CONTRAST = `(() => {
  const lum = (r, g, b) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const rgb = (s) => { const m = s.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(',').map(Number); if (p.length > 3 && p[3] < 0.5) return null; return p.slice(0, 3); };
  const out = [];
  for (const el of document.querySelectorAll('body *')) {
    if (!Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden' || !el.getClientRects().length) continue;
    const fg = rgb(cs.color); if (!fg) continue;
    let bg = null, p = el;
    while (p && !bg) { bg = rgb(getComputedStyle(p).backgroundColor); p = p.parentElement; }
    if (!bg) bg = [255, 255, 255];
    const a = lum(...fg), b = lum(...bg), ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (ratio < 4.5) out.push(el.tagName + '.' + el.className + ' ' + ratio.toFixed(2) + ' ' + cs.color + ' on ' + JSON.stringify(bg));
  }
  return out;
})()`;
const SMALL = `Array.from(document.querySelectorAll('body *')).filter((el) => Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim()) && el.getClientRects().length && parseFloat(getComputedStyle(el).fontSize) < 13).map((el) => el.tagName + '.' + el.className + ' ' + getComputedStyle(el).fontSize)`;
// Anything on a slide that runs past the edge of the screen.
const SPILL = `Array.from(document.querySelectorAll('#slide .s *')).filter((el) => !el.closest('.strip')).filter((el) => { const r = el.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.left < -1 || r.top < -1); }).map((el) => el.tagName + '.' + el.className).slice(0, 5)`;

const browser = await chromium.launch({ channel: 'chrome' });
let bad = 0;
const fail = (...a) => { bad++; console.log('FAIL', ...a); };
async function design(page, name) {
  const small = await page.evaluate(SMALL);
  const low = await page.evaluate(CONTRAST);
  if (small.length) fail(name, 'type under 13px:', JSON.stringify(small.slice(0, 10)));
  if (low.length) fail(name, 'contrast under 4.5:', JSON.stringify(low.slice(0, 10)));
}
const api = (init) => fetch(base + '/api/preshow', init).then(async (r) => ({ status: r.status, ...(await r.json()) }));

for (const [w, h, t] of [[1280, 720, 'laptop'], [390, 844, 'phone']]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: t === 'phone' ? 2 : 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => fail(t, 'pageerror', e.message));

  await page.goto(base + '/preshow');
  await page.waitForSelector('#start:not([hidden])');
  await page.waitForTimeout(600);
  console.log(t, 'start:', await page.locator('#stLabel').textContent(), '|', await page.locator('#stWhere').textContent());
  await page.screenshot({ path: join(outdir, 'start-' + t + '.png') });
  await design(page, 'start ' + t);

  for (const part of ['pre', 'post']) {
    await page.click(part === 'pre' ? '#goPre' : '#goPost');
    await page.waitForSelector('#player:not([hidden])');
    const seen = [];
    for (let n = 0; n < 60; n++) {
      if (await page.locator('#player').isHidden()) break;
      await page.waitForTimeout(450);
      const label = await page.locator('#count').textContent();
      const title = await page.locator('#slide h2').first().textContent().catch(() => '');
      seen.push(title);
      await page.screenshot({ path: join(outdir, part + '-' + String(n + 1).padStart(2, '0') + '-' + t + '.png') });
      await design(page, part + ' ' + (n + 1) + ' ' + t + ' (' + title + ')');
      const spill = await page.evaluate(SPILL);
      if (spill.length) fail(t, label, title, 'runs off the screen:', JSON.stringify(spill));
      // A slide of many pictures is a picture a press: two pictures are looked at, then Next slide moves on.
      if (await page.locator('#skipBtn').isVisible() && (await page.locator('#strip .now').getAttribute('data-pic')) !== '0') { await page.mouse.move(200, 200); await page.click('#skipBtn'); }
      else await page.keyboard.press('ArrowRight');
    }
    console.log(t, part, seen.length, 'screens:', seen.join(' / '));
    if (!(await page.locator('#start').isVisible())) fail(t, part, 'did not end back at the start');
    if (await page.locator('#notesBtn').isVisible()) fail(t, 'the Notes button shows without the password');
  }

  /* back, and a click on the right side of the slide */
  await page.goto(base + '/preshow#pre/3');
  await page.waitForSelector('#player:not([hidden])');
  await page.keyboard.press('ArrowLeft');
  if (!/, 2 of /.test(await page.locator('#count').textContent())) fail(t, 'the left arrow did not go back');
  await page.mouse.click(w * 0.7, h * 0.4);
  if (!/, 3 of /.test(await page.locator('#count').textContent())) fail(t, 'a click did not go on');
  await page.keyboard.press('Escape');
  if (!(await page.locator('#start').isVisible())) fail(t, 'Escape did not leave');

  /* the editor */
  await page.click('#goEdit');
  await page.fill('#gate input', 'wrong');
  await page.click('#gate button');
  await page.waitForFunction(() => /Not it/.test(document.getElementById('say').textContent));
  await page.fill('#gate input', PASS);
  await page.click('#gate button');
  await page.waitForSelector('#edit:not([hidden])');
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(outdir, 'edit-' + t + '.png'), fullPage: true });
  await design(page, 'edit ' + t);

  const word = 'The warm-up, checked on the ' + t;
  await page.fill('#c-doors input[data-f=title]', word);
  await page.click('button[data-act=add][data-part=post]');
  await page.keyboard.type('A slide from the check, ' + t);
  const added = page.locator('#edit .cardx').last();
  page.once('filechooser', (fc) => fc.setFiles([join(root, 'screening-01.jpg')]));
  await added.locator('button[data-act=addpics]').click();
  await page.waitForFunction(() => Array.from(document.querySelectorAll('#edit .cardx')).pop().querySelector('.prow img'), null, { timeout: 15000 });
  await page.waitForFunction(() => document.getElementById('saved').textContent === 'Saved', null, { timeout: 15000 });
  await added.scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(outdir, 'edit-added-' + t + '.png') });

  /* the added slide on the screen, with the picture from the bucket, and the notes for him alone */
  await added.locator('button[data-act=play]').click();
  await page.waitForSelector('#slide .split img');
  await page.waitForFunction(() => { const i = document.querySelector('#slide .split img'); return i.complete && i.naturalWidth > 0; }, null, { timeout: 15000 }).catch(() => fail(t, 'the uploaded picture did not load on the slide'));
  await page.screenshot({ path: join(outdir, 'added-slide-' + t + '.png') });
  await page.goto(base + '/preshow#pre/11'); // Heather, one later since the quiz slide went in before it
  await page.waitForSelector('#player:not([hidden])');
  await page.click('#notesBtn');
  if (!/thank my wife/.test(await page.locator('#notes').textContent())) fail(t, 'his notes did not open on the Heather slide');
  await page.screenshot({ path: join(outdir, 'notes-' + t + '.png') });
  await design(page, 'notes ' + t);
  await ctx.close();

  /* a browser that never held any of it reads the row */
  const fresh = await api({});
  const got = fresh.slides.find((s) => s.id === 'doors');
  const extra = fresh.slides.find((s) => s.title === 'A slide from the check, ' + t);
  console.log(t, 'row:', got && got.title, '|', extra && extra.pics.length, 'picture on the added slide');
  if (!got || got.title !== word) fail(t, 'the reworded title is not in the row');
  if (!extra || extra.part !== 'post' || extra.pics.length !== 1) fail(t, 'the added slide or its picture is not in the row');
  if (fresh.slides.some((s) => s.notes)) fail(t, 'notes came back without the password');
}
await browser.close();

/* the function, without a browser */
const withKey = await api({ headers: { 'x-abouna-key': PASS } });
if (!withKey.admin || !withKey.slides.some((s) => s.notes)) fail('the password did not bring the notes');
if ((await api({ headers: { 'x-abouna-key': 'nope' } })).status !== 401) fail('a wrong password was not refused');
const post = (b) => api({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
if ((await post({ k: 'nope', slides: [] })).status !== 401) fail('a save without the password was taken');
if ((await post({ k: PASS, slides: withKey.slides, base: 'an old stamp' })).status !== 409) fail('a save from a stale page was taken');
if ((await post({ k: PASS, sign: [{ type: 'application/pdf' }] })).status !== 400) fail('a PDF got an upload link');
const dirty = await post({ k: PASS, base: withKey.at, slides: [{ id: 'x', part: 'nope', kind: 'nope', title: 't', link: 'javascript:alert(1)', pics: [{ src: 'javascript:alert(1)', name: '' }, { src: '//evil.example/x.jpg', name: 'n' }] }] });
const d = dirty.slides && dirty.slides[0];
if (!d || d.part !== 'pre' || d.kind !== 'slide' || d.link || d.pics.length !== 1 || d.pics[0].src) fail('the function kept something it should have cleaned', JSON.stringify(d));

console.log(bad ? bad + ' checks FAILED' : 'Start, every slide, the editor, the function, type floor and contrast pass.');
console.log('Screenshots in', outdir);
process.exit(bad ? 1 : 0);
