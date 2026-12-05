// watchabouna.com/preshow: the run of show for a screening night (Andrew, 2026-11-30: "a start page, I press the
// start button, and it goes through the pages of what I would do during the pre-show ... I have admin ability to
// modify things ... then I want the post show as well ... make each one a pretty slide that I would put on the screen").
//
// The deck is one row, 'abouna-preshow': { slides, at }. A slide is
//   { id, part: 'pre' | 'post', kind: 'title' | 'slide' | 'people' | 'quiz', title, line, notes, link, pics: [{ src, name, sub }] }
// {city} in a title or line is the screening's area on the screen (show.area: the screening's `area`, else the name in
// brackets after its city, as in Natick, MA (Boston), else its city without the state). title and line are what the room sees; notes are his and never leave without the password. Before the first
// save the deck is api/_preshow-seed.js, made from The Show on Slate.
//
// GET                              { slides, at, show }   the deck without notes; show is tonight's or the next screening
// GET  x-abouna-key: <password>    the same with notes and admin: true; a wrong password is 401
// POST { k, slides, base }         saves the whole deck; base is the `at` the page last saw, and a deck that has
//                                  moved on since (his other machine) is refused with 409 and nothing is written
// POST { k, sign: [{ type }] }     { puts: [{ put, url }] }   signed links into the public bucket 'abouna-kit',
//                                  under preshow/, the bucket Slate's press kit pictures already use
//
// The password is the one /signups takes: ABOUNA_ADMIN_PASSWORD, or ABOUNA_ADMIN_CODE.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { SCREENINGS } from './_screenings.js';
import { SEED } from './_preshow-seed.js';
import { TITLE } from './_game.js';

const KEY = 'abouna-preshow';
const BUCKET = 'abouna-kit';
const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const DAY = 24 * 60 * 60 * 1000;
// The quiz became a kind of slide on 2026-12-04 (Andrew: "can we build the game into the preshow"). A deck last saved
// before that has none, so one is read in after his Coptic survey slide until he saves the deck again. His city
// quiz and Coptic survey slides are other things (his notes on each) and stay as they are.
const QUIZ_SINCE = '2026-12-04T08:00:00.000Z';
const QUIZ_SLIDE = { id: 'coptic-quiz', part: 'pre', kind: 'quiz', title: TITLE, line: '', notes: '', link: '', pics: [] };
function withQuiz(slides, at) {
  if (String(at || '') >= QUIZ_SINCE || slides.some((s) => s.kind === 'quiz')) return slides;
  const i = slides.findIndex((s) => s.id === 'survey'), last = slides.map((s) => s.part).lastIndexOf('pre');
  const out = slides.slice();
  out.splice((i >= 0 ? i : last) + 1, 0, QUIZ_SLIDE);
  return out;
}

function sb(path, init = {}) {
  return fetch(process.env.SUPABASE_URL + path, {
    ...init,
    headers: { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, authorization: 'Bearer ' + process.env.SUPABASE_SERVICE_ROLE_KEY, 'content-type': 'application/json', ...(init.headers || {}) }
  });
}
function body(req) {
  if (req.body == null) return {};
  if (typeof req.body === 'object') return req.body;
  try { return JSON.parse(String(req.body)); } catch (e) { return {}; }
}
function same(given, want) {
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(String(want || ''));
  return b.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}
