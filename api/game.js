// watchabouna.com/play and /game: the quiz for a screening night (Andrew, 2026-12-03: "a link I turn on and off
// that's at the top of that page that I can use during showings ... people would have to enter at least a first name
// ... keep the data and be able to display it on screen ... go one by one", then "MC, a winner, screen does not show
// names but I need a top 10 at the end with an animation", "20 seconds but let me stop it", then "let's make it a 10 second time limit. actually let me choose", "after that I want to
// then ask THEM the questions").
//
// Everything that decides an outcome happens here. A phone is told the question and its options and nothing else;
// the right answer goes out only once he shows it. An answer is one row, written once: the key is the player and the
// question, and a second write for the same key is refused by the table itself.
//
// Rows, all in andrewishak_data:
//   abouna-game                        the state: { on, show, mode, n, phase, ends, counts, top, shown, out, at }
//   abouna-game:p:<show>:<pid>         a player: { name, shown, email, at }   shown is "First L.", what a screen may show
//   abouna-game:a:<show>:<pid>:<n>     a quiz answer: { c, right, at }
//   abouna-game:t:<show>:<pid>:<n>     what they typed to one of his questions: { text, name, at }
//
// GET                              the public state, the same for every phone, held at the edge for a second
// GET  x-abouna-key: <password>    the same plus what only he sees: who has answered, the key, the typed answers
// POST { join: { name, email } }   { pid, name }   a first name and a last initial at least
// POST { p, n, c }                 an answer to question n, while it is open
// POST { p, ask, text }            a typed answer to one of his questions
// POST { k, act, ... }             his buttons: on, off, lobby, secs (the clock: 5, 10, 15, 20 or 30), open, lock, locked, reveal, top, ask, show, drop, clear, export
//
// The password is the one /signups and /preshow take.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { SCREENINGS } from './_screenings.js';
import { TITLE, QUIZ, ASKS } from './_game.js';

const STATE = 'abouna-game';
const SECONDS = 10;                  // the clock on a question unless he picks another
const CHOICES = [5, 10, 15, 20, 30];
const GRACE = 1500;        // a tap in the last instant still counts
const MAX_PLAYERS = 800;
const DAY = 24 * 60 * 60 * 1000;
const PID = /^[a-f0-9]{16}$/;

