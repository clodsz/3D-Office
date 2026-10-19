// node demo.mjs <bengkelin-root> — feeds fake hook payloads through hook.mjs (into BENGKELIN_MONITOR_DIR) to exercise every status.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(process.argv[2] || '.');
const here = path.dirname(fileURLToPath(import.meta.url));
const send = (h) => spawnSync(process.execPath, [path.join(here, 'hook.mjs')], { input: JSON.stringify({ transcript_path: null, permission_mode: 'default', ...h }) });
const sub = (p) => path.join(root, p);
// the team's tasks (TaskCreated / TaskCompleted, each by its agent): the Whiteboard, Kanban and Design pages fill from them
function demoTasks(send, sid, cwd) {
  for (const [id, aid, subject, done] of [['t1', null, 'Import 8 robot ke office.glb', true], ['t2', 'sa2', 'Balas ulasan ★1: kasir tertutup sendiri', false],
    ['t3', 'sa4', 'Build AAB rilis 1.4', true], ['t4', 'sa5', 'Migrasi tabel work order (004)', true], ['t5', 'sa6', 'Paywall: trial 7 hari', false],
    ['t6', 'sa7', 'Riset kata kunci ASO kasir bengkel', true], ['t7', null, 'Tinjau hasil semua sub-agen', false]]) {
    const ev = { session_id: sid, cwd, task_id: id, task_subject: subject, ...(aid ? { agent_id: aid } : {}) };
    send({ hook_event_name: 'TaskCreated', ...ev });
    if (done) send({ hook_event_name: 'TaskCompleted', ...ev });
  }
}
function vaultWork(sid, k) {
  const cwd = sub('3D Office Vault');
  for (const [i, [tool, rel]] of [['Read', 'kb/wiki/index.md'], ['Read', 'dev/decisions/nama-agen-warna.md'], ['Edit', 'dev/sessions/dev-log-2026-10-18.md'], ['Write', 'dev/features/fungsi-perabot-kantor.md']].entries()) {
    const ev = { session_id: sid, cwd, tool_name: tool, tool_use_id: `${k}v${i}`, tool_input: { file_path: path.join(cwd, rel) } };
    send({ hook_event_name: 'PreToolUse', ...ev });
    send({ hook_event_name: 'PostToolUse', ...ev, duration_ms: 60 });
  }
}

const S = {
  perm: 'demo-perm-0001', input: 'demo-input-0002', run: 'demo-run-0003', err: 'demo-err-0004', done: 'demo-done-0005', bg: 'demo-bg-0006', end: 'demo-end-0007', other: 'demo-other-0008',
};
send({ hook_event_name: 'SessionStart', session_id: S.perm, cwd: sub('dashboard'), source: 'startup', session_title: 'Hook collector' });
send({ hook_event_name: 'UserPromptSubmit', session_id: S.perm, cwd: sub('dashboard'), prompt: 'secret prompt' });
send({ hook_event_name: 'PreToolUse', session_id: S.perm, cwd: sub('dashboard'), tool_name: 'Bash', tool_use_id: 'p1', tool_input: { command: 'npm install --token=abcd1234secret' } });
send({ hook_event_name: 'PermissionRequest', session_id: S.perm, cwd: sub('dashboard'), tool_name: 'Bash', tool_input: { command: 'npm install --token=abcd1234secret' } });

send({ hook_event_name: 'SessionStart', session_id: S.input, cwd: sub('furnitur'), source: 'startup', session_title: 'Furniture rig' });
send({ hook_event_name: 'UserPromptSubmit', session_id: S.input, cwd: sub('furnitur') });
send({ hook_event_name: 'PreToolUse', session_id: S.input, cwd: sub('furnitur'), tool_name: 'AskUserQuestion', tool_use_id: 'q1', tool_input: {} });

