// node test.mjs — checks the PRD status rules, redaction, and hook inclusion filter.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { newSession, reduce, deriveStatus, toTimelineItem, mergeSubagents, sessionStats } from './state.mjs';
import { redact, isHiddenPath } from './redact.mjs';
import { DEFAULTS } from './config.mjs';

const cfg = DEFAULTS;
const T = 1_000_000;
const run = (evs) => evs.reduce((s, e, i) => reduce(s, { sid: 'a', ts: T + i * 1000, ...e }), newSession('a'));
const st = (s, dt = 0) => deriveStatus(s, s.lastEventAt + dt, cfg);

// Stop = Turn Complete, not "done"; tool failure ≠ session error
let s = run([{ ev: 'SessionStart' }, { ev: 'UserPromptSubmit' }, { ev: 'PreToolUse', tool: 'Bash', tuid: 't1', kind: 'test' }]);
assert.equal(st(s), 'running');
s = reduce(s, { sid: 'a', ts: T + 9000, ev: 'PostToolUseFailure', tool: 'Bash', tuid: 't1', err: 'exit 1' });
assert.equal(st(s), 'running', 'tool failure must not mark session Error');
assert.equal(s.tools.get('t1').status, 'failed');
s = reduce(s, { sid: 'a', ts: T + 10000, ev: 'Stop', bg: 0 });
assert.equal(st(s), 'complete');
// the start folder: first cwd, moved only by a fresh 'startup' (a replayed demo), never by a later cd or a resume
s = run([{ ev: 'SessionStart', src: 'startup', cwd: '/r/agen' }, { ev: 'PreToolUse', cwd: '/r/agen/x' }, { ev: 'SessionStart', src: 'resume', cwd: '/r/y' }]);
assert.equal(s.startCwd, '/r/agen');
assert.equal(reduce(s, { sid: 'a', ts: T + 9000, ev: 'SessionStart', src: 'startup', cwd: '/r/aplikasi' }).startCwd, '/r/aplikasi');

// Permission: explicit, wins over time; resolved by PostToolUse
s = run([{ ev: 'UserPromptSubmit' }, { ev: 'PreToolUse', tool: 'Bash', tuid: 'x' }, { ev: 'PermissionRequest', tool: 'Bash' }]);
assert.equal(st(s, 99 * 60e3), 'permission', 'explicit permission beats stale/stalled inference');
s = reduce(s, { sid: 'a', ts: T + 5000, ev: 'PostToolUse', tool: 'Bash', tuid: 'x' });
assert.equal(st(s), 'running');

// Input via AskUserQuestion and elicitation
s = run([{ ev: 'UserPromptSubmit' }, { ev: 'PreToolUse', tool: 'AskUserQuestion', tuid: 'q' }]);
assert.equal(st(s), 'input');
s = run([{ ev: 'UserPromptSubmit' }, { ev: 'Notification', ntype: 'elicitation_dialog' }]);
assert.equal(st(s), 'input');
s = run([{ ev: 'Stop' }, { ev: 'Notification', ntype: 'idle_prompt' }]);
assert.equal(st(s), 'complete', 'idle_prompt is not escalated');

// Time inference: estimated labels only, never Error
s = run([{ ev: 'UserPromptSubmit' }]);
assert.equal(st(s, 11 * 60e3), 'stalled');
assert.equal(st(s, 61 * 60e3), 'stale');
s = run([{ ev: 'Stop' }]);
assert.equal(st(s, 6 * 60e3), 'idle');

// Background tasks, StopFailure, SessionEnd, disconnected source
assert.equal(st(run([{ ev: 'UserPromptSubmit' }, { ev: 'Stop', bg: 2 }])), 'background');
assert.equal(st(run([{ ev: 'UserPromptSubmit' }, { ev: 'StopFailure', err: 'rate_limit' }])), 'error');
s = run([{ ev: 'UserPromptSubmit' }, { ev: 'SessionEnd', reason: 'prompt_input_exit' }]);
assert.equal(st(s), 'ended'); assert.equal(s.endReason, 'prompt_input_exit');
assert.equal(deriveStatus(run([{ ev: 'UserPromptSubmit' }]), T, cfg, { sourceOk: false }), 'unknown', 'disconnected ≠ ended');

// Subagent Stop does not end the main turn
s = run([{ ev: 'UserPromptSubmit' }, { ev: 'SubagentStart', aid: 'g1', atype: 'Explore' }, { ev: 'Stop', aid: 'g1', bg: 0 }]);
assert.equal(st(s), 'running');
s = reduce(s, { sid: 'a', ts: T + 9000, ev: 'SubagentStop', aid: 'g1' });
assert.equal(s.subagents.get('g1').status, 'done');

// A CEO's sub-session: role + parent only from the app's Background header + the brief's marker
{
  const { childMark } = await import('./public/roles.js');
  const ceo = 'F6B9DE04-89ee-49eb-8927-9ae9856adc37', bg = 'Background (from the session that started this one):\nBengkelin …\n';
  assert.deepEqual(childMark(`${bg}[bengkelin-role: Cyan_Code | ceo: ${ceo}]\nTugas`), { role: 'Cyan_Code', parent: ceo.toLowerCase() });
  assert.equal(childMark(`Tolong [bengkelin-role: Cyan_Code | ceo: ${ceo}]`), null, 'no Background header → not a sub-session');
  assert.equal(childMark(`${bg}[bengkelin-role: Gold_Team | ceo: ${ceo}]`), null, 'the CEO role is not a sub-session role');
  assert.equal(childMark(`${bg}[bengkelin-role: Blue_Hat | ceo: ${ceo}]`), null, 'unknown role');
  assert.equal(childMark(`${bg}[bengkelin-role: Cyan_Code | ceo: abc]`), null, 'parent must be a session UUID');
  assert.equal(childMark(undefined), null);
  const k = run([{ ev: 'UserPromptSubmit', role: 'Red_Shield', parent: 'p1' }, { ev: 'UserPromptSubmit' }]);
  assert.deepEqual([k.role, k.parent], ['Red_Shield', 'p1'], 'later prompts keep the first prompt\'s role');
}

// File changes come only from edit tools, attributed to Claude
s = run([{ ev: 'PostToolUse', tool: 'Edit', tuid: 'e', kind: 'edit', file: 'C:/b/x.ts' }, { ev: 'PostToolUse', tool: 'Read', tuid: 'r', kind: 'read', file: 'C:/b/y.ts' }]);
assert.deepEqual([...s.files.keys()], ['C:/b/x.ts']);

