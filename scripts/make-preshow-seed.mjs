// Writes api/_preshow-seed.js, the deck watchabouna.com/preshow shows until Andrew saves his own.
// The slides come from two places, nothing here is written by hand:
//   The Show on Slate (../andrewishak/private/slate/projects/abouna.js, PJ.theShow): each part is one slide, its
//   title on the screen and his words as the notes only he sees. Before is the pre-show, After the post-show.
//   The published press kit (watchabouna.com/api/press): the cast and crew for the thank-yous, with the pictures
//   the kit has, and the behind the scenes pictures with their captions.
// Run it again only to start over from Slate: once he has saved from /preshow, his row is the deck and this
// file is not read.
//   node scripts/make-preshow-seed.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
globalThis.window = {};
// The project file is a plain script that sets window.PROJECT.
(0, eval)(readFileSync(join(root, '..', 'andrewishak', 'private', 'slate', 'projects', 'abouna.js'), 'utf8'));
const show = globalThis.window.PROJECT.theShow;

const r = await fetch('https://www.watchabouna.com/api/press');
if (!r.ok) throw new Error('press kit ' + r.status);
const kit = (await r.json()).kit;

const local = (u) => String(u || '').replace(/^https:\/\/www\.watchabouna\.com\//, '/');
const people = (role) => kit.cast.filter((p) => p.role === role).map((p) => ({ src: local(p.pic), name: p.name.replace(/\s+/g, ' '), sub: '' }));
const part = (p, extra = {}) => ({ id: p.id, part: p.when === 'After' ? 'post' : 'pre', kind: 'slide', title: p.screen || p.t, line: '', notes: p.words || '', link: '', pics: [], ...extra });
const by = (id) => show.find((p) => p.id === id);

const pre = [
  { id: 'open', part: 'pre', kind: 'title', title: 'Abouna', line: 'Episode Two', notes: '', link: '', pics: [] },
  // His five questions come after the quiz (Andrew, 2026-12-04): api/preshow.js reads the quiz slide in after 'survey',
  // so they sit after it here and the quiz lands just ahead of them.
  ...['doors', 'quiz', 'survey', 'q-eat', 'q-place', 'church', 'q-god', 'q-retreat', 'heather'].map((id) => part(by(id))),
  { id: 'thanks-cast', part: 'pre', kind: 'people', title: 'Thank you', line: 'Cast', notes: '', link: '', pics: people('Cast') },
  { id: 'thanks-crew', part: 'pre', kind: 'people', title: 'Thank you', line: 'Crew', notes: '', link: '', pics: people('Crew') },
  { id: 'bts', part: 'pre', kind: 'slide', title: 'Behind the scenes', line: '', notes: '', link: '', pics: kit.bts.map((b) => ({ src: local(b.w || b.f), name: b.cap || '', sub: '' })) },
  ...['talk', 'vision', 'women', 'tasoni', 'research'].map((id) => part(by(id))),
  part(by('film'), { part: 'pre', pics: [{ src: '/poster-episode-two-web.jpg', name: '', sub: '' }] })
];
const post = show.filter((p) => p.when === 'After').map((p) => part(p, p.id === 'ask' ? { line: 'watchabouna.com/signup', pics: [{ src: '/qr-signup.svg', name: '', sub: '' }] } : {}));

const used = new Set([...pre, ...post].map((s) => s.id));
const missed = show.filter((p) => !used.has(p.id));
if (missed.length) throw new Error('parts of The Show with no slide: ' + missed.map((p) => p.id).join(', '));

writeFileSync(join(root, 'api', '_preshow-seed.js'),
  '// Made by scripts/make-preshow-seed.mjs from The Show on Slate and the published press kit. Do not edit by hand:\n'
  + '// the deck he edits is the row \'abouna-preshow\', and this is only what /preshow shows before the first save.\n'
  + 'export const SEED = ' + JSON.stringify([...pre, ...post], null, 1) + ';\n');
console.log('pre-show', pre.length, 'slides, post-show', post.length, 'slides');
console.log('thank-yous:', people('Cast').length, 'cast,', people('Crew').length, 'crew,', kit.cast.filter((p) => p.pic && p.role !== 'Cast and crew').length, 'with a picture');