send({ hook_event_name: 'SessionStart', session_id: S.run, cwd: root, source: 'startup', session_title: 'Robot import' });
send({ hook_event_name: 'UserPromptSubmit', session_id: S.run, cwd: root });
send({ hook_event_name: 'SubagentStart', session_id: S.run, cwd: root, agent_id: 'sa1', agent_type: 'Explore' });
send({ hook_event_name: 'PreToolUse', session_id: S.run, cwd: root, tool_name: 'Edit', tool_use_id: 'r1', tool_input: { file_path: sub('rig.py') } });
send({ hook_event_name: 'PostToolUse', session_id: S.run, cwd: root, tool_name: 'Edit', tool_use_id: 'r1', tool_input: { file_path: sub('rig.py') }, duration_ms: 120 });
send({ hook_event_name: 'PostToolUse', session_id: S.run, cwd: root, tool_name: 'Write', tool_use_id: 'r3', tool_input: { file_path: sub('.env') } });
send({ hook_event_name: 'PreToolUse', session_id: S.run, cwd: root, tool_name: 'Bash', tool_use_id: 'r2', tool_input: { command: 'npm test -- --watch=false' } });
send({ hook_event_name: 'PostToolUse', session_id: S.run, cwd: root, tool_name: 'Bash', tool_use_id: 'r2', tool_input: { command: 'npm test -- --watch=false' }, duration_ms: 3400,
  tool_response: { stdout: '> bengkelin-agen@1.0.0 test\n> vitest run\n Test Files  6 passed (6)\n      Tests  42 passed (42)\n   Duration  3.40s' } });
// a support sub-agent on the complaints: a FAQ edit, then reading Google Play reviews (Pink's "Ulasan Google Play" page)
const pink = { session_id: S.run, cwd: root, agent_id: 'sa2', agent_type: 'customer-support' };
send({ hook_event_name: 'SubagentStart', ...pink });
send({ hook_event_name: 'PostToolUse', ...pink, tool_name: 'Edit', tool_use_id: 's1', tool_input: { file_path: sub('docs/faq.md') }, duration_ms: 90 });
const reviews = { url: 'https://play.google.com/console/u/0/developers/app/user-feedback/reviews' };
send({ hook_event_name: 'PreToolUse', ...pink, tool_name: 'WebFetch', tool_use_id: 's2', tool_input: reviews });
send({ hook_event_name: 'PostToolUse', ...pink, tool_name: 'WebFetch', tool_use_id: 's2', tool_input: reviews, duration_ms: 2300, tool_response: { result: [
  '★1 (contoh) Aplikasi tertutup sendiri saat buka Kasir — token=abc123secret',
  '★2 (contoh) Struk tidak tercetak lewat printer bluetooth',
  '★5 (contoh) Work order jadi rapi, mantap',
].join('\n') } });
// one sub-agent per remaining role, so every robot's glass has its page (descriptions pick the robot, roles.js)
const role = (id, type, title, steps) => {
  const a = { session_id: S.run, cwd: root, agent_id: id, agent_type: type };
  send({ hook_event_name: 'SubagentStart', ...a, description: title });
  steps.forEach(([tool, input, res], i) => {
    const u = `${id}-${i}`;
    send({ hook_event_name: 'PreToolUse', ...a, tool_name: tool, tool_use_id: u, tool_input: input });
    send({ hook_event_name: 'PostToolUse', ...a, tool_name: tool, tool_use_id: u, tool_input: input, duration_ms: 400 + i * 900, ...(res ? { tool_response: tool === 'Bash' ? { stdout: res } : { result: res } } : {}) });
  });
};
role('sa3', 'qa-security', 'QA & security audit', [['Bash', { command: './gradlew test' }, 'BUILD SUCCESSFUL in 12s\n42 tests completed, 0 failed'], ['Bash', { command: 'npm audit --omit=dev' }, 'found 0 vulnerabilities']]);
role('sa4', 'release-ops', 'Release pipeline', [['Edit', { file_path: sub('app/build.gradle') }], ['Bash', { command: './gradlew bundleRelease' }, 'BUILD SUCCESSFUL in 41s\napp-release.aab (18.2 MB)']]);
role('sa5', 'backend-data', 'Backend & data migration', [['Edit', { file_path: sub('app/data/migrations/004_work_order.sql') }], ['Bash', { command: 'supabase db push' }, 'Applying migration 004_work_order.sql...\nFinished supabase db push.']]);
role('sa6', 'billing', 'Payment & subscription', [['Write', { file_path: sub('app/billing/Paywall.kt') }], ['Bash', { command: './gradlew testBilling' }, 'BillingTest > trial_expires PASSED\nBillingTest > restore_purchase PASSED']]);
role('sa7', 'growth-aso', 'Growth & ASO research', [['WebSearch', { query: 'aplikasi kasir bengkel android' }, '(contoh) 10 aplikasi kasir bengkel terbaik 2026\n(contoh) Kata kunci: kasir bengkel, work order, servis motor'], ['Edit', { file_path: sub('fastlane/metadata/android/id-ID/short_description.txt') }]]);
demoTasks(send, S.run, root);

