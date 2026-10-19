// What the furniture shows, in one place: the 3D holo boards draw it (boards.js) and the rail's Whiteboard / Kanban /
// Design pages list it in full (app.js). Owner, 2026-10-18: "jika membuka melalui dashboard navigasi isinya harus detail
// dan lebih fungsional ketimbang dari holo 3d officenya" - same data, the page shows all of it and lets you filter it.
import { t, tr } from './i18n.js';

export const WORKING_ST = new Set(['running', 'starting', 'background']);
export const base = (p) => String(p || '').split(/[\\/]/).pop();
// an agent goes by its robot's colour alone (owner, 2026-10-18: "cukup pakai nama warnanya saja"); without a robot, its job
export const agentLabel = (a) => a?.name || a?.type || '—';
// who did a tool (a sub-agent by its id, else the main agent = CEO); team = { s, feed, agents }
export const agentOf = (team, aid) => team.agents.find((a) => (a.aid || null) === (aid || null)) || team.agents.find((a) => !a.aid) || { name: '—', color: '#94a3b8', role: '' };
// a CEO's role sub-sessions (owner's "sesi dalam sesi": the brief's [bengkelin-role: Tag | ceo: id], roles.js parseRole)
// are agents of the team with a feed of their own: their tasks, tools and permission asks join the team's under the
// agent's key (`sesi:<id>`), so every board and page counts their work - not just one card with their title
const newest = (a, b) => (b.startedAt || b.endedAt || b.ts || b.at || 0) - (a.startedAt || a.endedAt || a.ts || a.at || 0);
export function teamFeed(feed, agents, feedOf) {
  const subs = agents.filter((a) => a.sid && feedOf(a.sid));
  if (!subs.length) return feed;
  const join = (key, sort) => { const out = [...(feed?.[key] || []), ...subs.flatMap((a) => (feedOf(a.sid)[key] || []).map((k) => ({ ...k, aid: a.aid })))]; return sort ? out.sort(newest) : out; };
  // the vault: a sub-session lists the same notes as its CEO (same root), so only its reads join, on the CEO's row of
  // that note ("Baru ditarik agen", the vault opening by itself); a note only it read is added
  const context = (feed?.context || []).map((c) => ({ ...c, reads: [...(c.reads || [])] })), byPath = new Map(context.map((c) => [c.path, c]));
  for (const a of subs) for (const c of feedOf(a.sid).context || []) {
    if (!c.reads?.length) continue;
    const reads = c.reads.map((r) => ({ ...r, aid: a.aid }));
    if (byPath.has(c.path)) byPath.get(c.path).reads.push(...reads); else { const n = { ...c, reads }; context.push(n); byPath.set(c.path, n); }
  }
  return { ...feed, tasks: join('tasks'), tools: join('tools', true), permissions: join('permissions', true), context };
}
const byStart = (a, b) => (a.aid ? 1 : 0) - (b.aid ? 1 : 0) || (a.startedAt || 0) - (b.startedAt || 0);
export const teamOrder = (team) => [...team.agents].sort(byStart); // the main agent, then the sub-agents as they started
// sessions outside the shown team that wait for a permission: the gate shows the team's own asks (its role sub-sessions'
// are in its feed), and these as one line (inspection 2026-10-19: it read "no requests" while another session waited)
export function othersWaiting(list, team) {
  const mine = new Set([team?.s.id, ...(team?.agents || []).map((a) => a.sid)].filter(Boolean));
  return list.filter((s) => s.status === 'permission' && !mine.has(s.id));
}

// work phases of the Design Board, by tool: planning (read, search, delegating), building, checking, shipping
export const PHASES = [
  ['Rencana', (k) => k.kind === 'read' || /^(Read|Grep|Glob|WebSearch|WebFetch|Task|Agent|TodoWrite)$/.test(k.tool), '#3b82f6'],
  ['Implementasi', (k) => k.kind === 'edit' || /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(k.tool), '#22a06b'],
  ['Verifikasi', (k) => k.kind === 'test' || k.kind === 'lint', '#f08a24'],
  ['Rilis & pantau', () => true, '#ef4444'],
];
export const phaseOf = (k) => PHASES.findIndex(([, ok]) => ok(k));
export const cardTitle = (k) => /^(Task|Agent)$/.test(k.tool) ? t('Delegasi: {0}', k.cmd || 'agent') : k.file ? base(k.file) : k.cmd || k.tool;