// Redaction dataset (PRD §21 privacy)
const secrets = [
  ['curl -H "Authorization: Bearer abcdefghijklmnop123"', 'abcdefghijklmnop123'],
  ['export ANTHROPIC_API_KEY=sk-ant-api03-AAAAAAAAAAAAAAAAAAAA', 'sk-ant-api03'],
  ['git clone https://user:hunter2pass@github.com/x/y', 'hunter2pass'],
  ['gh auth login --with-token ghp_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'ghp_aaaa'],
  ['mysql -u root -pSup3rS3cret db', 'Sup3rS3cret'],
  ['DB_PASSWORD="p@ss w0rd" npm start', 'p@ss w0rd'],
  ['aws s3 ls # AKIAABCDEFGHIJKLMNOP', 'AKIAABCDEFGHIJKLMNOP'],
  ['token: eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijk', 'eyJhbGciOiJIUzI1NiJ9'],
  ['npm publish --otp 123456 --token=npm_abcdefgh1234', 'npm_abcdefgh1234'],
  ['xoxb-1234567890-abcdefghij', 'xoxb-1234567890'],
  ['-----BEGIN RSA PRIVATE KEY-----\nMIIEow\n-----END RSA PRIVATE KEY-----', 'MIIEow'],
];
for (const [input, leaked] of secrets) assert.ok(!redact(input).includes(leaked), `leak: ${input} → ${redact(input)}`);
assert.equal(redact('npm run test'), 'npm run test', 'ordinary commands untouched');
assert.ok(isHiddenPath('C:/b/.env', cfg.hiddenPatterns) && isHiddenPath('C:/b/app/secrets/db.json', cfg.hiddenPatterns) && isHiddenPath('k/server.pem', cfg.hiddenPatterns));
assert.ok(!isHiddenPath('C:/b/src/env.ts', cfg.hiddenPatterns));

// Hook: only Bengkelin sessions are recorded; metadata-only by default
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bm-'));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bengkelin-'));
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ roots: [{ path: root, label: 'Bengkelin' }] }));
const hook = (h) => spawnSync(process.execPath, ['hook.mjs'], { input: JSON.stringify(h), env: { ...process.env, BENGKELIN_MONITOR_DIR: dir }, cwd: path.dirname(fileURLToPath(import.meta.url)) });
const r = hook({ hook_event_name: 'PreToolUse', session_id: 'other', cwd: os.tmpdir(), tool_name: 'Bash', tool_input: { command: 'ls' } });
assert.equal(r.status, 0); assert.equal(r.stdout.length, 0, 'hook never writes stdout');
hook({ hook_event_name: 'UserPromptSubmit', session_id: 'mine', cwd: path.join(root, 'api'), prompt: 'my secret plan' });
hook({ hook_event_name: 'PreToolUse', session_id: 'mine', cwd: os.tmpdir(), tool_name: 'Bash', tool_use_id: 'u', tool_input: { command: 'deploy --token=supersecretvalue123 now' } });
hook({ hook_event_name: 'Stop', session_id: 'other2', cwd: 'Z:/nowhere' });
const lines = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
assert.deepEqual(lines.map((l) => l.sid), ['mine', 'mine'], 'other projects never recorded; session that cd-ed out stays included');
assert.ok(!JSON.stringify(lines).includes('secret plan'), 'prompt not stored in metadata mode');
assert.ok(!JSON.stringify(lines).includes('supersecretvalue123'));
// a CEO's sub-session: the hook keeps its role + parent, still never its prompt
hook({ hook_event_name: 'UserPromptSubmit', session_id: 'kid', cwd: root, prompt: 'Background (from the session that started this one):\nbrief rahasia\n[bengkelin-role: Purple_Card | ceo: f6b9de04-89ee-49eb-8927-9ae9856adc37]' });
const kid = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).find((l) => l.sid === 'kid');
assert.deepEqual([kid.role, kid.parent], ['Purple_Card', 'f6b9de04-89ee-49eb-8927-9ae9856adc37']);
assert.ok(!JSON.stringify(kid).includes('brief rahasia'), 'a sub-session\'s brief is not stored');
// a Task's brief (the 3D office's real conversation, speech.js): never without storeText; with it, redacted
const task = { hook_event_name: 'PreToolUse', session_id: 'mine', cwd: root, tool_name: 'Task', tool_use_id: 't1', tool_input: { subagent_type: 'billing', description: 'Pembayaran QRIS', prompt: 'brief tugas token=abcdefabcdef1234567 lalu lapor' } };
hook(task);
assert.ok(!fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').includes('brief tugas'), 'no brief without storeText');
const dirT = fs.mkdtempSync(path.join(os.tmpdir(), 'bm-'));
fs.writeFileSync(path.join(dirT, 'config.json'), JSON.stringify({ roots: [{ path: root, label: 'Bengkelin' }], storeText: true }));
spawnSync(process.execPath, ['hook.mjs'], { input: JSON.stringify(task), env: { ...process.env, BENGKELIN_MONITOR_DIR: dirT }, cwd: path.dirname(fileURLToPath(import.meta.url)) });
const told = JSON.parse(fs.readFileSync(path.join(dirT, 'events.jsonl'), 'utf8').trim().split('\n').at(-1));
assert.equal(told.desc, 'Pembayaran QRIS'); assert.match(told.brief, /^brief tugas .* lalu lapor$/); assert.ok(!told.brief.includes('abcdefabcdef1234567'), 'the brief is redacted');
// privacy (audit 2026-10-19): a command that prints a file keeps no output, a hidden path never shows in any text, a
// sub-agent's answer through Task needs storeText, payment keys are redacted
{
  const last = () => JSON.parse(fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').trim().split('\n').at(-1));
  const post = (tool_name, tool_input, tool_response, ev = 'PostToolUse', extra = {}) => { hook({ hook_event_name: ev, session_id: 'mine', cwd: root, tool_name, tool_use_id: 'p' + Math.random(), tool_input, tool_response, ...extra }); return last(); };
  assert.equal(post('Bash', { command: 'cat app/.env' }, { stdout: 'DB_PASS=hunter2plain' }).res, undefined, 'a file dump keeps no output');
  assert.equal(post('Bash', { command: 'git diff app/Pay.kt' }, { stdout: '+val key = "AbC123plain"' }).res, undefined);
  assert.equal(post('Bash', { command: 'npm test | tail -5' }, { stdout: 'Tests: 12 passed' }).res, 'Tests: 12 passed', 'filtering its own output is fine');
  assert.equal(post('mcp__plugin_obsidian_qmd__get', {}, { content: 'isi catatan' }).res, undefined, 'a note reader keeps nothing');
  assert.equal(post('Task', { subagent_type: 'qa' }, { result: 'jawaban sub-agen' }).res, undefined, 'a sub-agent answer needs storeText');
  const cat = post('Bash', { command: 'type .env' }, null, 'PreToolUse');
  assert.ok(!JSON.stringify(cat).includes('.env'), `the command hides the path: ${cat.cmd}`);
  const err = post('Bash', { command: 'node x' }, null, 'PostToolUseFailure', { error: "EACCES: open 'C:\\b\\secrets\\prod-db.json'" });
  assert.ok(!err.err.includes('prod-db') && err.err.includes('[disembunyikan]'), err.err);
  const ch1 = post('Bash', { command: 'npx vitest a.test.ts' }, null, 'PreToolUse').ch, ch2 = post('Bash', { command: 'npx vitest b.test.ts' }, null, 'PreToolUse').ch;
  assert.ok(ch1 && ch2 && ch1 !== ch2, 'two tests behind the same 2 words have their own hash');
  for (const s of ['export DB_PASS=hunter2', 'curl -u Mid-server-AbCdEf123456: https://api.midtrans.com', 'key xnd_production_abcdEFGH1234', 'sk_test_51HabcdEFGH12'])
    assert.ok(!/hunter2|AbCdEf123456|abcdEFGH1234|51HabcdEFGH12/.test(redact(s)), redact(s));
  assert.equal(redact('git push -u origin main'), 'git push -u origin main');
}
// Android test tasks are tests (the "same test failing" pattern); a word that only starts with "test" is not
for (const [cmd, kind] of [['./gradlew testDebugUnitTest', 'test'], ['./gradlew connectedDebugAndroidTest', 'test'], ['npm test', 'test'], ['echo testing', 'command']]) {
  hook({ hook_event_name: 'PreToolUse', session_id: 'mine', cwd: root, tool_name: 'Bash', tool_use_id: cmd, tool_input: { command: cmd } });
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').trim().split('\n').at(-1)).kind, kind, cmd);
}
// result summaries for the 3D glass (storeResults, on by default): a page's text, redacted; a command's last lines;
// never a file's contents
hook({ hook_event_name: 'PostToolUse', session_id: 'mine', cwd: root, tool_name: 'WebFetch', tool_use_id: 'w', tool_input: { url: 'https://play.google.com/console/app/reviews?x=1' },
  tool_response: { result: '★1 Crash di kasir\napi_key=livekey9876543210 bocor' } });
hook({ hook_event_name: 'PostToolUse', session_id: 'mine', cwd: root, tool_name: 'Read', tool_use_id: 'f', tool_input: { file_path: path.join(root, 'notes.txt') }, tool_response: { content: 'isi file rahasia' } });
hook({ hook_event_name: 'PostToolUse', session_id: 'mine', cwd: root, tool_name: 'Bash', tool_use_id: 'b', tool_input: { command: 'gradle test' }, tool_response: { stdout: 'a\nb\nc\nd\n5 tests, 1 failed' } });
const more = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).slice(-3);
assert.match(more[0].res, /★1 Crash di kasir/); assert.ok(!more[0].res.includes('livekey9876543210'), 'result text is redacted');
assert.equal(more[0].path, 'play.google.com/console/app/reviews', 'page path without its query');
assert.equal(more[1].res, undefined, 'file contents never stored'); assert.ok(!JSON.stringify(more).includes('isi file rahasia'));
assert.equal(more[2].res, 'b\nc\nd\n5 tests, 1 failed', "a command's last lines");
// narration for the glass's Agent update (storeText only): the agent's text right before the tool call in its
// transcript, redacted, thinking skipped; a sub-agent's from its own transcript
const tp = path.join(dir, 'sess.jsonl'), line = (type, content) => JSON.stringify({ type, message: { role: type, content } });
fs.writeFileSync(tp, [line('user', 'tolong cek'), line('assistant', [{ type: 'text', text: 'Pola regex menolak "+".' }]), line('assistant', [{ type: 'thinking', thinking: 'rahasia batin' }]),
  line('assistant', [{ type: 'text', text: 'Cek aturannya dulu, token=abcd1234secretvalue.' }]), line('assistant', [{ type: 'tool_use', id: 'n1', name: 'Read', input: {} }]),
  line('assistant', [{ type: 'tool_use', id: 'n2', name: 'Grep', input: {} }])].join('\n') + '\n');
fs.mkdirSync(path.join(dir, 'sess', 'subagents'), { recursive: true });
fs.writeFileSync(path.join(dir, 'sess', 'subagents', 'agent-x1.jsonl'), [line('user', 'brief'), line('assistant', [{ type: 'text', text: 'Sub-agen membaca migrasi.' }])].join('\n') + '\n');
const pre = (id, more) => hook({ hook_event_name: 'PreToolUse', session_id: 'mine', cwd: root, transcript_path: tp, tool_name: 'Read', tool_use_id: id, tool_input: {}, ...more });
const said = () => fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).at(-1).text;
pre('n1'); assert.equal(said(), undefined, 'no narration with storeText off');
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ roots: [{ path: root, label: 'Bengkelin' }], storeText: true }));
pre('n1'); assert.match(said(), /^Pola regex menolak "\+"\. Cek aturannya dulu/);
assert.ok(!said().includes('abcd1234secretvalue') && !said().includes('rahasia batin'), 'narration redacted, thinking never kept');
pre('n2'); assert.equal(said(), undefined, 'a parallel call right after another repeats nothing');
pre('n9', { agent_id: 'x1', agent_type: 'backend-data' }); assert.equal(said(), 'Sub-agen membaca migrasi.', "a sub-agent's own transcript");
hook('not json'); // must not crash
fs.rmSync(dir, { recursive: true }); fs.rmSync(root, { recursive: true });

