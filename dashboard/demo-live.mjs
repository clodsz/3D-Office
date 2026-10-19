// BENGKELIN_MONITOR_DIR=<demo dir> node demo-live.mjs <bengkelin-root> [--turns=N] [--fast]
// Keeps the demo team at work, like samsai.co's looping session (owner, 2026-10-18: "didalam holonya itu tidak ada
// animasinya ketika bekerja ... di sams ... berjalan data asli dan bervariasi"): the CEO plans, sends a varied wave of
// sub-agents out, each runs its role's tools with real timing and output (now and then a failure), the plan advances,
// the turn ends and the next one starts. Every event goes through hook.mjs, so the glass reads it exactly like a real
// session's; each agent also writes its transcript (<demo dir>/transcripts/) the way Claude Code does - a sentence, then
// the tool call -, which the hook reads for the glass's Agent update (storeText). Ctrl+C stops it. Writes into the demo
// dir only: never into the owner's real hook data.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = process.env.BENGKELIN_MONITOR_DIR;
if (!DIR) { console.error('set BENGKELIN_MONITOR_DIR to the demo data dir (never the real one)'); process.exit(1); }
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}`));
const root = path.resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) || '.');
const turns = Number(arg('turns')?.split('=')[1]) || Infinity, speed = arg('fast') ? 0.05 : 1;
const here = path.dirname(fileURLToPath(import.meta.url));
const send = (h) => new Promise((done) => {
  const p = spawn(process.execPath, [path.join(here, 'hook.mjs')], { stdio: ['pipe', 'ignore', 'ignore'] });
  p.on('exit', done); p.stdin.end(JSON.stringify({ transcript_path: null, permission_mode: 'default', ...h }));
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms * speed));
const jitter = (ms) => Math.round(ms * (0.7 + Math.random() * 0.6));
const shuffle = (a) => a.map((x) => [Math.random(), x]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);
const repo = (p) => path.join(root, p), kt = (p) => repo('app/src/main/java/id/bengkelin/' + p);

const SID = 'demo-run-0003', CWD = repo(''), TP = path.join(DIR, 'transcripts', `${SID}.jsonl`);
const CEO = { session_id: SID, cwd: CWD, transcript_path: TP };
const tpOf = (aid) => (aid ? path.join(TP.replace(/\.jsonl$/, ''), 'subagents', `agent-${aid}.jsonl`) : TP);
// an assistant line also carries its API message's model, id and usage, as Claude Code writes them (the dashboard's
// token use, usage.mjs): the context grows with each call and is read back from the cache, the new part is written to it
const ctx = new Map(); let msgN = 0;
function usageFor(aid) {
  const prev = ctx.get(aid) || 18000, grow = 400 + Math.floor(Math.random() * 2400);
  ctx.set(aid, prev + grow);
  return { input_tokens: 2 + Math.floor(Math.random() * 6), cache_creation_input_tokens: grow, cache_read_input_tokens: prev, output_tokens: 60 + Math.floor(Math.random() * 840),
    cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: grow }, speed: 'standard' };
}
function log(aid, type, content) { // a transcript line as Claude Code writes it: one message per line
  const f = tpOf(aid); fs.mkdirSync(path.dirname(f), { recursive: true });
  const message = type === 'assistant' ? { model: aid ? 'claude-sonnet-5-5' : 'claude-opus-5-5', id: `msg_demo_${run}_${++msgN}`, role: type, content, usage: usageFor(aid) } : { role: type, content };
  fs.appendFileSync(f, JSON.stringify({ type, timestamp: new Date().toISOString(), message }) + '\n');
}
const say = (aid, text) => text && log(aid, 'assistant', [{ type: 'text', text }]);

let n = 0; const run = Date.now().toString(36); // tool ids unique across restarts (the server merges a tool's events by id)
// one tool call: what the agent says, the call (transcript), PreToolUse, the run itself, PostToolUse (or
// PostToolUseFailure), its result (transcript), then a pause to read it
async function step(who, { tool, input, out, ms = 900, failP = 0, fail, say: line }) {
  const id = `live-${run}-${++n}`, aid = who.agent_id, h = { ...who, tool_name: tool, tool_use_id: id, tool_input: input }, d = jitter(ms);
  say(aid, line); log(aid, 'assistant', [{ type: 'tool_use', id, name: tool, input }]);
  await send({ hook_event_name: 'PreToolUse', ...h });
  await sleep(d);
  const failed = Math.random() < failP;
  if (failed) await send({ hook_event_name: 'PostToolUseFailure', ...h, error: fail, duration_ms: d });
  else await send({ hook_event_name: 'PostToolUse', ...h, duration_ms: d, ...(out ? { tool_response: /^(Bash|PowerShell)$/.test(tool) ? { stdout: out } : { result: out } } : {}) });
  log(aid, 'user', [{ type: 'tool_result', tool_use_id: id, content: (failed ? fail : out) || '' }]);
  await sleep(jitter(2600));
  return failed;
}
const bash = (command, out, ms, say, more) => ({ tool: 'Bash', input: { command }, out, ms, say, ...more });
const edit = (file, say) => ({ tool: 'Edit', input: { file_path: file }, ms: 300, say });
const read = (file, say) => ({ tool: 'Read', input: { file_path: file }, ms: 200, say });
const grep = (pattern, dir, say) => ({ tool: 'Grep', input: { pattern, path: dir }, ms: 400, say });
const REVIEWS = ['★1 (contoh) Aplikasi tertutup sendiri saat buka Kasir', '★2 (contoh) Struk tidak tercetak lewat printer bluetooth', '★5 (contoh) Work order jadi rapi, mantap',
  '★4 (contoh) Laporan harian membantu, tolong tambah ekspor Excel', '★1 (contoh) Login OTP tidak masuk-masuk', '★3 (contoh) Pengingat servis kadang telat'];

// each role's agent: its type and brief (roles.js matches them to its robot) and the tools it can reach for, each with
// the sentence it says first
const TEAM = {
  Cyan: { id: 'sa1', type: 'frontend-ui', desc: 'Rapikan layar Kasir dan Work Order (Compose UI)', steps: [
    read(kt('ui/kasir/KasirScreen.kt'), 'Layar Kasir masih memakai Column biasa, jadi daftar item yang panjang terasa berat. Aku cek strukturnya dulu sebelum mengubah.'),
    edit(kt('ui/kasir/KasirScreen.kt'), 'Daftar item kuganti ke LazyColumn, dan total dipindah ke bawah supaya tetap terlihat saat menggulir.'),
    edit(kt('ui/workorder/WorkOrderListScreen.kt'), 'Kartu work order disamakan dengan gaya Kasir: status jadi chip berwarna, tanggal di kanan.'),
    grep('LazyColumn', kt('ui'), 'Cari layar lain yang masih memakai pola daftar lama.'),
    edit(kt('ui/navigation/NavGraph.kt'), 'Rute Tutup Shift belum terdaftar di navigasi. Kutambahkan setelah layar Kasir.'),
    edit(repo('app/src/main/res/drawable/ic_launcher_foreground.xml'), 'Ikon launcher masih versi lama, jadi foreground-nya kuganti ke logo Bengkelin yang baru.'),
    bash('./gradlew :app:assembleDebug', 'BUILD SUCCESSFUL in 38s\n52 actionable tasks: 9 executed, 43 up-to-date', 3800, 'Build debug dulu untuk memastikan perubahan UI terkompilasi.'),
    bash('./gradlew ktlintCheck', 'BUILD SUCCESSFUL in 6s', 1600, 'Jalankan ktlint sebelum diserahkan ke QA.', { failP: 0.3, fail: 'Exit code 1\nKasirScreen.kt:84:1 Unexpected blank line(s) before "}"' })] },
  Red: { id: 'sa3', type: 'qa-security', desc: 'Uji regresi dan audit keamanan RLS', steps: [
    bash('./gradlew testDebugUnitTest', 'BUILD SUCCESSFUL in 24s\n128 tests completed, 0 failed', 4200, 'Jalankan unit test penuh setelah perubahan data dan UI.',
      { failP: 0.3, fail: 'Exit code 1\nWorkOrderTotalTest > diskon_persen FAILED\n128 tests completed, 1 failed' }),
    grep('auth.uid()', repo('supabase/migrations'), 'Audit RLS: setiap policy harus memakai auth.uid() supaya bengkel tidak bisa melihat data bengkel lain.'),
    read(repo('supabase/migrations/005_rls_work_order.sql'), 'Policy work_order kubaca utuh, karena IDOR biasanya muncul di policy update.'),
    bash('npm audit --omit=dev', 'found 0 vulnerabilities', 1400, 'Cek dependensi skrip web untuk celah yang sudah diketahui.'),
    edit(repo('app/src/test/java/id/bengkelin/WorkOrderTotalTest.kt'), 'Tambah kasus diskon persen di atas 100 supaya total tidak pernah negatif.'),
    bash('./gradlew connectedDebugAndroidTest', 'Starting 18 tests on Pixel_7(AVD) - 14\nFinished 18 tests on Pixel_7(AVD) - 14\nBUILD SUCCESSFUL in 1m 12s', 5200, 'Uji instrumentasi di emulator untuk alur Kasir sampai struk.')] },
  Green: { id: 'sa4', type: 'release-ops', desc: 'Siapkan rilis dan pipeline CI', steps: [
    edit(repo('app/build.gradle.kts'), 'Naikkan versionCode ke 42 dan versionName ke 1.4.1 untuk rilis berikutnya.'),
    bash('./gradlew bundleRelease', 'BUILD SUCCESSFUL in 41s\napp-release.aab (18.4 MB)', 4600, 'Build AAB rilis untuk diunggah ke jalur internal.'),
    bash('./gradlew signingReport', 'Variant: release\nConfig: release\nStore: bengkelin-release.jks\nValid until: 2051', 1800, 'Pastikan rilis ditandatangani dengan keystore produksi, bukan debug.'),
    edit(repo('.github/workflows/android.yml'), 'CI belum menjalankan ktlint, jadi langkahnya kutambahkan sebelum test.'),
    bash('scripts/backup-db.sh', 'Backup selesai: backup-2026-10-18.sql.gz (2.1 MB)', 2400, 'Backup database dulu sebelum migrasi dijalankan di produksi.'),
    bash('graphify update .', 'Code graph updated.', 1500, 'Perbarui knowledge graph supaya agen lain melihat struktur kode terbaru.')] },
  Orange: { id: 'sa5', type: 'backend-data', desc: 'Migrasi tabel shift dan sinkron data', steps: [
    edit(repo('supabase/migrations/006_shift_kas.sql'), 'Tabel shift butuh kolom kas_awal dan kas_akhir, plus indeks per bengkel.'),
    bash('supabase db push', 'Applying migration 006_shift_kas.sql...\nFinished supabase db push.', 3000, 'Terapkan migrasinya ke database Supabase.'),
    read(kt('data/repository/WorkOrderRepository.kt'), 'Repository work order masih menulis langsung ke server. Aku lihat dulu jalur offline-nya.'),
    edit(kt('data/repository/WorkOrderRepository.kt'), 'Simpan dulu ke Room, lalu tandai syncPending supaya tetap jalan saat bengkel offline.'),
    bash('supabase db diff', 'No schema changes found', 2100, 'Pastikan skema lokal dan remote sudah sama.'),
    grep('syncPending', kt('data/sync'), 'Cari semua yang membaca syncPending sebelum aturan sinkron diubah.')] },
  Purple: { id: 'sa6', type: 'billing', desc: 'Pembayaran QRIS dan langganan', steps: [
    edit(kt('billing/Paywall.kt'), 'Paywall kini menampilkan harga bulanan dan tahunan, dengan masa trial 14 hari yang ditulis jelas.'),
    read(kt('billing/PlayBillingClient.kt'), 'Cek alur restore purchase sebelum menambah QRIS.'),
    edit(kt('billing/InvoiceGenerator.kt'), 'Invoice perlu nomor urut per bengkel dan NPWP opsional.'),
    { tool: 'WebFetch', input: { url: 'https://docs.midtrans.com/reference/qris' }, out: 'QRIS · Charge API\nPOST /v2/charge dengan payment_type=qris\nResponse: actions[].url berisi string QR', ms: 2200,
      say: 'Baca dokumentasi QRIS Midtrans untuk format charge-nya.' },
    bash('./gradlew testBilling', 'BillingTest > trial_expires PASSED\nBillingTest > restore_purchase PASSED\nBillingTest > qris_pending PASSED', 3100, 'Jalankan test billing: trial, restore, dan QRIS yang masih pending.')] },
  Lime: { id: 'sa7', type: 'growth-aso', desc: 'Riset kata kunci dan listing Play Store', steps: [
    { tool: 'WebSearch', input: { query: 'aplikasi kasir bengkel android' }, out: '(contoh) 10 aplikasi kasir bengkel terbaik 2026\n(contoh) Kata kunci: kasir bengkel, work order, servis motor', ms: 2600,
      say: 'Cari aplikasi pesaing dan kata kunci yang dipakai pemilik bengkel.' },
    { tool: 'WebFetch', input: { url: 'https://play.google.com/store/apps/details?id=id.bengkelin' }, out: '(contoh) Bengkelin — Kasir & Work Order Bengkel\nRating 4,3 · 1 rb+ download', ms: 1900,
      say: 'Lihat listing Bengkelin sekarang: rating dan jumlah unduhan.' },
    edit(repo('fastlane/metadata/android/id-ID/short_description.txt'), 'Deskripsi singkat kuganti agar memuat "kasir bengkel" dan "work order".'),
    edit(repo('fastlane/metadata/android/id-ID/full_description.txt'), 'Deskripsi panjang ditambah fitur Shift & Kas dan laporan harian.'),
    bash('python scripts/aso_keywords.py', 'kasir bengkel 74\nservis motor 61\nwork order 38', 2300, 'Hitung skor kata kunci dari hasil riset.')] },
  Pink: { id: 'sa2', type: 'customer-support', desc: 'Tanggapi ulasan dan perbarui bantuan', steps: [
    { tool: 'WebFetch', input: { url: 'https://play.google.com/console/u/0/developers/app/user-feedback/reviews' }, get out() { return shuffle(REVIEWS).slice(0, 3).join('\n'); }, ms: 2300,
      say: 'Ambil ulasan terbaru di Play Console. Yang bintang 1–2 kudahulukan.' },
    edit(repo('docs/faq.md'), 'Tambahkan jawaban FAQ untuk struk yang tidak tercetak lewat printer bluetooth.'),
    edit(repo('docs/panduan/kasir.md'), 'Panduan Kasir diperbarui dengan langkah tutup shift.'),
    read(repo('docs/bug-reports/2026-10-18.md'), 'Baca laporan bug hari ini untuk dicocokkan dengan keluhan di ulasan.'),
    edit(kt('notif/ReminderServis.kt'), 'Pengingat servis kadang telat, jadi jadwal notifikasinya kupindah ke WorkManager.')] },
};

// what the owner asks for, turn by turn: the CEO's plan (4 todos), its spec, the roles it sends out, what it says
const TURNS = [
  { ask: 'Kerjakan fitur Shift & Kas sesuai UI_UX_SPEC.', todos: ['Baca spesifikasi Shift & Kas', 'Migrasi tabel shift', 'Layar tutup shift', 'Uji & catat hasil'],
    spec: 'docs/UI_UX_SPEC.md', team: ['Orange', 'Cyan', 'Red', 'Purple'],
    say: ['Aku pecah jadi empat langkah: spesifikasi, migrasi, layar, lalu uji.', 'Baca bagian Shift & Kas di UI_UX_SPEC dulu supaya tim bekerja dari aturan yang sama.',
      'Data, layar, pembayaran, dan QA bisa jalan bersamaan, jadi kubagi ke tim.', 'Shift & Kas selesai: tabel shift sudah dimigrasi, layar tutup shift jadi, dan test lulus.'] },
  { ask: 'Banyak keluhan di Play Store soal crash di Kasir, tolong ditangani.', todos: ['Kumpulkan keluhan pengguna', 'Perbaiki crash Kasir', 'Perbarui FAQ & listing', 'Siapkan rilis 1.4.1'],
    spec: 'docs/prd.md', team: ['Pink', 'Cyan', 'Lime', 'Green', 'Red'],
    say: ['Mulai dari keluhan pengguna, lalu perbaikan, FAQ, dan rilis.', 'Cek PRD untuk prioritas. Crash di Kasir masuk P0.',
      'Dukungan mengumpulkan ulasan, frontend memperbaiki crash, QA menguji, rilis menyiapkan 1.4.1.', 'Crash Kasir diperbaiki, FAQ dan listing diperbarui, dan rilis 1.4.1 siap diunggah.'] },
  { ask: 'Review roadmap Q4 dan mulai QRIS.', todos: ['Review roadmap Q4', 'Pembayaran QRIS', 'Audit keamanan RLS', 'Build rilis internal'],
    spec: 'docs/roadmap.md', team: ['Purple', 'Red', 'Orange', 'Green', 'Cyan', 'Lime', 'Pink'],
    say: ['Roadmap dulu, lalu QRIS, audit keamanan, dan build internal.', 'Roadmap Q4 menaruh QRIS di urutan pertama, sebelum laporan bulanan.',
      'Ini menyentuh semua bagian, jadi seluruh tim ikut.', 'QRIS sudah masuk build internal, dan audit RLS tidak menemukan celah.'] },
];

async function agent(role, k, T) { // one sub-agent: brief from the CEO (Task), its steps, its answer back
  const a = TEAM[role], who = { ...CEO, agent_id: a.id, agent_type: a.type }, id = `live-${run}-task-${++n}`;
  // the CEO's words to it (the Task prompt, as Claude Code sends it) - the 3D office's conversation shows them (storeText)
  const prompt = `${a.desc}. Konteks dari pemilik: "${T.ask}" Kerjakan di repo Bengkelin sesuai CLAUDE.md, lalu laporkan singkat apa yang berubah dan apa yang belum.`;
  const task = { ...CEO, tool_name: 'Task', tool_use_id: id, tool_input: { subagent_type: a.type, description: a.desc, prompt } };
  await sleep(k * 700);
  log(null, 'assistant', [{ type: 'tool_use', id, name: 'Task', input: task.tool_input }]);
  await send({ hook_event_name: 'PreToolUse', ...task });
  log(a.id, 'user', prompt);
  fs.writeFileSync(tpOf(a.id).replace(/\.jsonl$/, '.meta.json'), JSON.stringify({ agentType: a.type, description: a.desc })); // as Claude Code does
  await send({ hook_event_name: 'SubagentStart', ...who });
  const ran = [];
  for (const s of shuffle(a.steps).slice(0, 4 + Math.floor(Math.random() * 3))) ran.push({ s, failed: await step(who, s) }); // ~30-45 s, a SAMS session's pace
  // its report back: what it changed and how the checks went - from the steps it actually ran this time
  const bad = ran.find((x) => x.failed), checked = ran.filter((x) => /^(Bash|PowerShell)$/.test(x.s.tool));
  const done = [`${a.desc}: selesai.`, ...ran.filter((x) => x.s.tool === 'Edit').slice(-2).map((x) => x.s.say),
    bad ? `Catatan: ${bad.s.input.command} gagal (${bad.s.fail.split('\n').at(-1)}), perlu dicek lagi.` : checked.length ? `${checked.map((x) => x.s.input.command).join(', ')} lulus.` : ''].filter(Boolean).join(' ');
  say(a.id, done);
  await send({ hook_event_name: 'SubagentStop', ...who, background_tasks: [], last_assistant_message: done });
  await send({ hook_event_name: 'PostToolUse', ...task, tool_response: { result: done } });
  log(null, 'user', [{ type: 'tool_result', tool_use_id: id, content: done }]);
}

await send({ hook_event_name: 'SessionStart', ...CEO, source: 'resume', session_title: 'Robot import' });
for (let i = 0; i < turns; i++) {
  const T = TURNS[i % TURNS.length], ids = T.todos.map((_, j) => `plan-${j + 1}`), done = (j) => send({ hook_event_name: 'TaskCompleted', ...CEO, task_id: ids[j], task_subject: T.todos[j] });
  log(null, 'user', T.ask);
  await send({ hook_event_name: 'UserPromptSubmit', ...CEO, prompt: T.ask });
  for (const [j, subject] of T.todos.entries()) await send({ hook_event_name: 'TaskCreated', ...CEO, task_id: ids[j], task_subject: subject });
  await step(CEO, { tool: 'TodoWrite', input: { todos: T.todos.map((content) => ({ content, status: 'pending' })) }, ms: 150, say: T.say[0] });
  await step(CEO, read(repo(T.spec), T.say[1]));
  await done(0);
  const team = shuffle(T.team).slice(0, Math.max(3, T.team.length - Math.floor(Math.random() * 2)));
  say(null, T.say[2]);
  await Promise.all(team.map((r, k) => agent(r, k, T)));
  await done(1); await done(2);
  await step(CEO, bash('./gradlew check', 'BUILD SUCCESSFUL in 52s\n214 tests completed, 0 failed', 4000, 'Semua tim selesai. Jalankan pemeriksaan penuh sebelum melapor.'));
  await done(3);
  say(null, T.say[3]);
  await send({ hook_event_name: 'Stop', ...CEO, background_tasks: [], last_assistant_message: T.say[3] });
  console.log(`turn ${i + 1}: ${team.join(', ')}`);
  await sleep(2500); // the owner reads the answer, then asks for the next thing
}