// the tests behind the Review lane: one running, or the last one failed (nothing has passed since)
export function testState(tools) {
  const running = tools.find((k) => (k.kind === 'test' || k.kind === 'lint') && k.status === 'running');
  const last = tools.find((k) => k.kind === 'test' && k.status !== 'running');
  return { running, last, failing: last?.status === 'failed', passAt: tools.find((k) => k.kind === 'test' && k.status === 'succeeded')?.endedAt || 0 };
}
// the shown session's tasks (TaskCreated/Completed, each with the sub-agent that owns it) in the four lanes; with no
// tasks recorded, each sub-agent's job stands in for one
export function taskBoard(team) {
  const tasks = team.feed?.tasks || [], tools = team.feed?.tools || [], ts = testState(tools);
  const busy = (aid) => { const a = team.agents.find((x) => (x.aid || null) === (aid || null)); return !!a && WORKING_ST.has(a.status); };
  if (tasks.length) return tasks.map((k) => ({ ...k, agent: agentOf(team, k.aid),
    col: k.status === 'done' ? ((ts.running || ts.failing) && (k.doneAt || 0) > ts.passAt ? 'review' : 'done') : busy(k.aid) ? 'progress' : 'backlog' }));
  return team.agents.filter((a) => a.aid).map((a) => ({ id: a.aid, subject: a.type, aid: a.aid, agent: a, at: a.startedAt, doneAt: a.lastActivityAt, job: true,
    col: WORKING_ST.has(a.status) ? 'progress' : a.status === 'complete' ? 'done' : 'backlog' }));
}
export const LANES = [
  ['backlog', 'Backlog', '#ece4fb', '#6d5ba6'], ['progress', 'In Progress', '#fdf0c2', '#a16207'],
  ['review', 'Review', '#fcdcd3', '#c2410c'], ['done', 'Done', '#dcf2e1', '#15803d'],
];
export const MARK = { done: ['✓', '#15803d', 'selesai'], progress: ['●', '#a16207', 'dikerjakan'], review: ['◐', '#c2410c', 'ditinjau'], backlog: ['○', '#6d5ba6', 'antre'],
  // a tool row that did not succeed is never a ✓ (inspection 2026-10-19: a failed npm run read "✓ selesai")
  failed: ['✕', '#dc2626', 'gagal'], denied: ['⊘', '#d97706', 'ditolak'], cancelled: ['⊘', '#64748b', 'dibatalkan'] };