// i18n (English): literals, composed strings, and every server timeline template get translated
globalThis.localStorage = { getItem: () => '"en"' };
const { t, tr, known } = await import('./public/i18n.js');
assert.equal(t('{0} sesi', 3), '3 sessions');
assert.equal(tr(' Perlu perhatian'), ' Needs attention');
assert.equal(tr('Turn gagal: tanpa detail'), 'Turn failed: no details');
for (const ev of ['SessionStart', 'SessionEnd', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest', 'PermissionDenied', 'Notification', 'Stop', 'StopFailure', 'SubagentStart', 'SubagentStop', 'TaskCreated', 'TaskCompleted']) {
  const s = toTimelineItem({ ev, ts: 1, tool: 'Bash', cmd: 'npm test' }).summary;
  assert.notEqual(tr(s), s, `server text without English: ${s}`);
}
// every literal passed to t()/tr() in the UI (2D + 3D) has a translation (Indonesian source → EN, SAMS English → ID)
for (const f of ['app.js', 'boards.js', 'cluster.js', 'office3d.js', 'work.js', 'speech.js']) {
  const src = fs.readFileSync(new URL(`./public/${f}`, import.meta.url), 'utf8');
  for (const [, k] of src.matchAll(/\btr?\('((?:[^'\\]|\\.)*)'/g)) assert.ok(known(k), `${f}: no translation for '${k}'`);
}
// Indonesian mode: SAMS English labels become Indonesian, Indonesian text is left alone (fresh module instance)
globalThis.localStorage = { getItem: () => '"id"' };
const ID_ = await import('./public/i18n.js?id');
assert.equal(ID_.tr('Agent update'), 'Kabar agen');
assert.equal(ID_.t('{0} of {1}', 2, 5), '2 dari 5');
assert.equal(ID_.tr('Perlu perhatian'), 'Perlu perhatian');

// 3D office walking (nav.js): round a desk, never through it (nor within an agent's radius of it); a gap held by
// another agent means no way through
const { createNav } = await import('./public/nav.js');
const nav = createNav({ x0: 0, x1: 6, z0: 0, z1: 4, boxes: [[2.5, 0, 3.5, 3]] }); // a wall from the near edge to z 3
const walk = nav.plan({ x: 1, z: 1 }, { x: 5, z: 1 });
assert.deepEqual(walk.at(-1), { x: 5, z: 1 }, 'ends on the goal');
for (let k = 0, p = { x: 1, z: 1 }; k < walk.length; p = walk[k++]) for (let s = 0; s <= 40; s++) {
  const x = p.x + (walk[k].x - p.x) * s / 40, z = p.z + (walk[k].z - p.z) * s / 40;
  assert.ok(!(x > 2.3 && x < 3.7 && z < 3.2), `walks through the desk at ${x.toFixed(2)}, ${z.toFixed(2)}`);
}
assert.equal(nav.plan({ x: 1, z: 1 }, { x: 5, z: 1 }, [{ x: 3, z: 3.5, r: 0.6 }]), null, 'another agent in the only gap');

// Sub-agents (owner's real Bengkelin sessions send only SubagentStop, with an empty agent_type): the transcript folder's
// meta.json names them, and a sub-agent known only from its file is running while that file still changes
const hookSubs = new Map([['a1', { id: 'a1', type: '', status: 'done', startedAt: null, endedAt: 50 }]]);
const subFiles = new Map([
  ['a1', { id: 'a1', type: 'general-purpose', desc: 'Digest UI_UX_SPEC Bagian 9 Langganan', startedAt: 10, mtime: 40 }],
  ['a2', { id: 'a2', type: 'general-purpose', desc: 'Digest UI_UX_SPEC Bagian 0/1 Navigasi', startedAt: 20, mtime: 990 }],
  ['a3', { id: 'a3', type: null, desc: null, startedAt: 5, mtime: 100 }]]);
const subs = Object.fromEntries(mergeSubagents(hookSubs, subFiles, { now: 1000, runMs: 600 }).map((a) => [a.id, a]));
assert.deepEqual([subs.a1.status, subs.a1.type, subs.a1.desc, subs.a1.startedAt], ['done', 'general-purpose', 'Digest UI_UX_SPEC Bagian 9 Langganan', 10], 'hook status, file name');
assert.equal(subs.a2.status, 'running', 'file still changing: running before any hook event');
assert.equal(subs.a3.status, 'done', 'file quiet past runMs: done');
assert.equal(mergeSubagents(new Map(), subFiles, { now: 1000, runMs: 600, ended: true }).find((a) => a.id === 'a2').status, 'done', 'session ended');

// ... and its description picks the robot (cluster.js roleScore; real Bengkelin descriptions, Gold = the main agent)
const { roleScore, pairRoles, pickPage, starsOf } = await import('./public/cluster.js');
// the reviews page reads each review's stars off its line (and draws them, without the "★1" in the text)
assert.deepEqual(starsOf('★1 Aplikasi tertutup sendiri'), { stars: 1, text: 'Aplikasi tertutup sendiri' });
assert.deepEqual(starsOf('Mantap, 5 bintang'), { stars: 5, text: 'Mantap,' });
assert.equal(starsOf('rating: 3 · lumayan').stars, 3);
assert.equal(starsOf('Versi 12 crash').stars, null);
// a Gradle release build is packaging, not the release (it counted as both stages)
const gearRelease = (cmd) => pickPage('Green_Gear', { status: 'running' }, {}, [{ tool: 'Bash', kind: 'build', cmd, status: 'succeeded' }], []).items.map((i) => i.title);
assert.deepEqual(gearRelease('./gradlew bundleRelease'), ['Build', 'Package APK/AAB']);
assert.deepEqual(gearRelease('./gradlew publishReleaseBundle'), ['Build', 'Release']);
assert.deepEqual(gearRelease('gh release create v1.4.0'), ['Build', 'Release']);
const pinkPage = pickPage('Pink_Headset', { status: 'running' }, {}, [{ tool: 'WebFetch', cmd: 'play.google.com', status: 'succeeded', res: '★1 crash\n★2 struk\n★5 rapi' }], []);
assert.deepEqual(pinkPage.sum.hist, [1, 0, 0, 1, 1]);
assert.equal(pinkPage.items[0].stars, 1);
// the glass shows the role page for what the agent did last (newest tool first): Pink on Google Play → its reviews,
// then a FAQ edit → its help page; nothing yet → the role's main page
const pinkS = { status: 'running', area: 'Bengkelin' }, faq = { tool: 'Edit', file: 'docs/faq.md', status: 'succeeded' }, play = { tool: 'WebFetch', cmd: 'play.google.com', status: 'succeeded' };
assert.equal(pickPage('Pink_Headset', pinkS, {}, [play, faq], []).title, 'Google Play reviews');
assert.equal(pickPage('Pink_Headset', pinkS, {}, [faq, play], []).title, 'Customer help');
assert.equal(pickPage('Pink_Headset', pinkS, {}, [], []).title, 'Customer help');
const pick = (desc) => ['Cyan_Code', 'Green_Chart', 'Purple_Card', 'Orange_Database', 'Red_Shield', 'Green_Gear', 'Pink_Headset']
  .reduce((best, tg) => { const sc = roleScore(tg, { title: desc, agentType: 'general-purpose' }); return sc > best[1] ? [tg, sc] : best; }, [null, 0])[0];
for (const [desc, tag] of [['Digest UI_UX_SPEC Bagian 9 Langganan', 'Purple_Card'], ['Digest UI_UX_SPEC Bagian 2 Kasir', 'Purple_Card'],
  ['Digest UI_UX_SPEC Bagian 0/1 Navigasi', 'Cyan_Code'], ['Digest UI_UX_SPEC Bagian 8 Pengaturan', 'Cyan_Code'],
  ['Digest UI_UX_SPEC Bagian 10 Kontrak lintas modul', 'Orange_Database'], ['Digest UI_UX_SPEC Bagian 3 Work Order', 'Orange_Database'],
  ['Extract knowledge graph from session-context.md (chunk 1/11)', 'Green_Gear'], ['Extract knowledge graph from ic_launcher.webp hdpi (chunk 2/11)', 'Cyan_Code']])
  assert.equal(pick(desc), tag, desc);
// eight digests at once (a real Bengkelin turn), seven robots: the strongest matches first, not first come first served
const digests = ['8 Pengaturan', '4 Manajemen', '3 Work Order', '2 Kasir', '0/1 Navigasi', '9 Langganan', '5-7 Keuangan/Laporan/Shift', '10 Kontrak lintas modul']
  .map((d, i) => ({ id: 'd' + i, desc: 'Digest UI_UX_SPEC Bagian ' + d }));
const team = pairRoles(digests, ['Cyan_Code', 'Green_Chart', 'Purple_Card', 'Orange_Database', 'Red_Shield', 'Green_Gear', 'Pink_Headset'],
  (tg, a) => roleScore(tg, { title: a.desc }));
assert.equal(team.get('d7'), 'Orange_Database', '"Kontrak lintas modul" (2 words) over "Work Order" (1), though listed last');
assert.equal(team.get('d0'), 'Cyan_Code'); assert.equal(team.get('d3'), 'Purple_Card');
assert.equal(team.size, 7, 'one robot each, seven robots');
assert.equal(new Set(team.values()).size, 7);

// Reports: Claude's working time is prompt → Stop of the main agent (a sub-agent's Stop doesn't end the turn), tools
// are counted by name with an MCP server's tools as one, failures and permission asks counted
{
  const r = sessionStats(run([{ ev: 'UserPromptSubmit' }, { ev: 'PreToolUse', tool: 'Bash', tuid: 'a' }, { ev: 'PostToolUseFailure', tool: 'Bash', tuid: 'a' },
    { ev: 'PreToolUse', tool: 'mcp__Claude_Browser__navigate', tuid: 'b' }, { ev: 'Stop', aid: 'g1' }, { ev: 'PermissionRequest', tool: 'Bash' },
    { ev: 'Stop' }, { ev: 'UserPromptSubmit' }, { ev: 'PreToolUse', tool: 'mcp__Claude_Browser__click', tuid: 'c' }]), 0, T + 60000);
  assert.deepEqual([r.prompts, r.tools, r.failed, r.asks], [2, 3, 1, 1]);
  assert.deepEqual(r.byTool, { Bash: 1, 'MCP Claude_Browser': 2 });
  assert.equal(r.workMs, 6000 + 1000, 'turn 1: prompt at +0 to Stop at +6 s; turn 2 still running: +7 s to the last event at +8 s');
  const nextDay = new Date(T).setHours(0, 0, 0, 0) + 864e5;
  assert.equal(sessionStats(run([{ ev: 'UserPromptSubmit' }, { ev: 'Stop' }]), nextDay).prompts, 0, 'days before since are left out');
  // the counters hold every event: still right past the 2000 events a session keeps, and a turn over midnight is split
  const many = run([{ ev: 'UserPromptSubmit' }, ...Array.from({ length: 2100 }, (_, i) => ({ ev: 'PreToolUse', tool: 'Read', tuid: `r${i}` }))]);
  assert.deepEqual([many.events.length, sessionStats(many).prompts, sessionStats(many).tools], [2000, 1, 2100]);
  const mid = new Date(2026, 9, 19).getTime(), night = [{ ts: mid - 600e3, ev: 'UserPromptSubmit' }, { ts: mid + 1800e3, ev: 'Stop' }];
  const sn = sessionStats(night.reduce((x, e) => reduce(x, { sid: 'n', ...e }), newSession('n')), mid);
  assert.deepEqual([sn.workMs, sn.prompts], [1800e3, 0], 'the 30 min after midnight count for that day, the prompt the day before');
}

// the vault by what its notes are (work.js; owner: "ga mencerminkan isinya"): a card counts the whole vault, not the
// newest notes listed, and names the folders behind it; the main agent's tasks land in their lanes
{
  const W = await import('./public/work.js');
  const feed = { context: [{ kind: 'instruksi', path: 'CLAUDE.md', reads: [] }, { kind: 'obsidian', cat: 'keputusan', group: 'decisions', path: 'a.md', at: 2, reads: [] },
    { kind: 'obsidian', cat: 'log', group: 'bugs', path: 'b.md', at: 1, reads: [{ at: 5 }] }],
    vaults: [{ vault: 'V', total: 30, cats: { keputusan: 20, log: 10 }, groups: { keputusan: { features: 5, decisions: 15 }, log: { bugs: 10 } } }] };
  assert.equal(W.vaultCard(feed, 1).total, 20, 'Keputusan & fitur: all 20 of the vault, 1 listed');
  assert.deepEqual(W.vaultCard(feed, 1).groups, [['decisions', 15], ['features', 5]]);
  assert.equal(W.vaultCard(feed, 0).total, 1); assert.equal(W.vaultCard(feed, 3).rows[0].path, 'b.md', 'just pulled: the note an agent read');
  assert.equal(W.vaultCard(feed, 4).total, 10); assert.equal(W.vaultTotal(feed), 31, 'project files + every vault note');
  const team = { s: { title: 'x' }, agents: [{ aid: null, name: 'Gold', status: 'running' }], feed: { tasks: [{ id: 1, subject: 'a', status: 'done', aid: null }, { id: 2, subject: 'b', status: 'open', aid: null }], tools: [] } };
  assert.deepEqual(W.taskBoard(team).map((k) => k.col), ['done', 'progress']);
  assert.equal(W.planColumns(team)[0].rows.length, 2);
  // no task yet: the agent's tools stand in, and one that did not succeed is never a ✓
  const ran = { ...team, feed: { tasks: [], tools: ['succeeded', 'failed', 'denied', 'cancelled', 'running'].map((status, i) => ({ id: i, tool: 'Bash', cmd: 'npm run', status, aid: null })) } };
  assert.deepEqual(W.planColumns(ran, 9)[0].rows.map((r) => r.state), ['done', 'failed', 'denied', 'cancelled', 'progress']);
  assert.ok(['failed', 'denied', 'cancelled'].every((k) => W.MARK[k][0] !== '✓'));
  // the gate's line for the rest: permission asks of sessions outside the team (not the team's own role sub-sessions)
  const sess = [{ id: 'x', status: 'permission' }, { id: 'y', status: 'permission' }, { id: 'z', status: 'input' }, { id: '22', status: 'permission' }];
  assert.deepEqual(W.othersWaiting(sess, { s: { id: 'x' }, agents: [{ aid: null }, { aid: 'sesi:22', sid: '22' }] }).map((s) => s.id), ['y']);
  // the robots' real conversation: a sub-agent's brief is the Task with its description (else the latest of its type)
  const { talkOf } = await import('./state.mjs');
  const asks = [{ tool: 'Task', cmd: 'billing', desc: 'QRIS', brief: 'kerjakan QRIS', startedAt: 1 }, { tool: 'Task', cmd: 'qa', desc: 'Audit', brief: 'audit RLS', startedAt: 2 },
    { tool: 'Task', cmd: 'qa', desc: 'Regresi', brief: 'uji regresi', startedAt: 5 }, { tool: 'Bash', cmd: 'ls', startedAt: 3 }];
  asks.push({ id: 'k9', tool: 'Task', cmd: 'billing', desc: 'QRIS', brief: 'kerjakan QRIS lagi', startedAt: 9 });
  assert.deepEqual(talkOf(asks, { desc: 'QRIS', type: 'billing', reply: 'QRIS beres' }), { brief: 'kerjakan QRIS lagi', briefId: 'k9', briefAt: 9, reply: 'QRIS beres' }, 'the latest brief of that description');
  assert.equal(talkOf(asks, { desc: null, type: 'qa', startedAt: 4 }).brief, 'audit RLS', 'no description: the latest of its type before it');
  assert.deepEqual(talkOf(asks, { desc: 'x', type: 'none' }), { brief: null, briefId: null, briefAt: null, reply: null }, 'nothing said, nothing shown');
  // problem patterns: the same test failing N runs in a row (a pass resets the count), one agent editing one file N× in
  // this turn (an earlier turn and other agents don't count), a permission past the wait, nothing once the session ended
  const { patternsOf } = await import('./state.mjs');
  const P = { testFailRepeat: 3, editRepeat: 3, waitMinutes: 10 };
  const ps = (evs) => evs.flat().reduce((x, e, i) => reduce(x, { sid: 'p', ts: T + i * 1000, ...e }), newSession('p'));
  const runT = (k, ok) => [{ ev: 'PreToolUse', tool: 'Bash', tuid: k, kind: 'test', cmd: './gradlew testDebugUnitTest', aid: 'red' }, { ev: ok ? 'PostToolUse' : 'PostToolUseFailure', tool: 'Bash', tuid: k }];
  const ed = (k, aid) => [{ ev: 'PreToolUse', tool: 'Edit', tuid: k, kind: 'edit', file: 'C:/b/Kasir.kt', aid }, { ev: 'PostToolUse', tool: 'Edit', tuid: k, kind: 'edit', file: 'C:/b/Kasir.kt', aid }];
  const fails = [{ ev: 'UserPromptSubmit' }, runT('a', false), runT('b', true), runT('c', false), runT('d', false)];
  let ps1 = ps(fails);
  assert.deepEqual(patternsOf(ps1, ps1.lastEventAt, P), [], 'only 2 fails since the pass');
  ps1 = ps([...fails, runT('e', false)]);
  assert.deepEqual(patternsOf(ps1, ps1.lastEventAt, P).map((p) => [p.type, p.n, p.aid, p.key]), [['test', 3, 'red', 'test|c']]);
  ps1 = ps([{ ev: 'UserPromptSubmit' }, ed('e1', 'blue'), ed('e2', 'blue'), { ev: 'UserPromptSubmit' }, ed('e3', 'blue'), ed('e4', 'blue'), ed('e5', null), ed('e6', 'blue')]);
  assert.deepEqual(patternsOf(ps1, ps1.lastEventAt, P).map((p) => [p.type, p.n, p.aid, p.key]), [['edit', 3, 'blue', 'edit|e3']], 'this turn, this agent');
  assert.ok(!JSON.stringify(patternsOf(ps1, ps1.lastEventAt, P).map((p) => p.key)).includes('Kasir'), 'the key never carries the path');
  ps1 = ps([{ ev: 'UserPromptSubmit' }, { ev: 'PermissionRequest', tool: 'Bash' }]);
  assert.deepEqual(patternsOf(ps1, ps1.lastEventAt + 5 * 60e3, P), []);
  assert.deepEqual(patternsOf(ps1, ps1.lastEventAt + 11 * 60e3, P).map((p) => p.type), ['wait']);
  assert.deepEqual(patternsOf(ps([...fails, runT('e', false), { ev: 'SessionEnd' }]), T + 1e9, P), [], 'an ended session has none');
  // metadata mode keeps 2 words: three different `npx vitest x` failing once each are not one test failing 3×
  const vt = (k, ch) => [{ ev: 'PreToolUse', tool: 'Bash', tuid: k, kind: 'test', cmd: 'npx vitest', ch }, { ev: 'PostToolUseFailure', tool: 'Bash', tuid: k }];
  assert.deepEqual(patternsOf(ps([{ ev: 'UserPromptSubmit' }, vt('v1', 'aa'), vt('v2', 'bb'), vt('v3', 'cc')]), T + 1e6, P), []);
  assert.equal(patternsOf(ps([{ ev: 'UserPromptSubmit' }, vt('v1', 'aa'), vt('v2', 'aa'), vt('v3', 'aa')]), T + 1e6, P)[0]?.n, 3);
  // a permission is one call: another agent's Bash finishing doesn't end the main agent's pending `rm -rf`, the asked
  // call does; a prompt known only from a Notification ends with the next call that finishes
  const { replay, MAX_EVENTS } = await import('./state.mjs');
  const bash = (k, ch, aid, ev = 'PreToolUse') => ({ ev, tool: 'Bash', tuid: k, ch, aid });
  let pm = ps([{ ev: 'UserPromptSubmit' }, bash('m', 'rm'), bash('s', 'nt', 'sub1'), { ev: 'PermissionRequest', tool: 'Bash', ch: 'rm' }, bash('s', 'nt', 'sub1', 'PostToolUse')]);
  assert.equal(pm.pending?.type, 'permission', 'a sub-agent\'s npm test does not answer it');
  pm = reduce(pm, { sid: 'p', ts: T + 1e5, ...bash('m', 'rm', undefined, 'PostToolUse') });
  assert.equal(pm.pending, null, 'the asked call finishing does');
  pm = ps([{ ev: 'UserPromptSubmit' }, bash('m', 'rm'), { ev: 'Notification', ntype: 'permission_prompt' }, bash('m', 'rm', undefined, 'PostToolUse')]);
  assert.equal(pm.pending, null, 'a Notification-only prompt ends too');
  // replay past MAX_EVENTS keeps what only the dropped events had: the role and parent, the model, the files
  let big = ps([{ ev: 'SessionStart', model: 'claude-opus-5-5', cwd: 'C:/b' }, { ev: 'UserPromptSubmit', role: 'Cyan_Code', parent: 'p1' },
    { ev: 'PostToolUse', tool: 'Edit', tuid: 'e0', kind: 'edit', file: 'C:/b/a.kt' }, ...Array.from({ length: MAX_EVENTS }, (_, i) => ({ ev: 'PreToolUse', tool: 'Read', tuid: `x${i}` }))]);
  const late = replay(big, { sid: 'p', ts: big.lastEventAt - 1, ev: 'PreToolUse', tool: 'Grep', tuid: 'late' });
  assert.deepEqual([late.role, late.parent, late.model, late.startCwd, late.files.size, late.events.length], ['Cyan_Code', 'p1', 'claude-opus-5-5', 'C:/b', 1, MAX_EVENTS]);
  // token use: API list prices per model (cache writes 1.25× / 2× input), fast mode, no price for an unknown model; a
  // transcript read on from where it stopped, a message split over lines counted once, text never kept
  const U = await import('./usage.mjs');
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);
  near(U.costOf('claude-opus-5-5', { input_tokens: 1e6, output_tokens: 1e6, cache_read_input_tokens: 1e6, cache_creation_input_tokens: 2e6, cache_creation: { ephemeral_1h_input_tokens: 1e6 } }), 4 + 20 + 0.2 + 5 + 8);
  near(U.costOf('claude-opus-5-5[1m]', { output_tokens: 1e6, speed: 'fast' }), 40);
  near(U.costOf('claude-haiku-4-5-20251001', { input_tokens: 1e6 }), 1);
  assert.equal(U.costOf('claude-unknown-9', { input_tokens: 5 }), null);
  const tfile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bm-u-')), 't.jsonl');
  const line = (id, out, text) => JSON.stringify({ type: 'assistant', timestamp: '2026-10-19T05:00:00Z', message: { model: 'claude-sonnet-5-5', id, content: [{ type: 'text', text }], usage: { input_tokens: 10, output_tokens: out } } }) + '\n';
  fs.writeFileSync(tfile, line('m1', 100, 'rahasia satu') + line('m1', 100, 'rahasia dua') + JSON.stringify({ type: 'user', message: { content: 'x' } }) + '\n');
  let uf = U.usageOf(tfile, 1);
  assert.deepEqual([U.usageTotal([uf]).out, U.usageTotal([uf]).in, uf.model], [100, 10, 'claude-sonnet-5-5'], 'one message, counted once');
  fs.appendFileSync(tfile, line('m2', 50, 'tiga'));
  uf = U.usageOf(tfile, 5000);
  near(U.usageTotal([uf]).cost, (20 * 2 + 150 * 10) / 1e6);
  assert.ok(!JSON.stringify([...uf.msgs.values(), uf.days]).includes('rahasia'), 'only numbers are kept');
  const S = await import('./public/speech.js');
  assert.deepEqual(S.exchange({ brief: 'brief', briefId: 't:1' }).map((l) => [l.who, l.kind, l.id]), [['ceo', 'brief', 't:1']]);
  assert.deepEqual(S.exchange({}), []);
  const lines = S.wrap((s) => s.length, 'satu dua tiga empat lima enam tujuh delapan', 10, 2);
  assert.equal(lines.length, 2); assert.ok(lines.every((l) => l.length <= 10) && lines[1].endsWith('…'), 'two lines at most, the rest cut with …');
  assert.ok(S.sayFor('x') >= 4 && S.sayFor('x'.repeat(400)) <= 9);
  // a CEO's role sub-session (its own feed) counts on the CEO's boards, under its robot's key
  const kid = { aid: 'sesi:22', sid: '22', tag: 'Cyan_Code', name: 'Cyan', status: 'running' };
  const tf = W.teamFeed({ tasks: [{ id: 1, subject: 'rencana', status: 'open', aid: null }], tools: [{ id: 'a', tool: 'Read', startedAt: 1, aid: null }] }, [{ aid: null }, kid],
    (id) => (id === '22' ? { tasks: [{ id: 2, subject: 'Pengaturan', status: 'done', aid: null }], tools: [{ id: 'b', tool: 'Edit', startedAt: 2, aid: 'x' }] } : null));
  assert.deepEqual(tf.tasks.map((k) => k.aid), [null, 'sesi:22']);
  assert.deepEqual(tf.tools.map((k) => [k.id, k.aid]), [['b', 'sesi:22'], ['a', null]], 'newest first, the sub-session\'s own sub-agents fold into its robot');
  assert.equal(W.teamFeed({ tools: [] }, [{ aid: null }], () => null).tools.length, 0, 'no sub-session: the feed as it was');
  // its vault reads land on the CEO's row of the same note ("Baru ditarik agen"); a note only it read is added
  const note = (path, reads) => ({ path, kind: 'obsidian', cat: 'keputusan', reads });
  const vf = W.teamFeed({ context: [note('a.md', []), note('b.md', [{ aid: null, at: 1 }])] }, [{ aid: null }, kid],
    (id) => (id === '22' ? { context: [note('a.md', [{ aid: null, at: 5 }]), note('b.md', []), note('c.md', [{ aid: 'y', at: 3 }])] } : null));
  assert.deepEqual(vf.context.map((c) => [c.path, c.reads.map((r) => r.aid)]), [['a.md', ['sesi:22']], ['b.md', [null]], ['c.md', ['sesi:22']]]);
  assert.deepEqual(W.vaultCard(vf, 3).rows.map((c) => c.path), ['a.md', 'c.md', 'b.md'], 'just pulled: newest read first');
}

