// watchabouna.com/drop: the dropbox (Andrew, 2026-11-21: "make a little dropbox at watchabouna.com ... people can
// just submit, send me something pretty quickly. Message. Pictures.", then "it should be images, ideas, and more.
// with good sorting for me on the back end"). It also answers the front page's question, is tonight a show, for
// the card he asked for the same day ("on the front page as a card during shows ... dropbox, support(donate), info").
//
// GET                         { on, show: { id, city, when } | null, support }   the card: on from the day of a screening
//                             until the next morning, or by his switch on Slate (row 'abouna-card': { mode, support })
// GET ?preview=1              the same with on forced, for looking at the card on any day
// POST { sign: [{ type }] }   { id, puts: [{ path, put }] }   signed links, the pictures go straight to the bucket
// POST { id?, text, name, contact, pics: [path] }   { ok, id }   one row, 'abouna-drop:<time>-<hex>'
//
// Pictures sit in the PRIVATE bucket 'abouna-drop' (made here the first time it is missing: images only, 15 MB a
// file). A row: { at, text, name, contact, pics, show, city, kind }. show is the screening it came in on, decided here and
// never by the page. kind is 'pictures' when there are no words; Slate's api/slate-drop.js sorts the rest.
// Slate reads, stars, files and hides them; nothing here is public.
//
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are the values api/request.js already uses.
import { randomBytes } from 'node:crypto';
import { SCREENINGS } from './_screenings.js';

const PREFIX = 'abouna-drop:';
const CARD_KEY = 'abouna-card';
const BUCKET = 'abouna-drop';
const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif' };
const MAX_PICS = 6;
const MAX_BYTES = 15 * 1024 * 1024;
const ID = /^(\d{14})-[a-f0-9]{8}$/;
const DAY = 24 * 60 * 60 * 1000;

function sb(path, init = {}) {
  return fetch(process.env.SUPABASE_URL + path, {
    ...init,
    headers: { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, authorization: 'Bearer ' + process.env.SUPABASE_SERVICE_ROLE_KEY, 'content-type': 'application/json', ...(init.headers || {}) }
  });
}
const db = (path, init) => sb('/rest/v1/' + path, init);
const storage = (path, init) => sb('/storage/v1/' + path, init);

function body(req) {
  if (req.body == null) return {};
  if (typeof req.body === 'object') return req.body;
  try { return JSON.parse(String(req.body)); } catch (e) { return {}; }
}
const str = (x, max) => String(x == null ? '' : x).trim().slice(0, max);
const send = (res, status, obj) => res.status(status).end(JSON.stringify(obj));
const stamp = (d) => d.toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
const fromStamp = (s) => Date.parse(s.replace(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/, '$1-$2-$3T$4:$5:$6Z'));

// A screening's day runs from noon UTC on its date (4 am in California, 7 am in Boston) to noon UTC the day after,
// so the card is up all day and through the night in every city on the list.
const startOf = (s) => Date.parse(s.date + 'T12:00:00Z');
const tonight = (now) => SCREENINGS.find((s) => now >= startOf(s) && now < startOf(s) + DAY) || null;
// The screening a submission belongs to: tonight's, else the last one inside four days (the morning after, the flight home).
const showFor = (now) => tonight(now) || SCREENINGS.filter((s) => startOf(s) <= now && now < startOf(s) + 4 * DAY).sort((a, b) => startOf(b) - startOf(a))[0] || null;
const nextShow = (now) => SCREENINGS.filter((s) => startOf(s) + DAY > now).sort((a, b) => startOf(a) - startOf(b))[0] || null;
const brief = (s) => (s ? { id: s.id, city: s.city, when: s.when } : null);
const http = (u) => (/^https:\/\/[^\s"'<>]{4,300}$/.test(String(u || '').trim()) ? String(u).trim() : '');

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  res.setHeader('content-type', 'application/json; charset=utf-8');
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return send(res, 503, { error: 'Not set up yet.' });
  try {
    if (req.method === 'GET') return await card(req, res);
    if (req.method === 'POST') { const b = body(req); return b.sign ? await sign(b, res) : await save(b, res); }
    res.setHeader('allow', 'GET, POST');
    return send(res, 405, { error: 'method' });
  } catch (e) {
    console.error(e);
    return send(res, 500, { error: 'Something broke on our side. Try again in a minute.' });
  }
}

async function card(req, res) {
  const now = Date.now();
  const r = await db('andrewishak_data?select=data&key=eq.' + encodeURIComponent(CARD_KEY));
  const set = ((r.ok ? await r.json() : [])[0] || {}).data || {};
  const mode = set.mode === 'on' || set.mode === 'off' ? set.mode : 'auto';
  const preview = !!(req.query || {}).preview;
  const live = tonight(now);
  const on = preview || mode === 'on' || (mode === 'auto' && !!live);
  if (!preview) res.setHeader('cache-control', 'public, s-maxage=60, stale-while-revalidate=300');
  return send(res, 200, { on, show: brief(live || (on ? nextShow(now) : null)), support: http(set.support) });
}

// The bucket is made on the first sign that finds it missing, so there is no setup step.
async function ensureBucket() {
  const r = await storage('bucket', { method: 'POST', body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false, file_size_limit: MAX_BYTES, allowed_mime_types: Object.keys(TYPES) }) });
  if (!r.ok && r.status !== 409) { const t = (await r.text()).slice(0, 200); if (!/exist/i.test(t)) throw new Error('bucket ' + r.status + ' ' + t); }
}
async function signOne(path, again) {
  const r = await storage('object/upload/sign/' + BUCKET + '/' + path, { method: 'POST', body: '{}' });
  if (r.ok) return process.env.SUPABASE_URL + '/storage/v1' + (await r.json()).url;
  const t = (await r.text()).slice(0, 200);
  if (!again && /bucket/i.test(t)) { await ensureBucket(); return signOne(path, true); }
  throw new Error('sign ' + r.status + ' ' + t);
}

