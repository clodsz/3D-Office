// UI language. Indonesian is the source text; English comes from the table below.
// Chosen per browser (localStorage bm.lang); switching reloads the page.
// ponytail: plain literals are translated by exact match on the rendered DOM (translate / watch);
// composed strings go through t(fmt, ...args). Server-made activity & timeline text is matched by PAT.
// Text inside code, pre, textarea, [dir=auto] (session titles) and .chg (paths) is never touched.

const KEY = 'bm.lang';
export const lang = (() => { try { return JSON.parse(localStorage.getItem(KEY)) === 'en' ? 'en' : 'id'; } catch { return 'id'; } })();
export const locale = lang === 'en' ? 'en-GB' : 'id-ID';
export function setLang(l) { try { localStorage.setItem(KEY, JSON.stringify(l)); } catch {} location.reload(); }

const EN = {
  // the 3D office on the whole screen (app.js officeFull)
  'Layar penuh': 'Full screen', 'Layar penuh (F)': 'Full screen (F)', 'Keluar layar penuh': 'Exit full screen', 'Keluar layar penuh (F / Esc)': 'Exit full screen (F / Esc)',
  'Kantor 3D layar penuh': '3D office full screen', 'Tutup detail / dialog / layar penuh': 'Close details / dialog / full screen',
  // Whiteboard / Kanban / Design pages (app.js BOARDS), the vault by category (work.js VAULT), a vault session's drawer
  'Whiteboard: rencana tim lengkap': 'Whiteboard: the full team plan', 'Kanban: semua task per lajur': 'Kanban: every task by lane', 'Design Board: semua kerja per alur': 'Design Board: all work by flow',
  'Kanban': 'Kanban', 'Tim sesi: {0} · diperbarui {1}': 'Team session: {0} · updated {1}', 'Papan yang sama di Kantor 3D': 'The same board in the 3D Office',
  'mulai {0}': 'started {0}', 'selesai {0} · {1}': 'done {0} · {1}', 'selesai {0}': 'done {0}', 'berjalan {0}': 'running {0}', 'Status task': 'Task status',
  '{0} langkah': '{0} steps', 'Belum ada task: ini jejak kerjanya.': 'No tasks yet: this is its work trail.', 'Jejak kerja ({0} tool)': 'Work trail ({0} tools)',
  'Semua ({0})': 'All ({0})', 'tes berjalan: {0}': 'test running: {0}', 'tes gagal: {0}': 'test failed: {0}', 'tool yang dijalankan agen ini': 'tools this agent ran',
  'file yang diubah agen ini': 'files this agent changed', 'lama dikerjakan': 'time worked', 'task agen ini yang selesai': "this agent's tasks done", 'sekarang': 'now',
  'Task selesai': 'Task done', 'Terbaru': 'Newest', 'Terlama': 'Oldest', 'Agen': 'Agent', 'Paling lama dikerjakan': 'Longest worked', 'Urutkan': 'Sort',
  '{0} — tampilkan task agen ini saja': "{0} — show this agent's tasks only", 'Tes berjalan: {0} — task yang selesai menunggu di Review': 'Test running: {0} — finished tasks wait in Review',
  'Tes terakhir gagal: {0} — task yang selesai sesudahnya menunggu di Review': 'Last test failed: {0} — tasks finished since wait in Review', 'Tes terakhir lulus: {0}': 'Last test passed: {0}',
  'Aktivitas agen': 'Agent activity', 'Lihat semua aktivitas': 'View all activity', 'Belum ada aktivitas.': 'No activity yet.', 'Board': 'Board', 'Atribusi': 'Attribution',
  'Tugas': 'Job', 'Tes lulus / gagal': 'Tests passed / failed', 'Rentang kerja': 'Work span', 'tugas sub-agen': 'sub-agent job', 'task': 'task',
  'Mendelegasikan': 'Delegating', 'Membuka web': 'Opening the web', 'Mengubah': 'Editing', 'Membaca': 'Reading', 'Menjalankan tes': 'Running tests', 'Lint': 'Lint', 'Menjalankan': 'Running',
  'Cari task…': 'Search tasks…', 'Cari task, agen…': 'Search tasks, agents…', 'Cari tool, perintah, file…': 'Search tools, commands, files…',
  'Tidak ada yang cocok dengan filter.': 'Nothing matches the filter.', 'Kosong.': 'Empty.', 'Aksi papan': 'Board actions', 'Salin papan': 'Copy board',
  'Catatan + 4 alur sebagai Markdown': 'Notes + 4 flows as Markdown', 'Lanjutkan sesi ini di terminal': 'Continue this session in the terminal', 'Papan disalin sebagai Markdown.': 'Board copied as Markdown.',
  'Didelegasikan': 'Delegated', 'Pekerjaan yang diserahkan agen utama ke sub-agen': 'Work the main agent handed to sub-agents', 'sub-agen': 'sub-agent', 'Belum ada delegasi.': 'Nothing delegated yet.',
  'Hasil sub-agen': 'Sub-agent results', 'Yang sedang dan sudah dikerjakan sub-agen': 'What the sub-agents are doing and did', 'Belum ada sub-agen.': 'No sub-agents yet.',
  'Instruksi & agen': 'Instructions & agents', 'Keputusan & fitur': 'Decisions & features', 'Pengetahuan': 'Knowledge', 'Sesi & bug': 'Sessions & bugs',
  '+{0} lagi di Obsidian': '+{0} more in Obsidian', '{0} instruksi · {1} definisi agen': '{0} instructions · {1} agent definitions', 'dibaca agen di sesi ini': 'read by agents in this session',
  'Belum ada yang dibaca agen.': 'Nothing read by agents yet.', 'Isi vault · {0} ({1} catatan)': 'Vault contents · {0} ({1} notes)', 'Ditulis & dibaca sesi ini ({0})': 'Written & read by this session ({0})',
  'Sesi ini belum menulis atau membaca catatan vault.': 'This session has not written or read vault notes yet.', 'Catatan terbaru di vault': 'Newest notes in the vault', 'ditulis': 'written',
  // left navigation (app.js): workspace card, explorer sections, footer, Agents and Logs pages
  'Workspace': 'Workspace',
  // Reports page (app.js renderHistory, server report())
  'Menyusun laporan…': 'Building the report…', 'Riwayat disimpan {0} hari (Pengaturan → Retensi).': 'History is kept for {0} days (Settings → Retention).',
  'Batang bergaris = hari di luar retensi, tidak tersimpan.': 'Striped bars = days past the retention, not kept.', '{0}: di luar retensi, tidak tersimpan': '{0}: past the retention, not kept',
  'Waktu kerja Claude': 'Claude working time', 'Dari prompt sampai Claude selesai menjawab (agen utama)': 'From the prompt until Claude finished answering (main agent)',
  'Prompt': 'Prompts', 'Tool dijalankan': 'Tool calls', 'Tool gagal': 'Failed tools', 'Izin diminta': 'Permission asks',
  '{0}: {1} prompt · {2} tool · {3} gagal · kerja {4}': '{0}: {1} prompts · {2} tools · {3} failed · working {4}', '{0} tugas': '{0} jobs',
  '{0} sub-agen lain tanpa peran yang cocok': '{0} other sub-agents with no matching role', 'Belum ada data di periode ini.': 'No data in this period yet.',
  'Hari ini': 'Today', 'Tidak bertugas sekarang.': 'Not on duty right now.', '7 hari terakhir: {0}': 'Last 7 days: {0}', '7 hari terakhir: —': 'Last 7 days: —', 'Periode laporan': 'Report period', 'Aktivitas per hari': 'Activity per day', 'Kerja per peran': 'Work per role',
  'Tool terbanyak': 'Most used tools', 'File paling sering diubah': 'Most edited files', 'Waktu kerja': 'Working time', 'Gagal': 'Failed', 'Tool': 'Tools', 'File': 'Files',
  'Belum ada sesi dengan data hook di periode ini.': 'No session with hook data in this period yet.', 'Tim sesi · otomatis': 'Team session · auto', 'Tim sesi · dipilih': 'Team session · pinned',
  'Belum ada sesi': 'No session yet', 'Semua aman': 'All clear', 'dibaca agen': 'read by agents', '{0} event': '{0} events', '{0} root': '{0} roots', 'Branch sesi tim': 'Team session branch',
  'File diubah': 'Files changed', 'Masalah — buka Logs': 'Problems — open Logs', 'Tim sesi: {0} · {1}/{2} agen online': 'Team session: {0} · {1}/{2} agents online',
  'Belum ada sub-agen untuk peran ini di sesi ini.': 'No sub-agent for this role in this session yet.', 'belum ada task': 'no tasks yet',
  '{0}% task selesai': '{0}% of tasks done', 'Lihat di 3D': 'View in 3D', '{0} masalah': '{0} problems', 'Semua sistem normal': 'All systems normal',
  'Aktif': 'Active', 'Menunggu': 'Waiting', 'Belum ada memori.': 'No memory yet.', 'Belum ada dokumen.': 'No docs yet.', 'Belum ada task.': 'No tasks yet.',
  'Belum ada event.': 'No events yet.',
  // bottom dock (app.js): agent picker, the team's orchestration status, services
  'Agen utama': 'Main agent', 'Semua agen ({0})': 'All agents ({0})', 'tidak bertugas': 'not on duty', 'Detak': 'Heartbeat', 'Task': 'Tasks', '{0} tertunda': '{0} pending',
  'Event': 'Events', 'Dokumen konteks': 'Context docs', 'File disentuh': 'Files touched', 'Agen online': 'Agents online',
  'Server dashboard': 'Dashboard server', 'Hook Claude Code': 'Claude Code hook', 'Agen yang ditampilkan': 'Agent shown',
  'Terminal baru di folder sesi tim': 'New terminal in the team session folder',
  // the furniture's jobs (boards.js): whiteboard plan, task lanes, vault cards, security gate panel
  'Belum ada rencana: agen belum membuat task atau menyentuh file.': 'No plan yet: the agents have made no tasks and touched no files.',
  'Tujuan: {0}': 'Objective: {0}', '{0}/{1} task selesai · {2} agen · {3} keputusan menunggumu': '{0}/{1} tasks done · {2} agents · {3} decisions waiting for you',
  'selesai': 'done', 'dikerjakan': 'in progress', 'ditinjau': 'in review', 'antre': 'queued', 'dibatalkan': 'cancelled',
  'Instruksi proyek': 'Project instructions', 'Definisi agen': 'Agent definitions', 'Dokumen & catatan': 'Docs & notes', 'Baru ditarik agen': 'Just pulled by agents',
  'Belum ada di brankas.': 'Nothing in the vault yet.', 'Agen: {0}': 'Agent: {0}', 'Belum ada permintaan izin': 'No permission requests yet', 'Izin': 'Permission', '{0} sesi lain menunggu izin': '{0} other sessions waiting for permission',
  '{0} ke {1}': '{0} to {1}', 'Brief tugas': 'Task brief', 'Laporan balik': 'Report back',
  'Sejak terakhir Anda lihat': 'Since you last looked', 'Sudah dibaca': 'Mark as read', '{0} turn selesai': '{0} turns finished', '{0} laporan masuk': '{0} reports in',
  '{0} mengirim {1} brief': '{0} sent {1} briefs', '{0} task selesai': '{0} tasks done', '{0} tool gagal': '{0} tools failed', '{0} sesi berakhir': '{0} sessions ended',
  'Cari di percakapan…': 'Search the conversation…', 'Cari di percakapan': 'Search the conversation', '{0} pesan': '{0} messages', '{0} dari {1} pesan': '{0} of {1} messages',
  // token use
  'input {0} · output {1} · tulis cache {2} · baca cache {3}': 'input {0} · output {1} · cache write {2} · cache read {3}',
  '* sebagian pesan dari model tanpa harga': '* some messages are from a model without a price', '{0} token': '{0} tokens', 'Pemakaian token': 'Token use',
  'Mati. Aktifkan "Baca angka pemakaian" di Pengaturan: dashboard membaca angka token dari transkrip saja, tanpa isinya.': 'Off. Turn on "Read usage numbers" in Settings: the dashboard reads only the token numbers from the transcripts, never their text.',
  'Belum ada angka pemakaian untuk sesi ini.': 'No usage numbers for this session yet.', 'Perkiraan menurut harga API Anthropic, bukan tagihan langganan.': 'Estimated at Anthropic API prices, not a subscription bill.',
  'Biaya': 'Cost', 'Sesi aktif: {0} (perkiraan harga API)': 'Active sessions: {0} (API price estimate)', 'Token': 'Tokens', 'Perkiraan biaya': 'Estimated cost',
  ' Baca angka pemakaian (token & perkiraan biaya) dari transkrip: hanya angkanya, tanpa isi percakapan': ' Read usage numbers (tokens & estimated cost) from the transcripts: the numbers only, never the conversation',
  // problem patterns
  'Tes gagal {0}× berturut-turut: {1}': 'Test failed {0}× in a row: {1}', 'File {0} diubah {1}× dalam turn ini': '{0} edited {1}× this turn',
  'Izin menunggu lebih dari {0} mnt': 'Permission waiting over {0} min', 'Tes gagal {0}×': 'Test failed {0}×', 'File diubah {0}×': 'File edited {0}×',
  'Izin menunggu lama': 'Permission waiting long', 'Pola yang perlu dicek': 'Patterns to check', 'POLA': 'PATTERN',
  'agen mungkin berputar di perbaikan yang sama': 'the agent may be looping on the same fix', 'mungkin bolak-balik tanpa kemajuan': 'may be going back and forth without progress',
  'jawab di terminal Claude Code': 'answer in the Claude Code terminal', 'Ambang pola masalah': 'Problem pattern thresholds',
  'Tes yang sama gagal berturut-turut (kali)': 'Same test failing in a row (times)', 'File yang sama diubah satu agen dalam satu turn (kali)': 'Same file edited by one agent in one turn (times)',
  'Izin dianggap menunggu lama setelah (menit)': 'Permission counts as waiting long after (minutes)',
  'Sesi dengan pola ini masuk "perlu dicek" dan tab Masalah di Log, walau statusnya terlihat normal.': 'Sessions with these patterns go to "to check" and the Log\'s Problems tab, even when their status looks normal.',
  'Belum ada brief atau laporan di sesi ini.': 'No briefs or reports in this session yet.',
  'Teks percakapan tidak disimpan. Aktifkan "Simpan teks" di Pengaturan untuk merekam brief dan laporan agen.': 'Conversation text is not kept. Turn on "Store text" in Settings to record the agents\' briefs and reports.',
  'Menunggu persetujuanmu di terminal': 'Waiting for your approval in the terminal', 'Semua aksi tercatat': 'Every action is logged',
  'Mode izin: {0} · {1} aksi tercatat': 'Permission mode: {0} · {1} actions logged',
  // hologram boards: Design Board (middle) and Kanban & flow (right), boards.js
  'Catatan agen': 'Agent note', 'Titik keputusan': 'Decision point', 'Aksi berikutnya': 'Next action', 'Rencana': 'Plan',
  'Implementasi': 'Build', 'Verifikasi': 'Verify', 'Rilis & pantau': 'Ship & monitor', 'Delegasi: {0}': 'Delegate: {0}',
  '{0} kartu · {1} alur · diperbarui {2}': '{0} cards · {1} flows · updated {2}', 'Izin untuk {0}': 'Permission for {0}',
  'Tidak ada keputusan tertunda': 'No decision pending', 'Belum ada aksi berikutnya': 'No next action yet', 'bekerja': 'working',
  'Dari sub-agen': 'From a sub-agent', '{0} selesai': '{0} done', 'Belum ada sub-agen yang selesai': 'No sub-agent finished yet',
  'Perubahan': 'Changes', '{0} file berubah · +{1} −{2}': '{0} files changed · +{1} −{2}', '{0} file disentuh agen': '{0} files touched by agents',
  'Diserahkan ke': 'Handed to', '{0} sub-agen bekerja: {1}': '{0} sub-agents working: {1}', 'Belum ada sub-agen yang bekerja': 'No sub-agent working',
  'sedang berjalan': 'running', 'Belum ada sesi tim.': 'No team session yet.', 'Kanban & Alur': 'Kanban & Flow',
  '{0} sesi · alur tim: {1}': '{0} sessions · team flow: {1}', 'Alur tim': 'Team flow', 'Selesai & idle': 'Done & idle',
  // shell, rail, top bar
  'Lewati ke konten': 'Skip to content', 'Navigasi utama': 'Main navigation', 'Penjelajah sesi': 'Session explorer',
  'Cari sesi, branch, worktree, area…': 'Search sessions, branch, worktree, area…', 'Cari sesi': 'Search sessions',
  'Tampilan': 'View', 'Kantor 3D': '3D Office', 'Daftar 2D': '2D List', 'Bantuan': 'Help',
  'Bantuan, legenda status & shortcut (?)': 'Help, status legend & shortcuts (?)',
  'Kantor 3D: tiap workstation adalah satu sesi. Klik robot atau layarnya untuk membuka detail; daftar lengkap ada di Alur kerja.': '3D office: each workstation is one session. Click a robot or its screen to open details; the full list is in Workflows.',
  'Kantor 3D belum dimuat.': 'The 3D office is not loaded.', 'Muat Kantor 3D': 'Load the 3D office', 'Lihat semua sesi di Alur kerja': 'See every session in Workflows', 'Buka Pengaturan': 'Open Settings',
  '3D tidak tersedia ({0}).': '3D not available ({0}).', '3D gagal dimuat ({0}).': '3D failed to load ({0}).',
  'Semua sesi ({0})': 'All sessions ({0})', 'Cari di log…': 'Search the logs…', 'Cari di log': 'Search the logs', 'Tidak ada yang cocok dengan pencarian.': 'Nothing matches the search.',
  'Fokus ke sesi terpilih': 'Focus on selected session', 'Kumpulkan tim': 'Gather team',
  'Kumpulkan tim (robot berjalan ke depan dan menyapa)': 'Gather team (robots walk to the front and wave)',
  'Animasi': 'Animation', 'Kualitas': 'Quality', 'Tinggi': 'High', 'Rendah': 'Low', 'Lantai': 'Floor', 'Metalik': 'Metallic',
  'Sembunyikan toolbar': 'Hide toolbar', 'Tampilkan toolbar': 'Show toolbar', 'Sembunyikan panel': 'Hide panel',
  'Tampilkan panel Butuh tindakan': 'Show the Needs action panel', 'Butuh tindakan': 'Needs action', 'Model Aktif': 'Active Models',
  'Panel bawah': 'Bottom panel', 'Sesi yang ditampilkan': 'Session shown', 'Semua sesi aktif': 'All live sessions', 'Isi panel bawah': 'Bottom panel content',
  'Terminal baru di folder sesi terpilih': 'New terminal in the selected session folder', 'Perbesar panel': 'Expand panel',
  'Bersihkan tampilan (data tidak dihapus)': 'Clear view (data is not deleted)', 'Bersihkan tampilan': 'Clear view',
  'Status Orkestrasi': 'Orchestration Status', 'Sumber Data': 'Data Sources', 'Izinkan notifikasi browser': 'Allow browser notifications',
  'Event mentah (data asli)': 'Raw event (unprocessed data)', 'Tutup detail': 'Close details', 'Tutup (Esc)': 'Close (Esc)', 'Tutup': 'Close',
  'Salin perintah untuk melanjutkan sesi ini di terminal': 'Copy the command to resume this session in a terminal',
  'Salin claude --resume': 'Copy claude --resume', 'Terminal di folder': 'Terminal in folder', 'Buka Folder': 'Open Folder',
  'Membuka terminal BARU di folder sesi — bukan terminal sesi yang sedang berjalan': "Opens a NEW terminal in the session folder — not the running session's terminal",
  'Detail sesi': 'Session details', 'Kesehatan sumber data': 'Data source health',
  'Data mentah mungkin sensitif. Secret sudah disamarkan, tapi path dan nama tool tetap terlihat.': 'Raw data may be sensitive. Secrets are masked, but paths and tool names stay visible.',

  // status ids (status.js), modes, end reasons
  'Menunggu izin': 'Waiting for permission', 'Menunggu jawaban': 'Waiting for answer', 'Diduga macet': 'Possibly stalled',
  'Tidak ada sinyal': 'No signal', 'Sumber data terputus': 'Data source disconnected', 'Terdeteksi, tanpa hook': 'Detected, no hook',
  'Berjalan': 'Running', 'Memulai': 'Starting', 'Tugas latar berjalan': 'Background task running', 'Turn selesai': 'Turn complete',
  'Sesi berakhir': 'Ended sessions', '(perkiraan)': '(estimated)', '⚠ bypass izin': '⚠ bypass permissions', 'tanpa tanya': "don't ask",
  'Keluar dari prompt': 'Exited from prompt', 'Dibersihkan (/clear)': 'Cleared (/clear)', 'Dilanjutkan di sesi lain': 'Resumed in another session',
  'Lainnya': 'Other', 'Mode bypass dimatikan': 'Bypass mode turned off', 'Tidak tersedia': 'Not available', 'tidak tersedia': 'not available',
  'tanpa detail': 'no details', 'tanpa tipe': 'no type',

  // filters, empty states, tree
  'Perlu dicek': 'To check', 'Semua area': 'All areas', 'Semua status': 'All statuses', 'Perlu perhatian': 'Needs attention',
  'Tidak ada sesi yang cocok dengan filter aktif.': 'No sessions match the active filters.',
  'Riwayat berisi sesi yang sudah berakhir atau turn-nya selesai/idle. Belum ada.': 'History holds sessions that ended or whose turn completed or went idle. None yet.',
  'Menunggu sesi Claude Code Bengkelin.': 'Waiting for Bengkelin Claude Code sessions.',
  'Belum ada root Bengkelin — atur di Pengaturan atau jalankan `node setup.mjs <root>`.': 'No Bengkelin root yet — set one in Settings or run `node setup.mjs <root>`.',
  'Hook belum terpasang — jalankan `node setup.mjs <root>`.': 'Hooks not installed — run `node setup.mjs <root>`.',
  'Belum ada sesi aktif.': 'No live sessions yet.', '+{0} lainnya di History': '+{0} more in History',
  'Menghubungkan ke server…': 'Connecting to server…', 'Memuat sesi…': 'Loading sessions…', 'Menghubungkan…': 'Connecting…',
  'Koneksi ke server dashboard terputus — data di layar mungkin usang. Menyambung ulang…': 'Lost connection to the dashboard server — on-screen data may be stale. Reconnecting…',
  'Tidak bisa terhubung ke server dashboard (npm start di folder dashboard). Mencoba lagi…': 'Cannot reach the dashboard server (run npm start in the dashboard folder). Retrying…',
  'Bengkelin: Terputus': 'Bengkelin: Disconnected',

  // queue, cards, dock
  '{0} butuh tindakan · {1} perlu dicek': '{0} need action · {1} to check', 'Minta izin:': 'Asks permission:',
  'Claude menunggu jawaban Anda': 'Claude is waiting for your answer',
  'Tidak ada aktivitas sejak {0} (perkiraan)': 'No activity since {0} (estimated)',
  'Terdeteksi dari transcript, belum ada event hook (status tidak diketahui)': 'Detected from a transcript, no hook events yet (status unknown)',
  'Sinyal terakhir {0} (perkiraan)': 'Last signal {0} (estimated)', '{0} sejak {1}': '{0} since {1}', 'menunggu {0}': 'waiting {0}',
  'Salin resume': 'Copy resume', 'Lihat detail': 'View details', '{0} — lihat detail': '{0} — view details',
  'Terminal baru di folder sesi': 'New terminal in the session folder', 'Terminal baru di folder {0}': 'New terminal in the folder of {0}',
  'Terminal di folder — membuka terminal BARU di folder sesi, bukan terminal sesi itu': "Terminal in folder — opens a NEW terminal in the session folder, not that session's terminal",
  'Tandai dilihat — disembunyikan sampai statusnya berubah': 'Mark as seen — hidden until its status changes',
  'Tandai {0} sudah dilihat': 'Mark {0} as seen', 'Tidak ada sesi yang menunggu Anda.': 'No sessions are waiting for you.',
  '{0} perlu dicek': '{0} to check', 'Tampilkan {0} yang dilihat': 'Show {0} seen',
  '{0} sesi': '{0} sessions', 'Model belum dilaporkan ({0} sesi).': 'Model not reported yet ({0} sessions).',
  '{0} sesi tanpa info model.': '{0} sessions without model info.', 'Total model': 'Total models',
  'Event SessionStart tidak membawa nama model; token & biaya tidak dilaporkan hook.': 'The SessionStart event carries no model name; hooks do not report tokens or cost.',
  'Token & biaya tidak dilaporkan oleh hook Claude Code.': 'Tokens & cost are not reported by Claude Code hooks.',
  'Sesi aktif': 'Active sessions', 'Sedang berjalan': 'Running now', 'Subagent berjalan': 'Subagents running',
  'Turn selesai hari ini': 'Turns completed today', 'Sesi berakhir hari ini': 'Sessions ended today', 'Sinkron terakhir': 'Last sync',
  'Berjalan {0} / {1} sesi aktif': 'Running {0} / {1} live sessions', 'Berjalan {0} dari {1} sesi aktif': 'Running {0} of {1} live sessions',
  'Belum ada perintah shell tercatat.': 'No shell commands recorded yet.',
  'Belum ada keluaran test/build, error, atau respons. Respons terakhir hanya tersimpan bila "Simpan prompt & respons" aktif di Pengaturan.': 'No test/build output, errors or responses yet. The last response is only stored when "Store prompt & response" is on in Settings.',
  'Belum ada event.': 'No events yet.', 'Tidak ada masalah.': 'No problems.', 'Tampilan dibersihkan — menunggu entri baru.': 'View cleared — waiting for new entries.',
  'Salin claude --resume untuk sesi ini': 'Copy claude --resume for this session', 'Salin claude --resume {0}': 'Copy claude --resume {0}',
  'Tampilkan lagi di antrean': 'Show in the queue again', 'Sembunyikan sampai statusnya berubah': 'Hide until its status changes',
  'Dilihat': 'Seen', 'Batal': 'Undo', '(dilihat)': '(seen)', 'Turn berjalan': 'Turn running', 'Durasi sesi': 'Session duration',
  'Tool terakhir ({0})': 'Last tool ({0})', 'File diubah Claude · baris di git': 'Files changed by Claude · lines in git',
  'Subagent jalan / total': 'Subagents running / total', '{0} file': '{0} files',

  // tables
  'Sesi': 'Session', 'Aktivitas': 'Activity', 'Tool terakhir': 'Last tool', 'Durasi': 'Duration', 'Terakhir': 'Last seen',
  'Alasan akhir': 'End reason', 'Mulai': 'Started', 'Jenis': 'Type', 'Waktu': 'Time', 'ya': 'yes', 'tidak terbukti': 'not proven',

  // detail drawer
  'Server dashboard tidak bisa dihubungi — detail tidak diperbarui.': 'Dashboard server unreachable — details not refreshed.',
  'Sesi tidak ditemukan (mungkin terhapus oleh retensi).': 'Session not found (it may have been removed by retention).',
  'Batal dilihat': 'Unmark seen', 'Tandai dilihat': 'Mark as seen', 'Aktivitas terakhir': 'Last activity', 'Sumber status': 'Status source',
  'event Claude Code': 'Claude Code event', 'diturunkan dari waktu (perkiraan)': 'derived from time (estimated)',
  ' sejak {0} ({1})': ' since {0} ({1})', 'Jawab di terminal Claude Code — dashboard tidak mengirim input.': 'Answer in the Claude Code terminal — the dashboard does not send input.',
  'Perintah disalin.': 'Command copied.', 'Salin perintah yang diminta': 'Copy the requested command', 'Tujuan / prompt awal': 'Goal / initial prompt',
  'Disembunyikan (privacy mode metadata-only). Aktifkan "Simpan teks" di Pengaturan untuk menampilkannya.': 'Hidden (metadata-only privacy mode). Turn on "Store text" in Settings to show it.',
  'Pekerjaan saat ini': 'Current work', 'Sesi berakhir {0} — alasan: {1}': 'Session ended {0} — reason: {1}',
  'Respons terakhir': 'Last response', 'Disembunyikan / tidak tersedia.': 'Hidden / not available.', 'Aktivitas terbaru': 'Recent activity',
  'Perubahan file': 'File changes', '{0} file diubah oleh tool Claude; {1}.': '{0} files changed by Claude tools; {1}.',
  '{0} file berubah di working tree (git, +{1} −{2})': '{0} files changed in the working tree (git, +{1} −{2})', 'status git {0}': 'git status {0}',
  'Perintah & test terakhir': 'Last commands & tests', 'Belum ada test/build terdeteksi.': 'No test/build detected yet.',
  'Tasks ({0}/{1} selesai)': 'Tasks ({0}/{1} done)', 'ringkas': 'less', 'selengkapnya': 'more', 'Saring jenis event': 'Filter event types',
  'Semua': 'All', 'Kosongkan': 'None', 'Tampilkan semua ({0})': 'Show all ({0})',
  'tidak tersedia (folder sudah tidak ada)': 'not available (folder no longer exists)', 'tidak tersedia (bukan repo git)': 'not available (not a git repo)',
  'Diubah oleh tool Claude (Edit/Write)': 'Changed by Claude tools (Edit/Write)', 'Belum ada.': 'None yet.',
  'Status git menunjukkan semua perubahan saat diamati — tidak semuanya dibuat Claude. Kolom "Claude?" hanya "ya" bila ada event Edit/Write untuk file itu.': 'Git status shows every change at the time it was observed — not all of them were made by Claude. "Claude?" is only "yes" when there is an Edit/Write event for that file.',
  'Status git {0}.': 'Git status {0}.', 'Working tree bersih.': 'Working tree clean.', 'Belum ada perintah.': 'No commands yet.',
  'Exit code numerik tidak dilaporkan Claude Code; status gagal berasal dari event PostToolUseFailure.': 'Claude Code does not report numeric exit codes; failed status comes from the PostToolUseFailure event.',

  // actions, health, notifications
  'Tidak bisa menyalin otomatis — salin manual: {0}': 'Could not copy automatically — copy it manually: {0}',
  'Disalin: claude --resume {0}… — jalankan di folder sesi (tombol "Terminal di folder").': 'Copied: claude --resume {0}… — run it in the session folder ("Terminal in folder" button).',
  'Server dashboard tidak bisa dihubungi.': 'Dashboard server unreachable.', 'Gagal membuka: {0}': 'Could not open: {0}',
  'Folder sesi dibuka.': 'Session folder opened.', 'Terminal baru dibuka di folder sesi.': 'New terminal opened in the session folder.',
  'Dashboard terputus': 'Dashboard disconnected', 'Hook belum terpasang': 'Hooks not installed', 'Menunggu event': 'Waiting for events',
  'Terhubung': 'Connected', 'Terputus': 'Disconnected', 'belum ada': 'none yet', '{0} event · {1} error parsing': '{0} events · {1} parse errors',
  'Koneksi': 'Connection', 'Sehat': 'Healthy', 'Menunggu': 'Waiting', 'Terpasang': 'Installed', 'Belum terpasang': 'Not installed',
  'Belum dicek': 'Not checked', 'Bersih': 'Clean', 'Detail kesehatan…': 'Health details…', 'Koneksi dashboard': 'Dashboard connection',
  'terhubung (SSE)': 'connected (SSE)', 'terputus — mencoba ulang': 'disconnected — retrying', 'Event terakhir': 'Last event',
  'Dibaca terakhir': 'Last read', 'Event dibaca': 'Events read', 'Byte tertunda': 'Pending bytes', 'Error parsing': 'Parse errors',
  '{0} (terakhir {1})': '{0} (last {1})', 'belum dicek': 'not checked', 'Root Bengkelin': 'Bengkelin root', ' + verifikasi worktree': ' + worktree check',
  'belum diatur': 'not set', 'Izin notifikasi: {0}': 'Notification permission: {0}', 'diizinkan': 'granted', 'ditolak': 'denied', 'belum dipilih': 'not chosen',

  // settings
  'Bahasa': 'Language', 'Bahasa tampilan': 'Display language', 'Disimpan di browser ini; halaman dimuat ulang saat diganti.': 'Saved in this browser; the page reloads when you change it.',
  'Root & worktree Bengkelin': 'Bengkelin roots & worktrees', 'Satu baris per root, format:': 'One line per root, format:',
  '(kolom ketiga opsional, untuk verifikasi worktree di luar root). Contoh:': '(third column optional, to verify worktrees outside the root). Example:',
  '. Hanya sesi di dalam root ini yang dipantau.': '. Only sessions inside these roots are monitored.', 'Daftar root': 'Root list',
  'Ambang status (menit)': 'Status thresholds (minutes)', 'Idle setelah': 'Idle after', 'Diduga macet setelah': 'Possibly stalled after',
  'Tidak ada sinyal (stale) setelah': 'No signal (stale) after', 'Privasi & retensi': 'Privacy & retention', 'Mode privasi': 'Privacy mode',
  'Metadata saja (bawaan)': 'Metadata only (default)', 'Perintah lengkap (disamarkan)': 'Full commands (masked)',
  'Simpan prompt & respons terakhir (disamarkan) — berlaku untuk event baru': 'Store prompt & last response (masked) — applies to new events',
  'Simpan ringkasan hasil tool untuk kaca holo (web, MCP, perintah, sub-agen; disamarkan, tanpa isi file)': 'Store tool result summaries for the holo glass (web, MCP, commands, sub-agents; masked, never file contents)',
  'Tampilkan path lengkap': 'Show full paths', 'Retensi riwayat': 'History retention', 'Hanya sesi aktif': 'Active sessions only',
  '1 hari': '1 day', '7 hari': '7 days', '30 hari': '30 days', 'Pola file/path yang disembunyikan (satu per baris):': 'Hidden file/path patterns (one per line):',
  'Pola tersembunyi': 'Hidden patterns', 'Hapus riwayat (hanya data dashboard)': 'Clear History (dashboard data only)', 'Notifikasi lokal': 'Local notifications',
  'Area yang dibisukan (satu per baris, sesuai nama area):': 'Muted areas (one per line, by area name):', 'Area dibisukan': 'Muted areas',
  'Tampilan 3D (bawaan saat dashboard dibuka)': '3D view (default when the dashboard opens)', 'Aktifkan kantor 3D': 'Enable 3D office',
  'Robot (aksen warna)': 'Robot (accent color)', 'Glossy (bawaan)': 'Glossy (default)', 'Simpan': 'Save',
  'Ada perubahan yang belum disimpan.': 'There are unsaved changes.', 'Gagal menyimpan: server tidak bisa dihubungi.': 'Could not save: server unreachable.',
  'Gagal menyimpan ({0}).': 'Could not save ({0}).', 'Tersimpan — sebagian root diabaikan karena folder tidak ditemukan.': 'Saved — some roots were ignored because their folders were not found.',
  'Tersimpan.': 'Saved.', 'Hapus riwayat milik dashboard? File Claude Code dan Bengkelin tidak disentuh.': "Delete the dashboard's history? Claude Code and Bengkelin files are not touched.",
  'Riwayat dashboard dihapus.': 'Dashboard history deleted.', 'Raw event mungkin berisi data sensitif. Tampilkan?': 'The raw event may contain sensitive data. Show it?',

  // help
  '— butuh tindakan': '— needs action', '— perlu dicek': '— to check',
  '= Claude menunggu Anda (izin, jawaban) atau turn gagal.': '= Claude is waiting for you (permission, answer) or a turn failed.',
  '= tidak ada sinyal / terdeteksi tanpa hook / diduga macet — bisa jadi baik-baik saja.': '= no signal / detected without hooks / possibly stalled — may well be fine.',
  '= status diturunkan dari waktu sejak aktivitas terakhir, bukan dari event Claude Code.': '= status derived from the time since the last activity, not from a Claude Code event.',
  'Dashboard ini hanya membaca. "Salin resume" menyalin': 'This dashboard is read-only. "Copy resume" copies',
  '; "Terminal di folder" membuka terminal baru di folder sesi (bukan terminal sesi yang sedang berjalan). "✓ Dilihat" menyembunyikan peringatan sampai statusnya berubah.': '; "Terminal in folder" opens a new terminal in the session folder (not the running session\'s terminal). "✓ Seen" hides an alert until its status changes.',
  'Shortcut keyboard': 'Keyboard shortcuts', 'Ctrl K atau /': 'Ctrl K or /', 'Sesi berikutnya / sebelumnya (buka detail)': 'Next / previous session (opens details)',
  'Sesi pertama yang butuh tindakan': 'First session that needs action', 'Salin claude --resume sesi terpilih': 'Copy claude --resume of the selected session',
  'Bantuan ini': 'This help', 'Tutup detail / dialog': 'Close details / dialog', 'Pindah tab di grup tab': 'Move between tabs in a tab group',

  // 3D switch messages, keyboard
  '3D dinonaktifkan di Pengaturan.': '3D is turned off in Settings.', '3D tidak tersedia ({0}) — beralih ke tampilan 2D.': '3D not available ({0}) — switching to the 2D view.',
  '+{0} sesi tanpa robot': '+{0} sessions without a robot',
  'Sesi terbaru': 'Latest session', 'Sesi terbaru: {0}': 'Latest session: {0}', 'Sub-agen': 'Sub-agent', 'sub-agen {0}': 'sub-agent {0}', 'sub-sesi {0}': 'sub-session {0}', 'agen utama': 'main agent',
  'Kantor 3D menampilkan tim satu sesi: agen utama = CEO, sub-agen = robot sesuai role. Sesi lain: {0}': 'The 3D office shows one session\'s team: main agent = CEO, sub-agents = robots by role. Other sessions: {0}',
  'Tim': 'Team', 'Sesi yang ditampilkan di kantor 3D': 'Session shown in the 3D office', 'Maks. 8 robot. Tidak tampil: {0} — klik untuk Daftar 2D': 'Max. 8 robots. Not shown: {0} — click for the 2D List',
  '3D gagal dimuat ({0}) — beralih ke 2D.': '3D failed to load ({0}) — switching to 2D.', 'Tidak ada sesi yang butuh tindakan.': 'No sessions need action.',

  // 3D: hologram boards (boards.js)
  'Butuh kamu': 'Needs you', 'Bermasalah': 'Has problems', '{0} sesi aktif · status dari hook Claude Code': '{0} live sessions · status from Claude Code hooks',
  '+{0} lagi': '+{0} more', 'Rencana Kerja Tim': 'Team Work Plan', 'Fokus: {0} sesi butuh tindakanmu': 'Focus: {0} sessions need your action',
  'Fokus: semua agen jalan tanpa hambatan': 'Focus: every agent is running smoothly', '{0} sesi aktif · {1} area': '{0} active sessions · {1} areas',
  '{0}/{1} task selesai': '{0}/{1} tasks done', 'belum ada task tercatat': 'no tasks recorded yet', 'Alur Aktivitas': 'Activity Flow',
  '{0} agen · terbaru {1} · urut dari yang terakhir bergerak': '{0} agents · latest {1} · most recently active first', 'Belum ada agen yang aktif.': 'No active agents yet.',
  // 3D: monitor cards (cluster.js)
  'gagal': 'failed', 'selesai': 'done', 'Belum ada tool yang dijalankan di turn ini.': 'No tools run in this turn yet.',
  '+{0} −{1} di {2} file': '+{0} −{1} in {2} files', 'Jawab pertanyaan agen': "Answer the agent's question", 'Izinkan {0}': 'Allow {0}',
  'Belum ada perubahan UI': 'No UI changes yet', 'Belum ada test dijalankan': 'No tests run yet',
  'Belum ada rencana (todo)': 'No plan (todos) yet', 'Belum ada build / lint UI': 'No UI build / lint yet',
  'Belum ada cek keamanan (RLS / IDOR / audit)': 'No security checks (RLS / IDOR / audit) yet', 'Belum ada perubahan versi / CI': 'No version / CI changes yet',
  'Belum ada perintah database / sync': 'No database / sync commands yet', 'Belum ada uji pembayaran / langganan': 'No payment / subscription checks yet',
  'Belum ada perubahan listing / metrik': 'No listing / metrics changes yet', 'Belum ada perubahan notifikasi': 'No notification changes yet',
  // role pages on the 3D glass (cluster.js ROLE_PAGES)
  'baru': 'new', 'diubah': 'changed', 'Ringkasan': 'Summary', 'Lulus': 'Passed', 'Lulus · {0}': 'Passed · {0}', 'Berjalan…': 'Running…', 'Status': 'Status',
  'Ringkasan tim': 'Team summary', 'Belum ada sub-agen di sesi ini': 'No sub-agents in this session yet', '{0} dari {1} selesai': '{0} of {1} done',
  'Bekerja': 'Working', 'Tinjau {0} persetujuan': 'Review {0} approvals', 'Tim berjalan': 'Team running', 'Tim siaga': 'Team on standby',
  'Perubahan layar': 'Screen changes', 'Build terakhir': 'Last build', 'Perubahan git': 'Git changes', 'Ringkasan UI': 'UI summary', 'File UI': 'UI files',
  'Build / lint': 'Build / lint', 'Belum dibuild': 'Not built yet', 'Laporan test': 'Test report', '{0} cek': '{0} checks', 'Gagal terakhir': 'Last failure',
  'Hasil': 'Results', 'Total test': 'Total tests', 'Siap rilis': 'Ready to release', 'Rilis Bengkelin': 'Bengkelin release', 'Belum ada tahap rilis': 'No release steps yet',
  'Build · Test · Lint · Paket · Rilis': 'Build · Test · Lint · Package · Release', 'Tahap berikutnya': 'Next step', 'Tahap': 'Steps', 'Berikutnya: {0}': 'Next: {0}',
  'Perintah DB terakhir': 'Last DB command', 'Skema': 'Schema', 'File data': 'Data files', 'Migrasi': 'Migrations', 'Perintah DB': 'DB commands', 'Berubah': 'Changed',
  'Skema berubah': 'Schema changed', 'Belum ada perubahan': 'No changes yet', 'Langganan & pembayaran': 'Subscriptions & payments', 'Ringkasan billing': 'Billing summary',
  'File billing': 'Billing files', 'Siap ditinjau': 'Ready for review', 'Riset pasar & ASO': 'Market research & ASO', 'Listing / metrik': 'Listing / metrics', 'Riset': 'Research',
  'Dibaca': 'Read', 'File listing': 'Listing files', 'Temuan': 'Findings', '{0} sumber': '{0} sources', '{0} sumber dibaca': '{0} sources read', 'Belum ada riset': 'No research yet',
  'Bantuan pelanggan': 'Customer help', 'Pesan': 'Messages', 'Dukungan': 'Support', 'Dokumen': 'Documents', 'Pertanyaan': 'Questions', 'Terbuka': 'Open',
  'Jawab {0} pertanyaan': 'Answer {0} questions', 'Semua terjawab': 'All answered', 'Selesai': 'Done', 'Build': 'Build', 'Cek keamanan': 'Security checks',
  'Alur rilis': 'Release pipeline', '{0} dari {1}': '{0} of {1}', '{0} gagal': '{0} failed', 'Data & migrasi': 'Data & migrations', 'Uji pembayaran': 'Payment checks', 'Sumber': 'Sources',
  // context pages (cluster.js ROLE_CONTEXT): the page for what the agent is doing now
  '{0} lalu': '{0} ago', 'Rencana CEO': 'CEO plan', 'Belum': 'To do', 'Berikutnya': 'Next', 'Total': 'Total', 'Semua selesai': 'All done', 'Belum ada rencana': 'No plan yet',
  'Build aplikasi': 'App build', 'Perubahan UI': 'UI changes', 'Build & lint': 'Build & lint', 'Audit keamanan': 'Security audit', 'diperiksa': 'checked', 'Cakupan': 'Scope',
  'Keamanan': 'Security', 'Cek': 'Checks', 'Temuan / gagal': 'Findings / failed', 'Ada temuan': 'Findings', 'Aman sejauh ini': 'Safe so far', 'Lanjut audit': 'Keep auditing',
  'Versi & CI': 'Version & CI', 'Konfigurasi rilis': 'Release config', 'File CI / versi': 'CI / version files', 'Perlu build ulang': 'Needs a rebuild',
  'Database & sinkron': 'Database & sync', 'Database': 'Database', 'Perintah': 'Commands', 'Dokumentasi pembayaran': 'Payment docs', 'Integrasi': 'Integration',
  'Halaman dibaca': 'Pages read', 'Penyedia': 'Providers', 'Menyusun integrasi': 'Building the integration', 'Listing Play Store': 'Play Store listing', 'Dibuka': 'Opened',
  '{0} kali': '{0} times', 'ASO': 'ASO', 'Halaman toko': 'Store pages', 'Listing diperbarui': 'Listing updated', 'Membaca listing': 'Reading the listing',
  'Ulasan Google Play': 'Google Play reviews', 'Balasan / FAQ': 'Replies / FAQ', 'Keluhan': 'Complaints', 'Pertanyaan ke kamu': 'Questions for you', 'FAQ diubah': 'FAQ changed',
  'Membaca ulasan…': 'Reading reviews…', 'Ulasan sudah dibaca': 'Reviews read', 'Isi ulasan belum tersedia': 'No review text yet',
  'Belum ada perintah di turn ini': 'No commands in this turn yet', 'Terminal': 'Terminal', 'Ulasan terbaca': 'Reviews read', 'Ulasan bintang 1–2': '1–2 star reviews', 'Balas {0} keluhan': 'Answer {0} complaints',
  '+{0} agen lagi': '+{0} more agents',
  'Buka di Obsidian: {0}': 'Open in Obsidian: {0}',
  // a robot off duty (app.js openRobot)
  'Tidak bertugas': 'Off duty', 'Tim sesi: {0}': 'Team session: {0}', 'Riwayat peran': 'Role history',
  'Gold mulai bekerja saat ada sesi Claude Code di Bengkelin.': 'Gold starts working when a Claude Code session runs in Bengkelin.',
  'Robot ini mulai bekerja saat agen utama memberi sub-agen dengan peran {0}.': 'This robot starts working when the main agent hands a sub-agent the {0} role.',
  // page as a web page (cluster.js paintPage, SITE): menus, review cards, rating
  'Statistik': 'Statistics', 'Ulasan': 'Reviews', 'Balas': 'Reply', 'Layar': 'Screen', 'Ikon': 'Icons', 'Regresi': 'Regression', 'Rilis': 'Release', 'Versi': 'Version',
  'Kontrak': 'Contract', 'Tagihan': 'Bills', 'Kata kunci': 'Keywords', 'Analitik': 'Analytics', 'Panduan': 'Guides', 'Aplikasi': 'Apps', 'Dokumentasi': 'Docs', 'Data': 'Data',
  'Test': 'Test', 'Audit': 'Audit', 'Signing': 'Signing', 'Listing': 'Listing', 'Roadmap': 'Roadmap', 'API': 'API', 'Pengguna Google Play': 'Google Play user',
  'Bintang 1–2': '1–2 stars', 'Bintang 3–5': '3–5 stars', 'Rating': 'Rating', '{0} ulasan': '{0} reviews',
  // topic pages per robot (cluster.js TOPICS): Bengkelin's parts of each role's job
  'dibaca': 'read', 'Dikerjakan': 'In progress', 'Sedang diubah': 'Being changed', 'Sedang dibaca': 'Being read', 'File': 'Files', 'Terakhir': 'Last',
  'Roadmap & PRD': 'Roadmap & PRD', 'Navigasi': 'Navigation', 'Pengaturan': 'Settings', 'Ikon & launcher': 'Icons & launcher', 'Onboarding': 'Onboarding',
  'Uji regresi': 'Regression tests', 'Signing & keystore': 'Signing & keystore', 'Backup': 'Backup', 'Knowledge graph': 'Knowledge graph', 'Sinkronisasi': 'Sync',
  'Work order': 'Work order', 'Kontrak lintas modul': 'Cross-module contract', 'Keuangan & shift': 'Finance & shifts', 'Kasir': 'Cashier', 'Langganan': 'Subscriptions',
  'Tagihan & invoice': 'Bills & invoices', 'Play Billing': 'Play Billing', 'Kata kunci ASO': 'ASO keywords', 'Rating & ulasan': 'Ratings & reviews',
  'Analitik & metrik': 'Analytics & metrics', 'Notifikasi': 'Notifications', 'Laporan bug': 'Bug reports', 'Panduan pengguna': 'User guides', 'Penghambat rilis · {0} gagal': 'Release blocker · {0} failed',
  '{0} lulus': '{0} passed', 'Menunggu test': 'Waiting for tests', '{0} build · {1} gagal': '{0} builds · {1} failed',
  'Belum ada perubahan data/': 'No data/ changes yet', '{0} file data · {1} migrasi': '{0} data files · {1} migrations',
  'Belum ada perubahan billing/': 'No billing/ changes yet', 'Ambil alih · buka detail': 'Take control · open details', '{0} file billing': '{0} billing files',
  'Belum ada riset Play Store / web': 'No Play Store / web research yet', 'Belum ada keluhan / FAQ diproses': 'No complaints / FAQ handled yet',
  '{0} pesan · {1} pertanyaan': '{0} messages · {1} questions', '{0} butuh keputusanmu': '{0} need your decision', 'Semua agen jalan': 'All agents running',
  // 3D: loading & fallback (office3d.js)
  'Memuat kantor 3D…': 'Loading the 3D office…', 'Memuat kantor 3D… {0}%': 'Loading the 3D office… {0}%',
  'office.glb tidak bisa dimuat: {0}': 'office.glb could not be loaded: {0}', 'office.glb lama: belum ada pulau dari Blender (ISL_Slab) — export ulang dari Blender.': 'Old office.glb: no island from Blender yet (ISL_Slab) — export it again from Blender.',
  'FPS {0} — beralih ke kualitas rendah (tanpa bayangan).': 'FPS {0} — switching to low quality (no shadows).', 'performa tidak stabil': 'unstable performance',
  'WebGL context hilang': 'WebGL context lost', 'WebGL tidak didukung': 'WebGL not supported', 'Tanpa robot': 'No robot',

  // server-made activity (server.mjs currentActivity)
  'Sesi telah berakhir': 'Session ended', 'Menunggu jawaban pengguna': "Waiting for the user's answer",
  'Terdeteksi dari transcript — menunggu event hook': 'Detected from a transcript — waiting for hook events',
  'Claude sedang menyusun respons': 'Claude is composing a response', 'Turn selesai — menunggu prompt berikutnya': 'Turn complete — waiting for the next prompt',
  'Menunggu prompt pertama': 'Waiting for the first prompt', 'Prompt dikirim (isi disembunyikan)': 'Prompt sent (content hidden)',
};