const TOOL_ROW = { running: 'progress', pending: 'progress', failed: 'failed', denied: 'denied', cancelled: 'cancelled' };
// the Whiteboard's columns: one per agent with its tasks, or - before any task is recorded - the work it did (n tools)
export function planColumns(team, n = 4) {
  const items = taskBoard(team), tools = team.feed?.tools || [];
  return teamOrder(team).map((a) => {
    const mine = items.filter((k) => (k.aid || null) === (a.aid || null));
    const rows = mine.length ? mine.map((k) => ({ title: k.subject, state: k.col, at: k.doneAt || k.at, since: k.at, doneAt: k.doneAt || null }))
      : tools.filter((k) => (k.aid || null) === (a.aid || null)).slice(0, n).map((k) => ({ title: cardTitle(k), state: TOOL_ROW[k.status] || 'done', at: k.endedAt || k.startedAt, since: k.startedAt, doneAt: k.endedAt || null, tool: k }));
    return { a, rows, tasks: mine.length > 0 };
  }).filter((c) => c.rows.length);
}
// the Design Board's six notes: what the main agent says, the decision it waits on, the next step (over the flows);
// what came back from the sub-agents, what changed, who has the work now (under them). at: a time; rel: shown as an age
export function designNotes(team) {
  const s = team.s, d = team.feed || {}, ceo = agentOf(team, null), p = s.pending;
  const subs = team.agents.filter((a) => a.aid), run = subs.filter((a) => a.status === 'running');
  const todo = (d.todos || []).find((k) => k.status !== 'done'), next = run[0], g = d.git;
  const done = subs.filter((a) => a.status === 'complete').sort((a, b) => (b.lastActivityAt || 0) - (a.lastActivityAt || 0))[0];
  return {
    say: { label: 'Catatan agen', bg: '#fdeba6', ink: '#92400e', text: tr(s.activity) || s.title, agent: ceo, at: s.lastActivityAt },
    decide: { label: 'Titik keputusan', bg: '#fbcfe0', ink: '#9d174d', agent: ceo, at: p?.since, rel: true, wait: !!p,
      text: p ? `${p.type === 'permission' ? t('Izin untuk {0}', p.tool || '—') : tr('Menunggu jawaban pengguna')}${p.cmd ? ' · ' + p.cmd : ''}` : tr('Tidak ada keputusan tertunda') },
    next: { label: 'Aksi berikutnya', bg: '#c8f2cf', ink: '#166534', agent: next || ceo,
      text: todo ? todo.subject : next ? `${agentLabel(next)}: ${next.last ? cardTitle(next.last) : tr('bekerja')}` : tr('Belum ada aksi berikutnya') },
    back: { label: 'Dari sub-agen', bg: '#e6dafc', ink: '#6b21a8', agent: done, at: done?.lastActivityAt,
      text: done ? t('{0} selesai', agentLabel(done)) + (done.last ? ` · ${cardTitle(done.last)}` : '') : tr('Belum ada sub-agen yang selesai') },
    changes: { label: 'Perubahan', bg: '#cfe3fb', ink: '#1e40af', agent: ceo,
      text: g ? t('{0} file berubah · +{1} −{2}', g.files, g.add, g.del) : t('{0} file disentuh agen', s.filesChanged || 0) },
    handed: { label: 'Diserahkan ke', bg: '#fde2b8', ink: '#9a3412', agent: run[0] || ceo,
      text: run.length ? t('{0} sub-agen bekerja: {1}', run.length, run.map(agentLabel).join(', ')) : tr('Belum ada sub-agen yang bekerja') },
  };
}

// the vault (owner, 2026-10-18: "ini kan udah banyak, tapi kok kaya ga mencerminkan isinya"): sorted by what the notes
// are, as the project's Obsidian vault keeps them (server.mjs obsCat), each card counting all of them, not the ones listed
// [title, pick, colour, the vault category it counts]
export const VAULT = [
  ['Instruksi & agen', (c) => c.kind === 'instruksi' || c.kind === 'agen', '#3b82f6'],
  ['Keputusan & fitur', (c) => c.cat === 'keputusan', '#8b5cf6', 'keputusan'],
  ['Pengetahuan', (c) => c.cat === 'pengetahuan' || c.kind === 'dokumen' || c.kind === 'memori', '#22a06b', 'pengetahuan'],
  ['Baru ditarik agen', (c) => c.reads.length > 0, '#0fb5c9'],
  ['Sesi & bug', (c) => c.cat === 'log', '#f08a24', 'log'],
];
const lastRead = (c) => Math.max(0, ...c.reads.map((r) => r.at || 0));
// a card's notes, newest first (by when an agent read it on the "just pulled" card), and its true size
export function vaultCard(feed, i) {
  const [, pick, , cat] = VAULT[i], ctx = feed?.context || [], stats = feed?.vaults || [];
  const rows = ctx.filter(pick).sort(i === 3 ? (a, b) => lastRead(b) - lastRead(a) : (a, b) => (b.at || 0) - (a.at || 0));
  // the vault's folders behind the card (decisions 15 · features 9 ...), its notes counted once in the vault's stats
  const groups = {};
  if (cat) for (const v of stats) for (const [g, n] of Object.entries(v.groups?.[cat] || {})) groups[g] = (groups[g] || 0) + n;
  const total = cat ? rows.filter((c) => c.kind !== 'obsidian').length + stats.reduce((n, v) => n + (v.cats?.[cat] || 0), 0) : rows.length;
  return { rows, total, groups: Object.entries(groups).sort((a, b) => b[1] - a[1]) };
}
// all of it: the project's files + every note of its Obsidian vaults
export const vaultTotal = (feed) => (feed?.context || []).filter((c) => c.kind !== 'obsidian').length + (feed?.vaults || []).reduce((n, v) => n + v.total, 0);
