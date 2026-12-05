// The site on port 8771 with the dropbox function wired to a stand-in for Supabase on port 8772: the one table
// and the storage calls api/drop.js makes, kept in memory. No real keys are read, nothing leaves the machine.
// For scripts/check-drop.mjs when the real project should not be touched:
//   node scripts/dev-standin.mjs &
//   SUPABASE_URL=http://127.0.0.1:8772 SUPABASE_SERVICE_ROLE_KEY=standin node scripts/check-drop.mjs
// CARD='{"mode":"on","support":"https://example.org/give"}' seeds the row Slate would publish.
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const KEY = 'standin';
process.env.SUPABASE_URL = 'http://127.0.0.1:8772';
process.env.SUPABASE_SERVICE_ROLE_KEY = KEY;
process.env.ABOUNA_ADMIN_PASSWORD = 'tiki-test'; // the password scripts/check-preshow.mjs types

const rows = new Map();     // key -> { key, data, updated_at }
const buckets = new Map();  // id -> { public, objects: Map(path -> { type, bytes }) }
// The public bucket Slate's press kit pictures sit in; /preshow adds its pictures there under preshow/.
buckets.set('abouna-kit', { id: 'abouna-kit', public: true, file_size_limit: 52428800, allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp'], objects: new Map() });
if (process.env.CARD) rows.set('abouna-card', { key: 'abouna-card', data: JSON.parse(process.env.CARD) });

const read = async (req) => { const parts = []; for await (const c of req) parts.push(c); return Buffer.concat(parts); };
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = decodeURIComponent(url.pathname);
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-headers', '*');
  res.setHeader('access-control-allow-methods', 'GET, POST, PUT, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  const json = (code, o) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
  const authed = req.headers.apikey === KEY;
  const raw = await read(req);

  if (p === '/rest/v1/andrewishak_data') {
    if (!authed) return json(401, { message: 'no key' });
    if (req.method === 'POST') { const b = JSON.parse(raw.toString()); rows.set(b.key, b); return json(201, [b]); }
    let list = [...rows.values()];
    for (const f of url.searchParams.getAll('key')) {
      const [op, ...rest] = f.split('.'); const v = rest.join('.');
      if (op === 'eq') list = list.filter((r) => r.key === v);
      if (op === 'like') list = list.filter((r) => r.key.startsWith(v.replace(/\*$/, '')));
      if (op === 'gte') list = list.filter((r) => r.key >= v);
      if (op === 'lt') list = list.filter((r) => r.key < v);
    }
    if (req.method === 'DELETE') { list.forEach((r) => rows.delete(r.key)); return json(200, []); }
    list.sort((a, b) => (a.key < b.key ? -1 : 1));
    if ((url.searchParams.get('order') || '').endsWith('.desc')) list.reverse();
    const limit = Number(url.searchParams.get('limit')) || list.length;
    return json(200, list.slice(0, limit));
  }

  if (p === '/storage/v1/bucket' && req.method === 'POST') {
    if (!authed) return json(401, { message: 'no key' });
    const b = JSON.parse(raw.toString());
    if (buckets.has(b.id)) return json(409, { message: 'The resource already exists' });
    buckets.set(b.id, { ...b, objects: new Map() });
    return json(200, { name: b.id });
  }
  let m = p.match(/^\/storage\/v1\/object\/upload\/sign\/([^/]+)\/(.+)$/);
  if (m) {
    const bucket = buckets.get(m[1]);
    if (req.method === 'POST') {
      if (!authed) return json(401, { message: 'no key' });
      if (!bucket) return json(400, { message: 'Bucket not found' });
      return json(200, { url: '/object/upload/sign/' + m[1] + '/' + m[2] + '?token=t' });
    }
    if (req.method === 'PUT') {
      if (!bucket || url.searchParams.get('token') !== 't') return json(400, { message: 'no' });
      const type = req.headers['content-type'] || '';
      if (!(bucket.allowed_mime_types || []).includes(type)) return json(415, { message: 'mime type ' + type + ' is not supported' });
      if (raw.length > bucket.file_size_limit) return json(413, { message: 'too large' });
      bucket.objects.set(m[2], { type, bytes: raw });
      return json(200, { Key: m[1] + '/' + m[2] });
    }
  }
  m = p.match(/^\/storage\/v1\/object\/list\/([^/]+)$/);
  if (m && req.method === 'POST') {
    if (!authed) return json(401, { message: 'no key' });
    const bucket = buckets.get(m[1]); const { prefix } = JSON.parse(raw.toString());
    return json(200, bucket ? [...bucket.objects.keys()].filter((k) => k.startsWith(prefix)).map((k) => ({ name: k.slice(prefix.length) })) : []);
  }
  m = p.match(/^\/storage\/v1\/object\/public\/([^/]+)\/(.+)$/);
  if (m) {
    const o = buckets.get(m[1]) && buckets.get(m[1]).public && buckets.get(m[1]).objects.get(m[2]);
    if (!o) return json(400, { message: 'Bucket not found' }); // abouna-drop is private
    res.setHeader('content-type', o.type); return res.end(o.bytes);
  }
  m = p.match(/^\/storage\/v1\/object\/([^/]+)\/(.+)$/);
  if (m && req.method === 'GET') {
    const o = authed && buckets.get(m[1]) && buckets.get(m[1]).objects.get(m[2]);
    if (!o) return json(authed ? 404 : 401, { message: 'no' });
    res.setHeader('content-type', o.type); return res.end(o.bytes);
  }
  m = p.match(/^\/storage\/v1\/object\/([^/]+)$/);
  if (m && req.method === 'DELETE') {
    if (!authed) return json(401, { message: 'no key' });
    const bucket = buckets.get(m[1]); const { prefixes } = JSON.parse(raw.toString());
    if (bucket) prefixes.forEach((k) => bucket.objects.delete(k));
    return json(200, []);
  }
  return json(404, { message: 'the stand-in does not know ' + req.method + ' ' + p });
}).listen(8772, () => console.log('stand-in database up 8772'));

const { default: drop } = await import(ROOT + '/api/drop.js');
const { default: preshow } = await import(ROOT + '/api/preshow.js');
const types = { '.webp': 'image/webp', '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.css': 'text/css', '.js': 'text/javascript', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.ico': 'image/x-icon', '.m4v': 'video/mp4' };
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/drop') {
    const raw = (await read(req)).toString();
    const shim = { status(c) { res.statusCode = c; return shim; }, setHeader(k, v) { res.setHeader(k, v); return shim; }, end(b) { res.end(b); return shim; } };
    return drop({ method: req.method, query: Object.fromEntries(url.searchParams), body: raw, headers: req.headers }, shim);
  }
  if (url.pathname === '/api/preshow') {
    const raw = (await read(req)).toString();
    const shim = { status(c) { res.statusCode = c; return shim; }, setHeader(k, v) { res.setHeader(k, v); return shim; }, end(b) { res.end(b); return shim; } };
    return preshow({ method: req.method, query: Object.fromEntries(url.searchParams), body: raw, headers: req.headers }, shim);
  }
  let p = url.pathname;
  if (p === '/drop') p = '/drop.html';
  if (p === '/preshow') p = '/preshow.html';
  if (p === '/slideshow') p = '/slideshow.html';
  // The press kit is public and only read, so /slideshow gets the real one.
  if (p === '/api/press') { const r = await fetch('https://www.watchabouna.com/api/press'); res.setHeader('content-type', 'application/json'); return res.end(await r.text()); }
  if (p === '/') p = '/index.html';
  const f = join(ROOT, p);
  if (!existsSync(f) || p.includes('..')) { res.statusCode = 404; return res.end('no'); }
  res.setHeader('content-type', types[extname(f)] || 'application/octet-stream');
  res.end(readFileSync(f));
}).listen(8771, () => console.log('site up 8771'));
