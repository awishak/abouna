// A local stand-in for the site while working on the game: the pages off disk, /api/game run for real, and the
// database kept in memory. Nothing here touches Supabase.   node scripts/dev-game.mjs   then localhost:4173/game
// The password is "test". `table` and `handler` are exported so scripts/check-game.mjs can play a game through.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

process.env.SUPABASE_URL = 'http://db.local';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'x';
process.env.ABOUNA_ADMIN_PASSWORD = 'test';

export const table = new Map();
const like = (pat) => new RegExp('^' + pat.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
const json = (status, obj) => new Response(obj === null ? null : JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });

const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url), q = u.searchParams, method = init.method || 'GET';
  const key = q.get('key') || '';
  const match = key.startsWith('eq.') ? (k) => k === key.slice(3) : key.startsWith('like.') ? (k) => like(key.slice(5)).test(k) : () => true;
  if (method === 'GET') {
    let rows = [...table.entries()].filter(([k]) => match(k)).sort((a, b) => a[0].localeCompare(b[0])).map(([k, data]) => ({ key: k, data }));
    const off = Number(q.get('offset') || 0), lim = Math.min(1000, Number(q.get('limit') || 1000));
    return json(200, rows.slice(off, off + lim));
  }
  if (method === 'POST') {
    const row = JSON.parse(init.body);
    const merge = /merge-duplicates/.test((init.headers || {}).prefer || '');
    if (table.has(row.key) && !merge) return json(409, { code: '23505', message: 'duplicate key value' });
    table.set(row.key, row.data);
    return json(201, [{ key: row.key, data: row.data }]);
  }
  if (method === 'DELETE') { [...table.keys()].filter(match).forEach((k) => table.delete(k)); return json(204, null); }
  return json(405, {});
};

export const { default: handler } = await import('../api/game.js');
const { default: preshow } = await import('../api/preshow.js');

// One call to the API, the way Vercel would make it.
export async function call(method, { headers = {}, query = {}, body } = {}) {
  let status = 200, out = '';
  const head = {};
  const res = { setHeader: (k, v) => { head[k] = v; }, status: (s) => { status = s; return res; }, end: (t) => { out = t; } };
  await handler({ method, headers, query, body }, res);
  return { status, head, json: out ? JSON.parse(out) : null };
}

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGES = { '/': 'index.html', '/play': 'play.html', '/game': 'game.html', '/preshow': 'preshow.html', '/slideshow': 'slideshow.html' };
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webp': 'image/webp' };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  http.createServer(async (req, rs) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/api/game') {
      let raw = '';
      for await (const c of req) raw += c;
      const r = await call(req.method, { headers: req.headers, query: Object.fromEntries(u.searchParams), body: raw ? JSON.parse(raw) : undefined });
      rs.writeHead(r.status, { 'content-type': 'application/json' });
      return rs.end(JSON.stringify(r.json));
    }
    if (u.pathname === '/api/preshow') {
      let raw = '', status = 200, out = '';
      for await (const c of req) raw += c;
      const res = { setHeader: () => {}, status: (x) => { status = x; return res; }, end: (t) => { out = t; } };
      await preshow({ method: req.method, headers: req.headers, query: Object.fromEntries(u.searchParams), body: raw ? JSON.parse(raw) : undefined }, res);
      rs.writeHead(status, { 'content-type': 'application/json' });
      return rs.end(out);
    }
    // The press kit is public and only read, so /slideshow gets the real one.
    if (u.pathname === '/api/press') { const r = await realFetch('https://www.watchabouna.com/api/press'); rs.writeHead(r.status, { 'content-type': 'application/json' }); return rs.end(await r.text()); }
    if (u.pathname.startsWith('/api/')) { rs.writeHead(404, { 'content-type': 'application/json' }); return rs.end('{}'); }
    const file = PAGES[u.pathname] || u.pathname.slice(1);
    try {
      const data = await readFile(path.join(root, path.normalize(file).replace(/^(\.\.[/\\])+/, '')));
      rs.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
      rs.end(data);
    } catch (e) { rs.writeHead(404); rs.end('Not here.'); }
  }).listen(4173, () => console.log('http://localhost:4173/game   password: test'));
}