function sb(path, init = {}) {
  return fetch(process.env.SUPABASE_URL + '/rest/v1/andrewishak_data' + path, {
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
  const a = Buffer.from(String(given || '')), b = Buffer.from(String(want || ''));
  return b.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}
const admin = (k) => same(k, process.env.ABOUNA_ADMIN_PASSWORD) || same(k, process.env.ABOUNA_ADMIN_CODE);
const send = (res, status, obj) => res.status(status).end(JSON.stringify(obj));
const str = (x, max) => String(x == null ? '' : x).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const int = (x, max) => (Number.isInteger(x) && x >= 0 && x < max ? x : -1);
const enc = encodeURIComponent;

// Tonight's screening (noon UTC on its date, for a day, as the show card counts it), else the next one.
const startOf = (s) => Date.parse(s.date + 'T12:00:00Z');
function showNow(now) {
  const s = SCREENINGS.filter((x) => startOf(x) + DAY > now).sort((a, b) => startOf(a) - startOf(b))[0];
  return s ? { id: s.id, city: s.city, area: s.area || (s.city.match(/\(([^)]+)\)\s*$/) || [])[1] || s.city.replace(/,\s*[A-Z]{2}$/, ''), when: s.when } : null;
}
const showOf = (id) => { const s = SCREENINGS.find((x) => x.id === id); return s ? showNow(startOf(s)) : null; };

/* ---------- the state ---------- */
function shape(d) {
  d = d && typeof d === 'object' ? d : {};
  return {
    on: !!d.on,
    show: /^[a-z0-9-]{1,60}$/.test(String(d.show || '')) ? String(d.show) : '',
    mode: ['quiz', 'top', 'ask'].includes(d.mode) ? d.mode : 'lobby',
    n: Number.isInteger(d.n) && d.n >= 0 ? d.n : 0,
    phase: ['open', 'locked', 'reveal'].includes(d.phase) ? d.phase : 'locked',
    secs: CHOICES.includes(d.secs) ? d.secs : SECONDS,
    ends: Number(d.ends) || 0,
    counts: Array.isArray(d.counts) ? d.counts.map(Number) : null,
    top: Array.isArray(d.top) ? d.top : [],
    shown: Array.isArray(d.shown) ? d.shown.map(String) : [],
    out: Array.isArray(d.out) ? d.out.filter((p) => PID.test(p)) : [],
    at: String(d.at || '')
  };
}
async function getState() {
  const r = await sb('?select=data&key=eq.' + enc(STATE));
  if (!r.ok) throw new Error('db read ' + r.status);
  return shape(((await r.json())[0] || {}).data);
}
// The write asks for the row back, and the answer comes from that row.
async function putState(s) {
  const at = new Date().toISOString();
  const r = await sb('?select=key,data&on_conflict=key', { method: 'POST', headers: { prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify({ key: STATE, data: { ...s, at }, updated_at: at }) });
  const back = r.ok ? await r.json().catch(() => []) : [];
  if (!back[0] || !back[0].data) throw new Error('db write ' + r.status + ' ' + (r.ok ? 'no row back' : (await r.text()).slice(0, 200)));
  return shape(back[0].data);
}
// A question whose clock has run out is locked, whether or not he pressed anything.
const phaseNow = (s, now) => (s.mode === 'quiz' && s.phase === 'open' && now > s.ends ? 'locked' : s.phase);
const askText = (s, n) => String(ASKS[n] || '').replace(/\{city\}/gi, (showOf(s.show) || {}).area || 'this city');

// What every phone and the room may know.
function pub(s, now) {
  if (!s.on) return { on: false, now };
  const show = showOf(s.show);
  const o = { on: true, sid: s.show, show: show ? { city: show.city, when: show.when } : null, title: TITLE, mode: s.mode, n: s.n, total: QUIZ.length, asks: ASKS.length, now };
  if (s.mode === 'quiz') {
    const q = QUIZ[s.n] || QUIZ[0];
    o.phase = phaseNow(s, now); o.ends = s.ends; o.seconds = s.secs;
    o.q = { text: q.text, options: q.options };
    if (o.phase === 'reveal') { o.correct = q.correct; o.explain = q.explain; o.counts = s.counts || q.options.map(() => 0); }
  }
  if (s.mode === 'ask') { o.q = { text: askText(s, s.n) }; o.shown = s.shown; }
  if (s.mode === 'top') o.top = s.top.map((t) => ({ name: t.name, score: t.score }));
  return o;
}

/* ---------- reading rows ---------- */
// Supabase hands back a thousand rows at most, so a long list is read a page at a time.
async function all(like, select) {
  const out = [];
  for (let off = 0; off < 20000; off += 1000) {
    const r = await sb('?select=' + select + '&key=like.' + enc(like) + '&order=key&limit=1000&offset=' + off);
    if (!r.ok) throw new Error('db read ' + r.status);
    const page = await r.json();
    out.push(...page);
    if (page.length < 1000) break;
  }
  return out;
}
const players = (show) => all(STATE + ':p:' + show + ':*', 'key,data');
const pidOf = (key) => key.split(':')[3];

async function standings(s) {
  const [ps, as] = await Promise.all([players(s.show), all(STATE + ':a:' + s.show + ':*', 'key,data')]);
  const score = new Map();
  as.forEach((a) => { const p = pidOf(a.key); score.set(p, (score.get(p) || 0) + (a.data && a.data.right ? 1 : 0)); });
  // Most right first. Ties are fine with him; among equals, whoever joined first is listed first.
  return ps.filter((p) => score.has(pidOf(p.key)) && !s.out.includes(pidOf(p.key)))
    .map((p) => ({ p: pidOf(p.key), name: p.data.shown, score: score.get(pidOf(p.key)), at: p.data.at }))
    .sort((a, b) => b.score - a.score || String(a.at).localeCompare(String(b.at)));
}

// What only he sees, on top of the public state.
async function mine(s, now, want) {
  const o = { ...pub(s, now), admin: true, on: s.on, mode: s.mode, n: s.n, title: TITLE, secs: s.secs, choices: CHOICES, total: QUIZ.length, asks: ASKS.length,
    quiz: QUIZ.map((q) => ({ text: q.text, options: q.options, correct: q.correct, explain: q.explain })), askList: ASKS.map((_, i) => askText(s, i)), askRaw: ASKS, next: showNow(now) };
  if (!s.show) return o;
  o.players = (await all(STATE + ':p:' + s.show + ':*', 'key')).length;
  if (s.mode === 'quiz') o.answered = (await all(STATE + ':a:' + s.show + ':*:' + s.n, 'key')).length;
  if (s.mode === 'ask') o.answers = (await all(STATE + ':t:' + s.show + ':*:' + s.n, 'key,data')).map((r) => ({ text: r.data.text, name: r.data.name }));
  if (want.top) o.preview = (await standings(s)).slice(0, 10);
  return o;
}

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('x-robots-tag', 'noindex, nofollow');
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return send(res, 503, { error: 'Not set up yet.' });
  try {
    const now = Date.now();
    if (req.method === 'GET') {
      const k = String((req.headers || {})['x-abouna-key'] || '');
      if (k && !admin(k)) return send(res, 401, { error: 'Not it.' });
      const s = await getState();
      if (k) return send(res, 200, await mine(s, now, { top: !!(req.query || {}).top }));
      // The group quiz on /preshow is played out loud with no password (Andrew, 2026-12-04: "no passwords needed"),
      // so the questions and answers are handed to anyone, but only while the phones are off. With the phones on
      // the answers stay behind the password as before.
      if ((req.query || {}).loud) return send(res, 200, s.on ? { on: true } : { on: false, title: TITLE, quiz: QUIZ });
      // A full room asks once a second each; the edge answers all of them from one read.
      // Only the bare address is held: his pages ask with ?host=1, so an answer kept for the room is never handed to him.
      if (!Object.keys(req.query || {}).length) res.setHeader('cache-control', 'public, s-maxage=1');
      res.setHeader('vary', 'x-abouna-key');
      return send(res, 200, pub(s, now));
    }
    if (req.method === 'POST') {
      const b = body(req);
      if (b.k !== undefined) { if (!admin(b.k)) return send(res, 401, { error: 'Not it.' }); return await act(b, res, now); }
      if (b.join) return await join(b.join, res, now);
      if (b.ask !== undefined) return await typed(b, res);
      return await answer(b, res, now);
    }
    res.setHeader('allow', 'GET, POST');
    return send(res, 405, { error: 'method' });
  } catch (e) {
    console.error(e);
    return send(res, 500, { error: 'Something broke on our side. Try again in a minute.' });
  }
}

/* ---------- the room ---------- */
async function join(j, res, now) {
  if (str(j && j.web, 10)) return send(res, 200, { pid: randomBytes(8).toString('hex'), name: 'x' }); // the hidden box only a script fills
  const s = await getState();
  if (!s.on || !s.show) return send(res, 409, { error: 'The game is not open.' });
  const name = str(j && j.name, 40);
  const m = name.match(/^(\p{L}[\p{L}'’-]*)\s+(?:.*\s)?(\p{L})[\p{L}'’.-]*$/u);
  if (!m) return send(res, 400, { error: 'First name and last initial.' });
  const email = str(j && j.email, 160);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return send(res, 400, { error: 'That email does not look right.' });
  if ((await all(STATE + ':p:' + s.show + ':*', 'key')).length >= MAX_PLAYERS) return send(res, 429, { error: 'The game is full.' });
  const pid = randomBytes(8).toString('hex');
  const shown = m[1].charAt(0).toUpperCase() + m[1].slice(1) + ' ' + m[2].toUpperCase() + '.';
  const at = new Date(now).toISOString();
  const r = await sb('?select=key', { method: 'POST', headers: { prefer: 'return=representation' }, body: JSON.stringify({ key: STATE + ':p:' + s.show + ':' + pid, data: { name, shown, email, at }, updated_at: at }) });
  const back = r.ok ? await r.json().catch(() => []) : [];
  if (!back[0]) throw new Error('db write ' + r.status);
  return send(res, 200, { pid, name: shown, sid: s.show });
}

async function known(s, p) {
  if (!PID.test(String(p || ''))) return null;
  const r = await sb('?select=data&key=eq.' + enc(STATE + ':p:' + s.show + ':' + p));
  return r.ok ? ((await r.json())[0] || {}).data || null : null;
}

async function answer(b, res, now) {
  const s = await getState();
  const n = int(b.n, QUIZ.length), c = int(b.c, 4);
  if (!s.on || s.mode !== 'quiz' || n !== s.n || c < 0) return send(res, 409, { error: 'That question is closed.' });
  if (s.phase !== 'open' || now > s.ends + GRACE) return send(res, 409, { error: 'Time is up.' });
  if (!(await known(s, b.p))) return send(res, 401, { error: 'Enter your name first.' });
  const at = new Date(now).toISOString();
  // No merge: the table refuses a second answer from the same player to the same question.
  const r = await sb('?select=key', { method: 'POST', headers: { prefer: 'return=representation' }, body: JSON.stringify({ key: STATE + ':a:' + s.show + ':' + b.p + ':' + n, data: { c, right: c === QUIZ[n].correct, at }, updated_at: at }) });
  if (r.status === 409) return send(res, 200, { ok: true, already: true });
  const back = r.ok ? await r.json().catch(() => []) : [];
  if (!back[0]) throw new Error('db write ' + r.status);
  return send(res, 200, { ok: true });
}

async function typed(b, res) {
  const s = await getState();
  const n = int(b.ask, ASKS.length), text = str(b.text, 300);
  if (!s.on || s.mode !== 'ask' || n !== s.n) return send(res, 409, { error: 'That question is closed.' });
  if (!text) return send(res, 400, { error: 'Write something first.' });
  const who = await known(s, b.p);
  if (!who) return send(res, 401, { error: 'Enter your name first.' });
  const at = new Date().toISOString();
  const r = await sb('?select=key&on_conflict=key', { method: 'POST', headers: { prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify({ key: STATE + ':t:' + s.show + ':' + b.p + ':' + n, data: { text, name: who.shown, at }, updated_at: at }) });
  const back = r.ok ? await r.json().catch(() => []) : [];
  if (!back[0]) throw new Error('db write ' + r.status);
  return send(res, 200, { ok: true });
}

/* ---------- his buttons ---------- */
async function act(b, res, now) {
  let s = await getState();
  const a = String(b.act || '');
  if (a === 'export') return send(res, 200, await sheet(s));
  if (a === 'on') { const sh = showNow(now); if (!sh) return send(res, 409, { error: 'No screening on the list.' }); if (s.show !== sh.id) s = shape({ show: sh.id, secs: s.secs }); s.on = true; }
  else if (a === 'off') s.on = false;
  else if (a === 'lobby') s.mode = 'lobby';
  else if (a === 'secs') { if (!CHOICES.includes(b.n)) return send(res, 400, { error: 'Not one of the choices.' }); s.secs = b.n; }
  else if (a === 'open') { const n = int(b.n, QUIZ.length); if (n < 0) return send(res, 400, { error: 'No such question.' }); Object.assign(s, { mode: 'quiz', n, phase: 'open', ends: now + s.secs * 1000, counts: null }); }
  else if (a === 'lock') { if (s.mode === 'quiz' && s.phase === 'open') { s.phase = 'locked'; s.ends = Math.min(s.ends, now); } }
  else if (a === 'locked') { const n = int(b.n, QUIZ.length); if (n < 0) return send(res, 400, { error: 'No such question.' }); Object.assign(s, { mode: 'quiz', n, phase: 'locked', ends: Math.min(s.n === n ? s.ends : now, now), counts: null }); }
  else if (a === 'reveal') {
    const n = b.n === undefined ? s.n : int(b.n, QUIZ.length);
    if (n < 0) return send(res, 400, { error: 'No such question.' });
    const rows = await all(STATE + ':a:' + s.show + ':*:' + n, 'data');
    const counts = QUIZ[n].options.map(() => 0);
    rows.forEach((r) => { if (r.data && counts[r.data.c] !== undefined) counts[r.data.c]++; });
    Object.assign(s, { mode: 'quiz', n, phase: 'reveal', ends: Math.min(s.ends, now), counts });
  }
  else if (a === 'top') { s.mode = 'top'; s.top = (await standings(s)).slice(0, 10); }
  else if (a === 'drop') { if (PID.test(String(b.p || '')) && !s.out.includes(b.p)) s.out.push(b.p); if (s.mode === 'top') s.top = (await standings(s)).slice(0, 10); }
  else if (a === 'ask') { const n = int(b.n, ASKS.length); if (n < 0) return send(res, 400, { error: 'No such question.' }); Object.assign(s, { mode: 'ask', n, shown: s.mode === 'ask' && s.n === n ? s.shown : [] }); }
  else if (a === 'show') { const t = str(b.text, 300); if (t) s.shown = s.shown.includes(t) ? s.shown.filter((x) => x !== t) : s.shown.concat(t).slice(-8); }
  else if (a === 'clear') {
    // Everything this screening's game holds, for after a test run. He presses twice.
    if (b.sure !== true || !s.show) return send(res, 400, { error: 'Not cleared.' });
    for (const kind of ['p', 'a', 't']) {
      const r = await sb('?key=like.' + enc(STATE + ':' + kind + ':' + s.show + ':*'), { method: 'DELETE', headers: { prefer: 'return=minimal' } });
      if (!r.ok) throw new Error('db delete ' + r.status);
    }
    s = shape({ on: s.on, show: s.show, secs: s.secs });
  }
  else return send(res, 400, { error: 'No such button.' });
  s = await putState(s);
  return send(res, 200, await mine(s, Date.now(), { top: true }));
}

// Everything kept from the night, one line a player.
async function sheet(s) {
  if (!s.show) return { rows: [] };
  const [ps, as, ts] = await Promise.all([players(s.show), all(STATE + ':a:' + s.show + ':*', 'key,data'), all(STATE + ':t:' + s.show + ':*', 'key,data')]);
  const by = new Map(ps.map((p) => [pidOf(p.key), { name: p.data.name, email: p.data.email, joined: p.data.at, score: 0, picks: QUIZ.map(() => ''), typed: ASKS.map(() => '') }]));
  as.forEach((a) => { const row = by.get(pidOf(a.key)), n = Number(a.key.split(':')[4]); if (row && QUIZ[n]) { row.picks[n] = 'ABCD'[a.data.c] || ''; if (a.data.right) row.score++; } });
  ts.forEach((t) => { const row = by.get(pidOf(t.key)), n = Number(t.key.split(':')[4]); if (row && ASKS[n]) row.typed[n] = t.data.text; });
  return { show: s.show, questions: QUIZ.map((q) => q.text), asks: ASKS.map((_, i) => askText(s, i)), rows: [...by.values()].sort((a, b) => b.score - a.score) };
}