async function sign(b, res) {
  const list = Array.isArray(b.sign) ? b.sign.slice(0, MAX_PICS) : [];
  if (!list.length) return send(res, 400, { error: 'No pictures.' });
  const exts = list.map((f) => TYPES[String((f && f.type) || '').toLowerCase()]);
  if (exts.some((x) => !x)) return send(res, 400, { error: 'Pictures only: JPEG, PNG, WebP or HEIC.' });
  const id = stamp(new Date()) + '-' + randomBytes(4).toString('hex');
  const puts = [];
  for (let i = 0; i < exts.length; i++) { const path = id + '/' + i + '.' + exts[i]; puts.push({ path, put: await signOne(path) }); }
  return send(res, 200, { id, puts });
}

async function save(b, res) {
  if (str(b.web, 10)) return send(res, 200, { ok: true, id: 'x' }); // the hidden box only a script fills
  const now = new Date();
  const text = str(b.text, 4000), name = str(b.name, 80), contact = str(b.contact, 160);
  // An id comes from sign, minutes ago at most; anything else gets a new one and no pictures.
  const m = String(b.id || '').match(ID);
  const fresh = m && Math.abs(now.getTime() - fromStamp(m[1])) < 3 * 60 * 60 * 1000;
  const id = fresh ? m[0] : stamp(now) + '-' + randomBytes(4).toString('hex');
  let pics = [];
  if (fresh && Array.isArray(b.pics) && b.pics.length) {
    // Only what is really in the bucket under this id counts.
    const r = await storage('object/list/' + BUCKET, { method: 'POST', body: JSON.stringify({ prefix: id + '/', limit: 20 }) });
    const there = new Set((r.ok ? await r.json() : []).map((o) => id + '/' + o.name));
    pics = [...new Set(b.pics.map(String))].filter((p) => there.has(p)).slice(0, MAX_PICS);
  }
  if (!text && !pics.length) return send(res, 400, { error: 'Add a message or a picture first.' });
  // A flood guard for a public form: forty in ten minutes is more than a full room sends.
  const since = PREFIX + stamp(new Date(now.getTime() - 10 * 60 * 1000));
  const c = await db('andrewishak_data?select=key&key=gte.' + encodeURIComponent(since) + '&key=lt.' + encodeURIComponent(PREFIX + '~') + '&limit=41');
  if (c.ok && (await c.json()).length > 40) return send(res, 429, { error: 'A lot is coming in at once. Try again in a few minutes.' });
  const show = showFor(now.getTime());
  const at = now.toISOString();
  const data = { at, text, name, contact, pics, show: show ? show.id : '', city: show ? show.city : '', kind: text ? '' : 'pictures' };
  // Every write asks for the row back, and the answer comes from that row.
  const r = await db('andrewishak_data?select=key,data&on_conflict=key', { method: 'POST', headers: { prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify({ key: PREFIX + id, data, updated_at: at }) });
  const back = r.ok ? await r.json().catch(() => []) : [];
  if (!back[0] || !back[0].data) throw new Error('db write ' + r.status + ' ' + (r.ok ? 'no row back' : (await r.text()).slice(0, 200)));
  return send(res, 200, { ok: true, id, pics: back[0].data.pics.length });
}