// server-made templates (server.mjs currentActivity, state.mjs summarize); captured parts are translated too
const PAT = [
  [/^Menunggu izin untuk (.+)$/, 'Waiting for permission for {1}'],
  [/^(\d+) tugas latar berjalan$/, '{1} background tasks running'],
  [/^Error: (.+)$/, 'Error: {1}'],
  [/^Sesi dimulai \((.*)\)$/, 'Session started ({1})'],
  [/^Sesi telah berakhir — (.*)$/, 'Session ended — {1}'],
  [/^Turn selesai \((\d+) tugas latar masih jalan\)$/, 'Turn complete ({1} background tasks still running)'],
  [/^Turn gagal: (.*)$/, 'Turn failed: {1}'],
  [/^Minta izin: (.*)$/, 'Asks permission: {1}'],
  [/^Izin ditolak: (.*)$/, 'Permission denied: {1}'],
  [/^Notifikasi: (.*?)( — .*)?$/, 'Notification: {1}{2}'],
  [/^Subagent mulai: (.*)$/, 'Subagent started: {1}'],
  [/^Subagent selesai: (.*)$/, 'Subagent finished: {1}'],
  [/^Task dibuat: (.*)$/, 'Task created: {1}'],
  [/^Task selesai: (.*)$/, 'Task completed: {1}'],
  [/^Mulai (.+)$/, 'Started {1}'],
  [/^Selesai (.+)$/, 'Finished {1}'],
  [/^Dibatalkan (.+)$/, 'Cancelled {1}'],
  [/^Gagal (.+)$/, 'Failed {1}'],
];