send({ hook_event_name: 'SessionStart', session_id: S.err, cwd: root, source: 'startup' });
send({ hook_event_name: 'UserPromptSubmit', session_id: S.err, cwd: root });
send({ hook_event_name: 'PreToolUse', session_id: S.err, cwd: root, tool_name: 'Bash', tool_use_id: 'e1', tool_input: { command: 'npm run build' } });
send({ hook_event_name: 'PostToolUseFailure', session_id: S.err, cwd: root, tool_name: 'Bash', tool_use_id: 'e1', tool_input: { command: 'npm run build' }, error: 'Exit code 2', duration_ms: 8300 });
send({ hook_event_name: 'StopFailure', session_id: S.err, cwd: root, error: 'overloaded' });

send({ hook_event_name: 'SessionStart', session_id: S.done, cwd: sub('3D Office Vault'), source: 'startup', session_title: 'Vault notes' });
send({ hook_event_name: 'UserPromptSubmit', session_id: S.done, cwd: sub('3D Office Vault') });
// a session writing the vault's notes (the drawer shows the vault: what it holds, what this session wrote and read)
vaultWork(S.done, 'd');
send({ hook_event_name: 'Stop', session_id: S.done, cwd: sub('3D Office Vault'), background_tasks: [] });

send({ hook_event_name: 'SessionStart', session_id: S.bg, cwd: sub('dashboard'), source: 'startup', session_title: 'Dev server' });
send({ hook_event_name: 'UserPromptSubmit', session_id: S.bg, cwd: sub('dashboard') });
// the background task is a tool call like any other: without it the holo has nothing to show for this session
const dev = { session_id: S.bg, cwd: sub('dashboard'), tool_name: 'Bash', tool_use_id: 'b1', tool_input: { command: 'npm run dev', run_in_background: true } };
send({ hook_event_name: 'PreToolUse', ...dev });
send({ hook_event_name: 'PostToolUse', ...dev, duration_ms: 180, tool_response: { stdout: 'Command running in background with ID: b1' } });
send({ hook_event_name: 'Stop', session_id: S.bg, cwd: sub('dashboard'), background_tasks: [{ id: 'b1' }], last_assistant_message: 'Dev server jalan di latar (npm run dev), log dipantau.' });

send({ hook_event_name: 'SessionStart', session_id: S.end, cwd: root, source: 'startup', session_title: 'Old session' });
send({ hook_event_name: 'SessionEnd', session_id: S.end, cwd: root, reason: 'prompt_input_exit' });

send({ hook_event_name: 'SessionStart', session_id: S.other, cwd: 'C:\\Windows\\Temp', source: 'startup', session_title: 'NOT BENGKELIN' });
console.log('demo events written');
