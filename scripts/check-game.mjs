// Plays a whole game through against the in-memory database and checks the rules that matter on the night.
//   node scripts/check-game.mjs
import assert from 'node:assert/strict';
import { call, table } from './dev-game.mjs';
import { QUIZ, ASKS } from '../api/_game.js';

const K = 'test';
const act = (a, more = {}) => call('POST', { body: { k: K, act: a, ...more } });
const get = () => call('GET', {});
const post = (body) => call('POST', { body });

// Off until he turns it on, and nobody can join.
assert.equal((await get()).json.on, false);
assert.equal((await post({ join: { name: 'Mina S' } })).status, 409);
assert.equal((await act('on', {})).status, 200);
assert.equal((await call('POST', { body: { k: 'wrong', act: 'on' } })).status, 401);
assert.equal((await call('GET', { headers: { 'x-abouna-key': 'wrong' } })).status, 401);

// A first name and a last initial at least.
assert.equal((await post({ join: { name: 'Mina' } })).status, 400);
assert.equal((await post({ join: { name: 'Mina S', email: 'nope' } })).status, 400);
const names = ['mina s', 'Mary Ann Saleeb', 'Tony G.', 'Sara B', 'Peter H', 'Marina K', 'John T', 'Verena A', 'Mark M', 'Christine W', 'Andrew F', 'Monica R'];
const people = [];
for (const name of names) { const r = await post({ join: { name, email: name === 'Sara B' ? 'sara@example.com' : '' } }); assert.equal(r.status, 200); people.push(r.json); }
assert.equal(people[0].name, 'Mina S.');
assert.equal(people[1].name, 'Mary S.');
assert.equal(people[2].name, 'Tony G.');

// He picks the clock: ten seconds unless he says otherwise, and only one of the choices.
assert.equal((await call('GET', { headers: { 'x-abouna-key': K } })).json.secs, 10);
assert.equal((await act('secs', { n: 7 })).status, 400);
assert.equal((await act('secs', { n: 15 })).json.secs, 15);
{ const o = (await act('open', { n: 0 })).json; assert.equal(o.seconds, 15); assert.ok(Math.abs(o.ends - o.now - 15000) < 500); await act('lobby'); }

// Nothing can be answered before a question opens.
assert.equal((await post({ p: people[0].pid, n: 0, c: 1 })).status, 409);

for (let n = 0; n < QUIZ.length; n++) {
  const open = (await act('open', { n })).json;
  assert.equal(open.phase, 'open');
  const seen = (await get()).json;
  assert.equal(seen.q.text, QUIZ[n].text);
  assert.equal(seen.correct, undefined, 'the answer is not out while the question is open');
  assert.equal(seen.explain, undefined);
  assert.equal(JSON.stringify(seen).includes('"quiz"') && seen.quiz !== undefined, false, 'the key is never public');
  // Player i gets the first (12 - i) questions right, so the order at the end is known. The last player never answers.
  for (let i = 0; i < people.length - 1; i++) {
    const right = n < people.length - i - 2;
    const c = right ? QUIZ[n].correct : (QUIZ[n].correct + 1) % 4;
    const r = await post({ p: people[i].pid, n, c });
    assert.equal(r.status, 200);
    assert.equal(r.json.right, undefined, 'a phone is not told whether it was right');
  }
  // A second answer changes nothing.
  const again = await post({ p: people[0].pid, n, c: (QUIZ[n].correct + 2) % 4 });
  assert.equal(again.json.already, true);
  assert.equal(table.get('abouna-game:a:' + open.sid + ':' + people[0].pid + ':' + n).c, QUIZ[n].correct);
  // Somebody without a name, the wrong question, a choice that is not there.
  assert.equal((await post({ p: 'ffffffffffffffff', n, c: 0 })).status, 401);
  assert.equal((await post({ p: people[1].pid, n: (n + 1) % QUIZ.length, c: 0 })).status, 409);
  assert.equal((await post({ p: people[1].pid, n, c: 7 })).status, 409);
  assert.equal((await call('GET', { headers: { 'x-abouna-key': K } })).json.answered, people.length - 1);
  // He stops the clock, and the last player is too late.
  assert.equal((await act('lock')).json.phase, 'locked');
  assert.equal((await post({ p: people[11].pid, n, c: QUIZ[n].correct })).status, 409);
  const shown = (await act('reveal')).json;
  assert.equal(shown.correct, QUIZ[n].correct);
  assert.equal(shown.counts.reduce((a, b) => a + b, 0), people.length - 1);
  assert.equal((await get()).json.explain, QUIZ[n].explain);
}

// The clock runs out by itself.
const st = table.get('abouna-game');
await act('open', { n: 0 });
table.set('abouna-game', { ...table.get('abouna-game'), ends: Date.now() - 5000 });
assert.equal((await get()).json.phase, 'locked');
assert.equal((await post({ p: people[11].pid, n: 0, c: 1 })).status, 409);
table.set('abouna-game', st);

// Ten names, most right first, and no pid, email or full name on the public side.
const top = (await act('top')).json;
assert.equal(top.top.length, 10);
assert.deepEqual(top.top.map((t) => t.score), [10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
assert.equal(top.top[0].name, 'Mina S.');
const out = JSON.stringify((await get()).json);
assert.equal(out.includes('sara@example.com') || out.includes('Saleeb') || out.includes(people[0].pid), false);
// He can take a name off the list.
const dropped = (await act('drop', { p: people[0].pid })).json;
assert.equal(dropped.top[0].name, 'Mary S.');

// Then he asks them.
for (let n = 0; n < ASKS.length; n++) {
  const a = (await act('ask', { n })).json;
  assert.equal(a.mode, 'ask');
  assert.equal(/\{city\}/.test(a.q.text), false);
  assert.equal((await post({ p: people[3].pid, ask: n, text: '  Falafel   <b>Drive-In</b> ' })).status, 200);
  assert.equal((await post({ p: people[3].pid, ask: n, text: '' })).status, 400);
  assert.equal((await post({ p: 'ffffffffffffffff', ask: n, text: 'hi' })).status, 401);
  const mineNow = (await call('GET', { headers: { 'x-abouna-key': K } })).json;
  assert.deepEqual(mineNow.answers, [{ text: 'Falafel bDrive-In/b', name: 'Sara B.' }]);
  assert.deepEqual((await get()).json.shown, [], 'nothing typed reaches the screen until he puts it there');
  assert.deepEqual((await act('show', { text: 'Falafel bDrive-In/b' })).json.shown, ['Falafel bDrive-In/b']);
}

// The sheet he keeps.
const sheet = (await act('export')).json;
assert.equal(sheet.rows.length, people.length);
assert.equal(sheet.rows[0].score, 10);
assert.equal(sheet.rows.find((r) => r.email).email, 'sara@example.com');

// Off again, and a test run can be cleared.
assert.equal((await act('clear')).status, 400);
assert.equal((await act('clear', { sure: true })).status, 200);
assert.equal([...table.keys()].filter((k) => k.startsWith('abouna-game:')).length, 0);
assert.equal((await act('off')).json.on, false);
assert.equal((await get()).json.on, false);
console.log('check-game: a whole game played through, every rule held.');
process.exit(0);