// status names by key ("Sesi berakhir" means "Ended" here but "Ended sessions" in the explorer)
export const STATUS_EN = { permission: 'Waiting for permission', input: 'Waiting for answer', error: 'Error', stalled: 'Possibly stalled', stale: 'No signal',
  unknown: 'Data source disconnected', detected: 'Detected, no hook', running: 'Running', starting: 'Starting', background: 'Background task running',
  idle: 'Idle', complete: 'Turn complete', ended: 'Ended' };

// The 3D glass cards and boards copy SAMS, whose labels are English at the source: these give them Indonesian
// when the UI is Indonesian (the reverse direction of EN). Build, Test, Lint, Bash, PASS/FAIL stay as they are.
const ID = {
  // roles (cluster.js ROLES; robot names are proper names)
  'Payment & Subscription': 'Pembayaran & Langganan', 'Growth & ASO': 'Pertumbuhan & ASO', 'Operations & Release': 'Operasional & Rilis',
  'QA & Security': 'QA & Keamanan', 'Customer Support': 'Dukungan Pelanggan',
  // status pill, agent update card, badges
  'waiting for you': 'menunggu kamu', 'starting': 'memulai', 'working': 'bekerja', 'closed': 'ditutup',
  'Agent update': 'Kabar agen', 'Live': 'Aktif', 'Needs you': 'Butuh kamu', 'Failed': 'Gagal', 'Recorded': 'Tercatat',
  'Waiting for your answer': 'Menunggu jawabanmu', 'Waiting for your yes': 'Menunggu persetujuanmu', 'Earlier': 'Sebelumnya',
  'Plan': 'Rencana', '{0} of {1}': '{0} dari {1}', 'Command': 'Perintah',
  // terminal cards
  'Run tests': 'Jalankan test', 'Run': 'Jalankan', 'running…': 'berjalan…', 'Running': 'Berjalan', 'Done': 'Selesai',
  // module rows (right column, sub)
  'failed': 'gagal', 'denied': 'ditolak', 'cancelled': 'dibatalkan', 'running': 'berjalan', 'waiting': 'menunggu',
  'read': 'dibaca', 'question': 'pertanyaan', 'search': 'cari', 'page': 'halaman', 'FAQ / help': 'FAQ / bantuan',
  // module eyebrows, notes, pills
  'UI changes': 'Perubahan UI', 'Test runs': 'Hasil test', '{0} failing': '{0} gagal', 'Release pipeline': 'Alur rilis',
  'Lint & scan': 'Lint & pindai', 'Package APK/AAB': 'Paket APK/AAB', 'Release': 'Rilis', 'Data & migrations': 'Data & migrasi',
  'Billing & entitlement': 'Billing & hak akses', 'Sources': 'Sumber', '{0} read': '{0} dibaca', '{0} sources · {1} read': '{0} sumber · {1} dibaca',
  'Feedback & help': 'Masukan & bantuan', 'Team': 'Tim', '{0} working': '{0} bekerja', 'Approvals': 'Persetujuan',
  'Security checks': 'Cek keamanan', 'Version & CI': 'Versi & CI', 'Database & sync': 'Database & sinkron',
  'Payment checks': 'Uji pembayaran', 'Store listing & metrics': 'Listing toko & metrik', 'Notifications': 'Notifikasi',
  // hologram boards (boards.js)
  'Kanban Wall': 'Papan Kanban', 'Live Sync': 'Sinkron langsung', 'Whiteboard': 'Papan tulis', 'Design Board': 'Papan Desain',
  'Backlog': 'Antrean', 'In Progress': 'Dikerjakan', 'Review': 'Ditinjau', 'Done': 'Selesai', 'Action Request': 'Permintaan aksi',

  // 2D dashboard: English-source labels (index.html, app.js). Proper names and tool jargon (Turn, hook, prompt,
  // branch, worktree, Bash, Git, Claude Code) stay; "Glossy" is the owner's own finish name.
  'Overview': 'Ringkasan', 'History': 'Riwayat', 'Settings': 'Pengaturan', 'Live Sessions': 'Sesi Aktif', 'Claude Code Monitor': 'Pemantau Claude Code',
  'Explorer': 'Penjelajah',
  // rail and explorer sections (owner, 2026-10-17: Indonesian and English mixed in the navigation)
  'Agents': 'Agen', 'Workflows': 'Alur kerja', 'Design': 'Desain', 'Logs': 'Log', 'Reports': 'Laporan', 'agents': 'agen', 'team': 'tim', 'workflows': 'alur kerja',
  'databases': 'basis data', 'vault': 'brankas', 'memory': 'memori', 'docs': 'dokumen', 'Outline': 'Kerangka', 'Reset view': 'Atur ulang tampilan', 'OUTPUT': 'KELUARAN', 'EVENT LOG': 'LOG EVENT', 'PROBLEMS': 'MASALAH',
  'Raw event': 'Event mentah', 'Summary': 'Ringkasan', 'Timeline': 'Linimasa', 'File Changes': 'Perubahan File', 'Commands & Tests': 'Perintah & Test', 'Conversation': 'Percakapan',
  'Bengkelin workspace': 'Ruang kerja Bengkelin', 'Online': 'Daring', 'Offline': 'Luring', 'Reset Filter': 'Atur ulang filter',
  'Filter area / branch / worktree': 'Saring area / branch / worktree', 'Filter status': 'Saring status', 'Resume': 'Lanjutkan', 'Tasks': 'Tugas',
  'Command / target': 'Perintah / target', 'Exit / error': 'Keluar / error', 'Permission mode: {0}': 'Mode izin: {0}', 'Parsing': 'Penguraian',
  'auto-edit': 'edit otomatis', 'auto': 'otomatis', 'plan': 'rencana', 'default': 'bawaan',
  'Overview · Live · History · Settings': 'Ringkasan · Aktif · Riwayat · Pengaturan', 'Logout': 'Keluar akun', 'Observer: {0}.': 'Pengamat: {0}.',
  // status names in English (status.js label: pill tooltips, notification choices in Settings)
  'Waiting for Permission': 'Menunggu izin', 'Waiting for Input': 'Menunggu jawaban', 'Unknown / Stale': 'Tidak ada sinyal', 'Possibly Stalled': 'Diduga macet',
  'Source Disconnected': 'Sumber data terputus', 'Turn Complete': 'Turn selesai', 'Ended': 'Berakhir', 'Unknown': 'Tidak diketahui', 'Starting': 'Memulai',
  'Waiting Background': 'Menunggu tugas latar',
  // log tags (bottom panel)
  'SUCCESS': 'BERHASIL', 'FAILED': 'GAGAL', 'DENIED': 'DITOLAK', 'RUNNING': 'BERJALAN', 'PENDING': 'TERTUNDA', 'CANCEL': 'BATAL', 'RESPONSE': 'RESPONS',
  'MESSAGE': 'PESAN', 'COMMAND': 'PERINTAH', 'PERMISSION': 'IZIN', 'INPUT': 'JAWABAN', 'LIFECYCLE': 'SIKLUS', 'STALLED': 'MACET', 'STALE': 'SENYAP',
  'DETECTED': 'TERDETEKSI', 'UNKNOWN': 'TERPUTUS',
  // raw values from the server: tool status, timeline type, file change, health
  'succeeded': 'berhasil', 'pending': 'tertunda', 'unknown': 'tidak diketahui', 'done': 'selesai', 'message': 'pesan', 'command': 'perintah',
  'permission': 'izin', 'input': 'jawaban', 'lifecycle': 'siklus', 'modified': 'diubah', 'added': 'ditambah', 'deleted': 'dihapus', 'renamed': 'diganti nama',
  'written': 'ditulis', 'disconnected': 'terputus', 'installed': 'terpasang', 'missing': 'belum terpasang', 'unavailable': 'tidak tersedia',
};
export const known = (k) => k in EN || k in ID; // test.mjs: every t()/tr() literal has a translation