const admin = (k) => same(k, process.env.ABOUNA_ADMIN_PASSWORD) || same(k, process.env.ABOUNA_ADMIN_CODE);
const send = (res, status, obj) => res.status(status).end(JSON.stringify(obj));
const str = (x, max) => String(x == null ? '' : x).slice(0, max);
// A picture is a path on this site, an https address, or something in this project's own bucket.
const src = (u) => {
  u = String(u || '');
  if (!/^[^\s"'<>\\]{1,600}$/.test(u) || u.startsWith('//')) return '';
  return u.startsWith('/') || u.startsWith('https://') || u.startsWith(process.env.SUPABASE_URL + '/storage/') ? u : '';
};
const http = (u) => (/^https:\/\/[^\s"'<>]{4,500}$/.test(String(u || '').trim()) ? String(u).trim() : '');

// Only the shape above is kept, whatever the page sends.
function clean(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).slice(0, 120).map((s) => {
    s = s && typeof s === 'object' ? s : {};
    let id = /^[a-z0-9-]{1,40}$/.test(String(s.id || '')) ? String(s.id) : '';
    if (!id || seen.has(id)) id = 's-' + randomBytes(5).toString('hex');
    seen.add(id);
    return {
      id,
      part: s.part === 'post' ? 'post' : 'pre',
      kind: s.kind === 'title' || s.kind === 'people' || s.kind === 'quiz' ? s.kind : 'slide',
      title: str(s.title, 200),
      line: str(s.line, 600),
      notes: str(s.notes, 20000),
      link: http(s.link),
      pics: (Array.isArray(s.pics) ? s.pics : []).slice(0, 120).map((p) => ({ src: src(p && p.src), name: str(p && p.name, 160), sub: str(p && p.sub, 80) })).filter((p) => p.src || p.name)
    };
  });
}

// Tonight's screening (noon UTC on its date, for a day, as the show card counts it), else the next one.
const startOf = (s) => Date.parse(s.date + 'T12:00:00Z');
function showNow(now) {
  const s = SCREENINGS.filter((x) => startOf(x) + DAY > now).sort((a, b) => startOf(a) - startOf(b))[0];
  return s ? { city: s.city, area: s.area || (s.city.match(/\(([^)]+)\)\s*$/) || [])[1] || s.city.replace(/,\s*[A-Z]{2}$/, ''), when: s.when, venue: s.venue, tonight: now >= startOf(s) } : null;
}

// The slide show at /slideshow (Andrew, 2026-12-04: "i want to upload a lot more behind the scenes"). One row,
// 'abouna-slideshow': { extra: [{ src, cap }], picks: [src], known: [src], secs, at }. extra is what he uploaded on top of the press
// kit's behind the scenes set (pictures in this project's bucket, by the signed links below); picks is what plays.
//   GET  ?shots=1                                   { shots }   anyone may read it, the pictures are public
//   POST { k, shots: { add, drop, picks, secs } }   { shots }   each part is optional; the row is read, changed
//                                                   and written back, and the answer is the row that was written
const SHOTS = 'abouna-slideshow';
const SECS = [5, 7, 10, 15, 20];
const own = (u) => (String(u || '').startsWith(process.env.SUPABASE_URL + '/storage/v1/object/public/' + BUCKET + '/') ? src(u) : '');
const shotsOf = (d) => {
  d = d && typeof d === 'object' ? d : {};
  const seen = new Set();
  const extra = (Array.isArray(d.extra) ? d.extra : []).map((p) => ({ src: own(p && p.src), cap: str(p && p.cap, 160) })).filter((p) => p.src && !seen.has(p.src) && seen.add(p.src)).slice(0, 600);
  const picks = [...new Set((Array.isArray(d.picks) ? d.picks : []).map(src).filter(Boolean))].slice(0, 800);
  // known is every picture the page offered when he last chose. A picture that turns up later plays until he says no.
  const known = [...new Set((Array.isArray(d.known) ? d.known : []).map(src).filter(Boolean))].slice(0, 1200);
  return { extra, picks, known, secs: SECS.includes(d.secs) ? d.secs : 7, at: str(d.at, 40) };
};
async function shotsRow() {
  const r = await sb('/rest/v1/andrewishak_data?select=data&key=eq.' + encodeURIComponent(SHOTS));
  if (!r.ok) throw new Error('db read ' + r.status);
  return shotsOf(((await r.json())[0] || {}).data);
}
async function shots(b, res) {
  const c = b.shots && typeof b.shots === 'object' ? b.shots : {};
  const d = await shotsRow();
  if (Array.isArray(c.add)) { d.extra = d.extra.concat(c.add); d.picks = d.picks.concat(c.add.map((p) => p && p.src)); }
  if (c.drop) { d.extra = d.extra.filter((p) => p.src !== c.drop); d.picks = d.picks.filter((x) => x !== c.drop); }
  if (Array.isArray(c.picks)) d.picks = c.picks;
  if (Array.isArray(c.known)) d.known = c.known;
  if (c.secs !== undefined) d.secs = Number(c.secs);
  const at = new Date().toISOString();
  const r = await sb('/rest/v1/andrewishak_data?select=key,data&on_conflict=key', { method: 'POST', headers: { prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify({ key: SHOTS, data: { ...shotsOf(d), at }, updated_at: at }) });
  const back = r.ok ? await r.json().catch(() => []) : [];
  if (!back[0] || !back[0].data) throw new Error('db write ' + r.status + ' ' + (r.ok ? 'no row back' : (await r.text()).slice(0, 200)));
  return send(res, 200, { shots: shotsOf(back[0].data) });
}

async function row() {
  const r = await sb('/rest/v1/andrewishak_data?select=data&key=eq.' + encodeURIComponent(KEY));
  if (!r.ok) throw new Error('db read ' + r.status);
  const d = ((await r.json())[0] || {}).data;
  return d && Array.isArray(d.slides) ? d : null;
}

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('x-robots-tag', 'noindex, nofollow');
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return send(res, 503, { error: 'Not set up yet.' });
  try {
    if (req.method === 'GET') {
      const k = String((req.headers || {})['x-abouna-key'] || '');
      if (k && !admin(k)) return send(res, 401, { error: 'Not it.' });
      if ((req.query || {}).shots) return send(res, 200, { shots: await shotsRow(), admin: !!k });
      const d = await row();
      const slides = withQuiz(clean(d ? d.slides : SEED), d ? d.at : '');
      return send(res, 200, { slides: k ? slides : slides.map((s) => ({ ...s, notes: '' })), at: d ? d.at : '', admin: !!k, show: showNow(Date.now()) });
    }
    if (req.method === 'POST') {
      const b = body(req);
      if (!admin(b.k)) return send(res, 401, { error: 'Not it.' });
      return b.sign ? await sign(b, res) : b.shots ? await shots(b, res) : await save(b, res);
    }
    res.setHeader('allow', 'GET, POST');
    return send(res, 405, { error: 'method' });
  } catch (e) {
    console.error(e);
    return send(res, 500, { error: 'Something broke on our side. Try again in a minute.' });
  }
}

async function save(b, res) {
  if (!Array.isArray(b.slides)) return send(res, 400, { error: 'No slides.' });
  const was = await row();
  if ((was ? was.at : '') !== String(b.base || '')) return send(res, 409, { error: 'The deck was changed somewhere else since this page loaded. Reload to get that version.' });
  const at = new Date().toISOString();
  // The write asks for the row back, and the answer comes from that row.
  const r = await sb('/rest/v1/andrewishak_data?select=key,data&on_conflict=key', { method: 'POST', headers: { prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify({ key: KEY, data: { slides: clean(b.slides), at }, updated_at: at }) });
  const back = r.ok ? await r.json().catch(() => []) : [];
  if (!back[0] || !back[0].data) throw new Error('db write ' + r.status + ' ' + (r.ok ? 'no row back' : (await r.text()).slice(0, 200)));
  return send(res, 200, { ok: true, at: back[0].data.at, slides: back[0].data.slides });
}

async function sign(b, res) {
  const list = Array.isArray(b.sign) ? b.sign.slice(0, 20) : [];
  if (!list.length) return send(res, 400, { error: 'No pictures.' });
  const exts = list.map((f) => TYPES[String((f && f.type) || '').toLowerCase()]);
  if (exts.some((x) => !x)) return send(res, 400, { error: 'Pictures only: JPEG, PNG or WebP.' });
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  const puts = [];
  for (const ext of exts) {
    const path = 'preshow/' + stamp + '-' + randomBytes(4).toString('hex') + '.' + ext;
    const r = await sb('/storage/v1/object/upload/sign/' + BUCKET + '/' + path, { method: 'POST', body: '{}' });
    if (!r.ok) throw new Error('sign ' + r.status + ' ' + (await r.text()).slice(0, 200));
    puts.push({ put: process.env.SUPABASE_URL + '/storage/v1' + (await r.json()).url, url: process.env.SUPABASE_URL + '/storage/v1/object/public/' + BUCKET + '/' + path });
  }
  return send(res, 200, { puts });
}