// the chest logo screen (chest.js): lit by the agent's state, dark on the visor's blink
{
  const { eyesClosed } = await import('./public/face.js');
  assert.equal(eyesClosed('idle', 0.05), true); assert.equal(eyesClosed('idle', 1), false);
  assert.equal(eyesClosed('error', 0.05), false, 'only open eyes blink');
  const { createChest } = await import('./public/chest.js');
  const mesh = { material: { emissiveMap: null } }, c = createChest(mesh);
  c.update('offline', 'ended', 1, 10); assert.ok(mesh.material.emissiveIntensity > 0.3 && mesh.material.emissiveIntensity < 0.6, 'off duty: dim, still readable');
  c.update('active', 'running', 1, 10); assert.ok(mesh.material.emissiveIntensity > 1.5, 'at work: bright');
  c.update('active', 'running', 0.05, 10); assert.ok(mesh.material.emissiveIntensity < 0.2, 'dark while the eyes blink');
  c.update('active', 'permission', 0.6, 10); assert.ok(mesh.material.emissiveIntensity > 1, 'waiting on you: the pulse');
}

// the server itself (audit 2026-10-19), in a child process with its own data dir - never the owner's: retention keeps what
// hooks append and the reader starts over, the HTTP guards, the Raw view, the permission gate, a role's report
{
  const sdir = fs.mkdtempSync(path.join(os.tmpdir(), 'bm-srv-'));
  const day = 864e5, now = Date.now(), line = (e) => JSON.stringify(e) + '\n';
  fs.writeFileSync(path.join(sdir, 'config.json'), JSON.stringify({ roots: [], retentionDays: 7 }));
  fs.writeFileSync(path.join(sdir, 'events.jsonl'), line({ ts: now - 10 * day, ev: 'SessionStart', sid: 'old' }) + line({ ts: now, ev: 'SessionStart', sid: 'a' }) + line({ ts: now + 1, ev: 'UserPromptSubmit', sid: 'a' }));
  const script = `
    import fs from 'node:fs'; import http from 'node:http'; import assert from 'node:assert/strict';
    const S = await import(${JSON.stringify(new URL('./server.mjs', import.meta.url).href)});
    const ev = ${JSON.stringify(path.join(sdir, 'events.jsonl'))};
    S.readNew();
    fs.appendFileSync(ev, JSON.stringify({ ts: Date.now() + 2, ev: 'Stop', sid: 'a', title: 'x'.repeat(200) }) + '\\n'); // longer than the pruned line
    S.applyRetention(); S.readNew();
    assert.deepEqual([S.sessions.has('old'), S.sessions.get('a')?.events.length, fs.readFileSync(ev, 'utf8').trim().split('\\n').length], [false, 3, 3], 'retention');
    const t = Date.now() + 10, put = (e, i) => S.ingest({ sid: 'p', ts: t + i, ...e });
    [{ ev: 'PreToolUse', tool: 'Bash', tuid: 't1', ch: 'rm', cmd: 'rm -rf' }, { ev: 'PermissionRequest', tool: 'Bash', ch: 'rm', cmd: 'rm -rf' }, { ev: 'PostToolUse', tool: 'Bash', tuid: 't1', ch: 'rm' },
      { ev: 'PostToolUseFailure', tool: 'Edit', tuid: 'e1', file: 'C:/b/.env', err: 'Notifikasi auth: ok' }].forEach(put);
    assert.equal(S.permissions(S.sessions.get('p'))[0].result, 'allowed', 'gate');
    S.ingest({ sid: 'k', ts: t, ev: 'UserPromptSubmit', role: 'Cyan_Code', parent: 'p' }); S.ingest({ sid: 'k', ts: t + 60e3, ev: 'Stop' });
    const R = S.report(1); assert.deepEqual([R.roles.find((r) => r.tag === 'Cyan_Code').count], [1], 'a role sub-session counts for its role');
    const srv = await S.start(0), port = srv.address().port;
    const get = (p, o = {}) => new Promise((ok) => { const r = http.request({ port, path: p, headers: { host: '127.0.0.1:' + port }, ...o }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => ok([res.statusCode, b])); }); r.end(o.body); });
    assert.equal((await get('/', { headers: { host: 'evil.test:' + port } }))[0], 421, 'host');
    assert.equal((await get('/api/config', { method: 'POST', headers: { host: '127.0.0.1:' + port, 'content-type': 'text/plain' }, body: '{}' }))[0], 415, 'json only');
    assert.equal((await get('/api/config', { method: 'POST', headers: { host: '127.0.0.1:' + port, 'content-type': 'application/json', origin: 'http://evil.test' }, body: '{}' }))[0], 403, 'origin');
    assert.notEqual((await get('/..%2fconfig.json'))[0], 200, 'traversal');
    const [rs, rb] = await get('/api/session/p/raw');
    assert.ok(rs === 200 && JSON.parse(rb).length === 4 && !rb.includes('.env') && !rb.includes('"tp"'), 'raw: ' + rs + ' ' + rb.slice(0, 200));
    console.log('server ok'); process.exit(0);`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, BENGKELIN_MONITOR_DIR: sdir }, encoding: 'utf8', timeout: 30e3 });
  assert.ok(r.stdout.includes('server ok'), `server checks failed:\n${r.stdout}\n${r.stderr}`);
  fs.rmSync(sdir, { recursive: true, force: true });
}

console.log('ok — all checks passed');