const fill = (s, args) => s.replace(/\{(\d)\}/g, (_, i) => args[i] ?? '');
// composed string: t('{0} sesi', n)
export const t = (fmt, ...args) => fill((lang === 'en' ? EN[fmt] : ID[fmt]) ?? fmt, args);

// whole literal (surrounding spaces kept), or a server template
export function tr(s) {
  if (typeof s !== 'string') return s;
  const core = s.trim();
  if (!core) return s;
  if (lang !== 'en') return ID[core] ? s.replace(core, () => ID[core]) : s;
  let out = EN[core];
  if (out == null) for (const [re, tpl] of PAT) {
    const m = core.match(re);
    if (m) { out = tpl.replace(/\{(\d)\}/g, (_, i) => tr(m[i] ?? '')); break; }
  }
  // server.mjs hides matching paths as "[disembunyikan]" inside otherwise untranslated text
  return (out == null || out === core ? s : s.replace(core, () => out)).replaceAll('[disembunyikan]', '[hidden]');
}

const SKIP = 'code, pre, textarea, [dir=auto], .chg';
const ATTRS = ['title', 'aria-label', 'placeholder', 'label'];
function trEl(el) {
  if (el.closest(SKIP)) return;
  for (const a of ATTRS) { const v = el.getAttribute(a); if (v) { const n = tr(v); if (n !== v) el.setAttribute(a, n); } }
}
// translate a subtree in place (call right after rendering it); both ways: EN in English, ID in Indonesian
export function translate(root) {
  if (!root) return;
  if (root.nodeType === 3) { if (!root.parentElement?.closest(SKIP)) { const n = tr(root.data); if (n !== root.data) root.data = n; } return; }
  if (root.nodeType !== 1) return;
  trEl(root);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (n.nodeType === 1) trEl(n);
    else if (!n.parentElement.closest(SKIP)) { const v = tr(n.data); if (v !== n.data) n.data = v; }
  }
}
// keep catching text set outside the renderer (textContent, toasts, titles)
export function watch() {
  document.documentElement.lang = lang;
  translate(document.body);
  new MutationObserver((ms) => {
    for (const m of ms) {
      if (m.type === 'attributes') trEl(m.target);
      else if (m.type === 'characterData') translate(m.target);
      else m.addedNodes.forEach(translate);
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}
