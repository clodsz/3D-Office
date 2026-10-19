import { STATUS } from './status.js';
import { icon } from './icons.js';
import { ROLES, roleScore, pairRoles } from './roles.js';
import { VAULT, vaultCard, vaultTotal, LANES, MARK, PHASES, phaseOf, cardTitle, taskBoard, planColumns, designNotes, testState, teamOrder, teamFeed, agentLabel, agentOf } from './work.js';
import { lang, locale, setLang, t, tr, translate, watch, STATUS_EN } from './i18n.js';

// shared with office3d.js, so 3D labels follow the language too
if (lang === 'en') for (const [k, m] of Object.entries(STATUS)) m.id = STATUS_EN[k];
watch();

// ---------- tiny DOM helper (text only — hook data never becomes markup) ----------
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}
const $ = (s) => document.querySelector(s);
// Re-render without stealing keyboard focus: re-focus the equivalent control afterwards (and its caret).
const focusKey = (n) => `${n.closest('[data-sid]')?.dataset.sid || ''}|${n.tagName}|${n.name || ''}|${n.getAttribute('aria-label') || ''}|${n.textContent}`;
function put(el, ...kids) {
  const a = document.activeElement;
  const key = a && a !== document.body && el.contains(a) ? focusKey(a) : null;
  const twins = () => [...el.querySelectorAll('button,input,select,textarea,a')].filter((n) => focusKey(n) === key);
  const nth = key ? twins().indexOf(a) : -1; // controls that key alike (a row of checkboxes, the cards' buttons): the nth, not the first
  let caret = null; try { if (key && a.selectionStart != null) caret = [a.selectionStart, a.selectionEnd]; } catch {}
  kids = kids.flat(Infinity).filter((k) => k != null && k !== false);
  // leading kids that already are el's children stay in place (reuse()): re-inserting a <select> closes its open list
  let i = 0; while (i < kids.length && kids[i] === el.childNodes[i]) i++;
  if (i) { while (el.childNodes.length > i) el.lastChild.remove(); el.append(...kids.slice(i)); } else el.replaceChildren(...kids);
  translate(el); // before focus matching, which compares text
  if (!key) return;
  const m = twins(), n = m[nth] || m[0];
  n?.focus({ preventScroll: true });
  if (n && caret) try { n.setSelectionRange(...caret); } catch {}
}
// a toolbar that renders exactly as last time stays the same node, so put() leaves it (and an open <select>) alone
const reused = new Map();
function reuse(name, fresh) { translate(fresh); const old = reused.get(name); if (old?.outerHTML === fresh.outerHTML) return old; reused.set(name, fresh); return fresh; }
const NA = tr('Tidak tersedia');
const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };

const U = lang === 'en' ? { now: 'just now', s: 'sec', m: 'min', h: 'hr', d: 'd', ago: ' ago' } : { now: 'baru saja', s: 'dtk', m: 'mnt', h: 'jam', d: 'hari', ago: ' lalu' };
const rel = (ts) => {
  if (!ts) return NA;
  const d = Math.max(0, Date.now() - ts) / 1000;
  return d < 5 ? U.now : `${d < 60 ? `${Math.round(d)} ${U.s}` : d < 3600 ? `${Math.round(d / 60)} ${U.m}` : d < 86400 ? `${Math.round(d / 3600)} ${U.h}` : `${Math.round(d / 86400)} ${U.d}`}${U.ago}`;
};
const ago = (ts) => rel(ts).replace(U.ago, '');
const abs = (ts) => (ts ? new Date(ts).toLocaleString(locale) : NA);
const dur = (a, b) => { if (!a) return NA; const s = Math.round(((b || Date.now()) - a) / 1000); return s < 1 ? `<1 ${U.s}` : s < 60 ? `${s} ${U.s}` : s < 3600 ? `${Math.floor(s / 60)} ${U.m} ${s % 60} ${U.s}` : `${Math.floor(s / 3600)} ${U.h} ${Math.floor((s % 3600) / 60)} ${U.m}`; };
const time = (ts) => h('time', { datetime: new Date(ts).toISOString(), title: abs(ts) }, rel(ts));

function pill(status) {
  const m = STATUS[status];
  return h('span', { class: 'pill', style: `--c:${m.color}`, title: m.label },
    icon(m.icon), m.id, m.estimated ? h('span', { class: 'est' }, '(perkiraan)') : null);
}
const MODES = { bypassPermissions: ['⚠ bypass izin', '#dc2626'], acceptEdits: ['auto-edit', '#f59e0b'], auto: ['auto', '#f59e0b'], plan: ['plan', '#2563eb'], dontAsk: ['tanpa tanya', '#dc2626'] };
function modeBadge(pm) {
  if (!pm || pm === 'default') return null;
  const [label, c] = MODES[pm] || [pm, '#64748b'];
  return h('span', { class: 'mode', style: `--c:${c}`, title: t('Permission mode: {0}', tr(pm)) }, label);
}

// a title that truncates with "…" (flex buttons can't) and keeps right-to-left names readable
const label = (t, cls = 'ell') => h('span', { class: cls, dir: 'auto' }, t);
const label_ = (t) => label(t, 'lbl');
const END_REASON = { prompt_input_exit: 'Keluar dari prompt', clear: 'Dibersihkan (/clear)', logout: 'Logout', resume: 'Dilanjutkan di sesi lain', other: 'Lainnya', bypass_permissions_disabled: 'Mode bypass dimatikan' };

// state-change motion keyed by a timestamp + negative delay: a list rebuilt mid-animation continues it, never replays it
const bornAt = new Map();
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
function motion(el, cls, key, ms) {
  const a = Date.now() - (bornAt.get(key) ?? -1e9);
  if (a < ms) { el.classList.add(cls); el.style.setProperty('--d', `-${a}ms`); }
  return el;
}

// ---------- state ----------
let state = null;
let page = 'overview';
// narrow screens never auto-load the ~600 MB office; the switch still works on demand
// '3d' = the office is on; '2d' = it isn't (a phone, 3D off or failed): the overview says so and offers to load it
let view = matchMedia('(max-width: 900px)').matches ? '2d' : '3d';
const filters = { q: '', area: '', status: '', attention: false };
let selected = null;
let detailTab = 'summary';
let office = null;
const prevStatus = new Map();

// a session's problem patterns (server patternsOf) that ask for a look; 'wait' rides on a permission, already queued
const pats = (s) => (s.patterns || []).filter((p) => p.type !== 'wait');
const flagged = (s) => s.attention || pats(s).length > 0;
// acknowledged alerts: hidden from the queue/counters until the session's status, pending request or patterns change
let acks = store.get('bm.ack', {});
const ackKey = (s) => `${s.status}|${s.pending?.since || ''}${pats(s).length ? '|' + pats(s).map((p) => p.key).join(',') : ''}`;
const isAcked = (s) => acks[s.id] === ackKey(s);
function setAck(s, on) { if (on) acks[s.id] = ackKey(s); else delete acks[s.id]; store.set('bm.ack', acks); renderAll(); }
const needsAction = (s) => STATUS[s.status].action && !isAcked(s);
const needsCheck = (s) => flagged(s) && !STATUS[s.status].action && !isAcked(s);

function setConn(msg) {
  const c = $('#conn'); c.hidden = !msg; document.body.classList.toggle('offline', !!msg && !!state);
  if (msg) put(c, icon('wifiOff'), msg);
}
function connect() {
  const es = new EventSource('/api/stream');
  es.onmessage = (m) => { state = JSON.parse(m.data); state.connected = true; setConn(null); onState(); };
  es.onerror = () => {
    if (state) { state.connected = false; renderHealth(); setConn('Koneksi ke server dashboard terputus — data di layar mungkin usang. Menyambung ulang…'); }
    else { setConn('Tidak bisa terhubung ke server dashboard (npm start di folder dashboard). Mencoba lagi…'); $('#core-txt').textContent = tr('Dashboard terputus'); $('#core-dot').style.setProperty('--c', '#dc2626'); }
  };
}

let lastKey = '', lastRender = 0, hashApplied = false, lastSelKey = '';
// the drawer's session as the stream sees it: the detail is refetched only when this changes (and every 15 s, so its
// relative times move while the session is quiet)
const selKey = () => JSON.stringify([state?.sessions.find((s) => s.id === selected) || null, Math.floor(Date.now() / 15e3)]);
function onState() {
  notifyChanges();
  renderHealth();
  renderMeta();
  if (document.hidden) return; // a background tab keeps its notifications and title count, not ~3 renders a second for days
  if (!hashApplied) { hashApplied = true; applyHash(); }
  const key = JSON.stringify([state.sessions.map((s) => ({ ...s, lastActivityAt: Math.floor(s.lastActivityAt / 60e3) })), state.counts, state.config]);
  if (key === lastKey && Date.now() - lastRender < 15e3) return;
  lastKey = key; lastRender = Date.now();
  renderPage();
  if (selected && selKey() !== lastSelKey) refreshDetail();
  if (office && view === '3d' && page === 'overview') office.update(visibleLive(), state.config);
}
function renderAll() { if (!state) return; renderMeta(); renderPage(); if (selected && detail) renderDetail(); }

// ---------- filters ----------
const areas = () => [...new Set(state.sessions.flatMap((s) => [s.area, s.branch && `branch:${s.branch}`, s.worktree && `worktree:${s.worktree}`]).filter(Boolean))].sort();
// the 3D office hides the area / status / attention filters (it shows one session's team, picked in its Team menu;
// owner, 2026-10-17), so they must not filter it unseen either - only the search box, which stays in view
const inOffice = () => page === 'overview' && view === '3d';
function matches(s, { att = true } = {}) { // att false: the queue itself, which the attention filter must not empty
  if (!inOffice()) {
    if (att && (filters.attention === 'check' ? !needsCheck(s) : filters.attention && !flagged(s))) return false; // 'check': the queue's "N perlu dicek"
    if (filters.status && s.status !== filters.status) return false;
    if (filters.area && ![s.area, `branch:${s.branch}`, `worktree:${s.worktree}`].includes(filters.area)) return false;
  }
  if (filters.q) { const q = filters.q.toLowerCase(); if (![s.title, s.area, s.branch, s.worktree, s.shortId].some((x) => x && x.toLowerCase().includes(q))) return false; }
  return true;
}
const TRANSITION = 2 * 60e3; // ended sessions linger in live views before moving to History
const isLive = (s) => s.status !== 'ended' || state.now - s.endedAt < TRANSITION;
const visibleLive = () => state.sessions.filter((s) => isLive(s) && matches(s));
const filterActive = () => filters.q || filters.area || filters.status || filters.attention;

function resetFilters() { Object.assign(filters, { q: '', area: '', status: '', attention: false }); $('#q').value = ''; renderPage(); }
const STATUS_GROUPS = [['Butuh tindakan', (m) => m.action], ['Perlu dicek', (m) => m.attention && !m.action], ['Lainnya', (m) => !m.attention]];
function filterBar(id, { showStatus = true } = {}) {
  const el = $(id);
  // rebuilt only when what it shows changes: a rebuild closes an open <select>
  const k = JSON.stringify([areas(), filters.area, filters.status, filters.attention, showStatus, !!filterActive()]);
  if (el.dataset.key === k) return; el.dataset.key = k;
  const keep = document.activeElement && el.contains(document.activeElement) ? document.activeElement.name : null;
  put(el,
    h('select', { name: 'area', 'aria-label': 'Filter area / branch / worktree', onchange: (e) => { filters.area = e.target.value; renderPage(); } },
      h('option', { value: '' }, 'Semua area'), areas().map((a) => h('option', { value: a, selected: a === filters.area }, /^(branch|worktree):/.test(a) ? a : areaShort(a)))),
    showStatus ? h('select', { name: 'status', 'aria-label': 'Filter status', onchange: (e) => { filters.status = e.target.value; renderPage(); } },
      h('option', { value: '' }, 'Semua status'),
      STATUS_GROUPS.map(([label, f]) => h('optgroup', { label }, Object.entries(STATUS).filter(([, m]) => f(m)).map(([k, m]) => h('option', { value: k, selected: k === filters.status }, m.id))))) : null,
    h('label', {}, h('input', { type: 'checkbox', name: 'att', checked: !!filters.attention, onchange: (e) => { filters.attention = e.target.checked; renderPage(); } }), filters.attention === 'check' ? ' Perlu dicek' : ' Perlu perhatian'),
    filterActive() ? h('button', { onclick: resetFilters }, 'Reset Filter') : null,
  );
  if (keep) el.querySelector(`[name="${keep}"]`)?.focus();
}

function emptyState(kind) {
  if (filterActive()) return h('div', { class: 'empty' }, icon('inbox'), 'Tidak ada sesi yang cocok dengan filter aktif. ', h('button', { onclick: resetFilters }, 'Reset Filter'));
  if (kind === 'history') return h('div', { class: 'empty' }, icon('inbox'), tr('Belum ada sesi dengan data hook di periode ini.'));
  const hs = state.health;
  return h('div', { class: 'empty' }, icon('inbox'), 'Menunggu sesi Claude Code Bengkelin. ',
    !state.config.roots.length ? 'Belum ada root Bengkelin — atur di Pengaturan atau jalankan `node setup.mjs <root>`. '
      : hs.hooks === 'missing' ? 'Hook belum terpasang — jalankan `node setup.mjs <root>`. ' : t('Observer: {0}.', tr(hs.fileState)));
}

// ---------- URL hash: #p=live&s=<id>&t=timeline&b=events ----------
function writeHash() {
  const p = new URLSearchParams();
  if (page !== 'overview') p.set('p', page);
  if (selected) { p.set('s', selected); if (detailTab !== 'summary') p.set('t', detailTab); }
  if (btab !== 'terminal') p.set('b', btab);
  const next = p.toString() ? `#${p}` : location.pathname;
  if (next !== (location.hash || location.pathname)) history.replaceState(null, '', next);
}
function applyHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  page = PAGES.includes(p.get('p')) ? p.get('p') : 'overview';
  if (['terminal', 'output', 'events', 'problems'].includes(p.get('b'))) btab = p.get('b');
  if (['summary', 'timeline', 'files', 'commands', 'talk'].includes(p.get('t'))) detailTab = p.get('t');
  const sid = p.get('s');
  if (sid && sid !== selected) openDetail(sid, { focus: false });
  else if (!sid && selected) closeDetail();
  renderPage();
}
window.addEventListener('hashchange', () => state && applyHash());

// ---------- pages ----------
const PAGES = ['overview', 'agents', 'live', 'whiteboard', 'kanban', 'design', 'logs', 'history', 'settings']; // the rail, top to bottom
function setPage(p) { if (p !== 'overview' && document.body.classList.contains('office-full')) officeFull(false); page = p; renderPage(); writeHash(); }
// "Lihat di 3D" of the Whiteboard / Kanban / Design pages, the explorer's vault: the 3D office with that board enlarged (vault: its cards out)
let pendingPop = null;
// a note of the project's Obsidian vault opens in Obsidian itself (the dashboard never shows a note's text)
function openObsidian(uri) { if (/^obsidian:\/\/open\?path=/.test(uri)) location.href = uri; }
function popFurniture(key) {
  if (page !== 'overview') setPage('overview');
  if (view !== '3d') { pendingPop = key; setView('3d'); return; }
  if (office) office.pop(key); else pendingPop = key;
}
// "Lihat di 3D": a robot tag or a sub-agent { aid } (the 2D fallback roster has no tags); held until the office mounts
let pendingFocus = null;
function focus3d(want) {
  setPage('overview');
  if (view !== '3d') setView('3d');
  if (office) setTimeout(() => office.focusAgent(want), 400); else pendingFocus = want;
}
function renderPage() {
  if (!state) return;
  for (const p of PAGES) $(`#page-${p}`).hidden = p !== page;
  document.querySelectorAll('[data-page]').forEach((b) => (b.dataset.page === page ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  renderTree();
  if (page === 'overview') renderOverview();
  if (page === 'live') renderLive();
  if (page === 'history') renderHistory();
  if (page === 'agents') { renderAgents(); loadDock(); }
  if (page === 'logs') { renderLogs(); loadDock(); }
  if (BOARDS[page]) { BOARDS[page][2](); loadDock(); }
  if (page === 'settings' && !$('#settings').dataset.ready) renderSettings();
}

// title, status bar and the queue badge all count the same thing: unacknowledged action-needed sessions
function renderMeta() {
  const act = state.sessions.filter(needsAction).length, chk = state.sessions.filter(needsCheck).length;
  document.title = act ? `(${act}) Bengkelin Monitor` : 'Bengkelin Monitor';
  $('#sb-att').textContent = t('{0} butuh tindakan · {1} perlu dicek', act, chk);
}

// ---------- explorer tree ----------
const treeOpen = new Map(); // key → open, remembered across re-renders
function branch(key, defOpen, label, count, ...body) {
  return h('details', { open: treeOpen.get(key) ?? defOpen, ontoggle: (e) => treeOpen.set(key, e.target.open) },
    h('summary', {}, [label].flat().map((x) => (typeof x === 'string' ? label_(tr(x)) : x)), h('span', { class: 'count' }, count)), ...body);
}
// inside a folder, "3d agent bengkelin · 70ce3f" ×4 reads as noise: drop the shared prefix, keep the full title in the tooltip
function node(s, prefix = '') {
  const m = STATUS[s.status];
  const name = prefix && s.title.startsWith(prefix) ? s.title.slice(prefix.length) : s.title;
  const el = h('button', { class: `node${s.id === selected ? ' on' : ''}${needsAction(s) ? ' act' : ''}`, style: `--c:${m.color}`, title: `${s.title} — ${m.id}`, onclick: () => openDetail(s.id) },
    h('span', { class: 'dot', 'aria-hidden': 'true' }), h('span', { class: 't', dir: 'auto' }, name),
    m.attention ? h('span', { class: 'k' }, icon(m.icon)) : null, h('span', { class: 'sr-only' }, `, ${m.id}`));
  return h('li', {}, motion(el, 'flash', `st:${s.id}`, 900));
}
// area = '<root label>/<sub>': the root label is the same for every group, so show the part that differs
function areaShort(area) { return area?.includes('/') ? area.slice(area.indexOf('/') + 1) : area; }
function sharedPrefix(list) {
  const p = list.map((s) => (s.title.includes(' · ') ? s.title.slice(0, s.title.indexOf(' · ') + 3) : null));
  return p.length > 1 && p[0] && p.every((x) => x === p[0]) ? p[0] : '';
}
// the 8 robots and what each does in the shown team: status (A active, W waiting, E error, I idle, – no agent), task %
const ST = { active: ['A', '#16a34a', 'Aktif'], waiting: ['W', '#d97706', 'Menunggu'], error: ['E', '#dc2626', 'Error'], idle: ['I', '#64748b', 'Idle'], off: ['–', '#94a3b8', 'tidak bertugas'] };
const fileBase = (f) => String(f || '').split(/[\\/]/).pop();
function roster() {
  const tm = dockTeam(); if (!tm) return { tm: null, list: [] };
  const d = feedById.get(tm.id), tasks = d?.tasks || [], rank = (a) => (a.idle ? 2 : a.aid ? 1 : 0);
  const list = [...(tm.roster || tm.agents)].sort((x, y) => rank(x) - rank(y) || (x.startedAt || 0) - (y.startedAt || 0)).map((a) => {
    const own = a.sid ? feedById.get(a.sid) : d, aid = a.sid ? null : a.aid || null; // a sub-session: its own main agent
    const mine = a.idle ? [] : (a.sid ? own?.tasks || [] : tasks).filter((k) => (k.aid || null) === aid), done = mine.filter((k) => k.status === 'done').length;
    const last = a.idle ? null : (own?.tools || []).find((k) => (k.aid || null) === aid) || null;
    const st = a.idle ? 'off' : ['running', 'starting', 'background'].includes(a.status) ? 'active' : ['permission', 'input'].includes(a.status) ? 'waiting' : a.status === 'error' ? 'error' : 'idle';
    return { ...a, st, pct: mine.length ? Math.round((done / mine.length) * 100) : null, last };
  });
  return { tm, list };
}
// the workspace card (SAMS "Design Ops · Workspace"): which session's team the office, explorer, dock and pages show.
// The team session's name (the desktop app's title), whether it follows the latest session or was picked, and a status
// dot. Owner, 2026-10-17: under the brand it showed "Bengkelin" twice ("ga rapi"), merged with the brand it was
// "jelek"; it sits in the footer over Core, and icon tiles there were "sangat template" - the logo is the brand's only.
// the pick survives a reload (owner, 2026-10-18: it went back to "otomatis" every time); a picked session that ended
// goes back to the latest one by itself
let teamPin = store.get('bm.team', ''), wsKey = '';
function setTeam(id) {
  teamPin = id; store.set('bm.team', id); office?.setSession(id);
  $('#ws-team-sel').value = id;
  dockSelKey = ''; renderDock(); renderTree();
  if (page === 'agents') renderAgents();
  if (page === 'logs') renderLogs();
  if (BOARDS[page]) BOARDS[page][2]();
}
function renderWorkspace(live, tm) {
  if (teamPin && !state.sessions.some((x) => x.id === teamPin && isLive(x))) { teamPin = ''; store.set('bm.team', ''); office?.setSession(''); }
  $('#ws-team').textContent = tm ? tm.title : tr('Belum ada sesi');
  $('#ws-mode').textContent = teamPin ? tr('Tim sesi · dipilih') : tr('Tim sesi · otomatis');
  $('#ws-card').title = tm ? tm.title : '';
  const st = tm && state.sessions.find((x) => x.id === tm.id)?.status; // the dot: working / waiting on you / error / quiet
  $('#ws-dot').style.setProperty('--c', ['running', 'starting', 'background'].includes(st) ? '#16a34a' : STATUS[st]?.action ? '#d97706' : st === 'error' ? '#dc2626' : '#94a3b8');
  const key = teamPin + '|' + live.map((x) => x.id + x.title).join();
  if (key === wsKey) return; wsKey = key;
  put($('#ws-team-sel'), h('option', { value: '' }, tr('Sesi terbaru')), live.map((x) => h('option', { value: x.id, selected: x.id === teamPin }, x.title)));
}
function renderTree() {
  const live = visibleLive(), { tm, list } = roster(), d = tm && feedById.get(tm.id);
  renderWorkspace(live, tm);
  const byArea = new Map();
  for (const s of live) byArea.set(s.area, [...(byArea.get(s.area) || []), s]);
  const past = state.sessions.filter((s) => !isLive(s) && matches(s));
  const agentNode = (a) => {
    const [L, c, label] = ST[a.st];
    // a sub-agent: its robot on the first line, its job (the description, whole, up to two lines) under it - the
    // descriptions differ only at the end ("Digest UI_UX_SPEC Bagian …"), so one cut-off line hid the difference
    const job = a.aid ? a.type : a.idle ? null : tr('Agen utama');
    return h('li', {}, h('button', { class: `node agent${a.idle ? ' off' : ''}${job ? ' two' : ''}`, style: `--c:${a.color}`,
      title: `${a.name}${a.role ? ' · ' + tr(a.role) : ''}${a.aid ? ' — ' + a.type : ''} — ${tr(label)}`, onclick: () => (a.idle ? openRobot(a.tag) : openDetail(a.sid || tm.id, { holo: inOffice(), agent: a.tag })) }, // off duty: its role panel, like a click on it in 3D
      h('span', { class: 'dot', 'aria-hidden': 'true' }), h('span', { class: 't' }, a.tag ? a.name : a.type || a.name, job && a.tag ? h('small', {}, job) : null),
      a.pct != null ? h('span', { class: 'pct' }, `${a.pct}%`) : null, h('span', { class: 'gb', style: `--g:${c}`, title: tr(label) }, L)));
  };
  const fileNode = (c, onclick) => h('li', {}, h('button', { class: 'node', title: c.uri ? t('Buka di Obsidian: {0}', c.path) : c.path, onclick }, icon('file'), h('span', { class: 't' }, fileBase(c.path)),
    c.reads.length ? h('span', { class: 'gb', style: '--g:#0fb5c9', title: tr('dibaca agen') }, 'R') : null));
  // one door per thing (owner, 2026-10-18: "tidak ada yang double fungsi"): the vault's files in the groups of its cards
  // in 3D (work.js VAULT: by what the notes are, each with its true count - "ga mencerminkan isinya" showed the dozen
  // newest of a hundred), not in vault / memory / docs branches; no "databases" (the health dialog has its own doors), no
  // Outline (= the whiteboard), no Timeline (= the dock's Log event). An Obsidian note opens in Obsidian
  const dv = tm ? teamFeed(d, tm.agents, (id) => feedById.get(id)) : d; // the R marks count the role sub-sessions' reads too
  const VAULT_GROUPS = [0, 1, 2, 4].map((i) => [VAULT[i][0], vaultCard(dv, i)]), vTotal = vaultTotal(dv);
  const none = (txt) => h('li', { class: 'none' }, tr(txt));
  put($('#tree'),
    branch('ws', true, h('span', { class: 'ws' }, 'Bengkelin workspace'), '',
      h('ul', {},
        // "agen" = the 8 robots (owner, 2026-10-19: "team di atas itu harusnya namanya agen"); folders sit under workflows
        h('li', {}, branch('agents', true, [icon('users'), 'agents'], `${list.filter((a) => a.st === 'active').length}/${list.length}`, h('ul', {}, list.length ? list.map(agentNode) : none('Belum ada sesi tim.')))),
        h('li', {}, branch('workflows', true, [icon('layers'), 'workflows'], live.length,
          h('ul', {}, [...byArea].sort((a, b) => a[0].localeCompare(b[0])).map(([area, l]) => h('li', {}, branch(`a:${area}`, true, [icon('folder'), h('span', { class: 'lbl', dir: 'auto', title: area }, areaShort(area))], l.length, h('ul', {}, l.map((s) => node(s, sharedPrefix(l)))))))),
          live.length ? null : h('div', { class: 'none' }, 'Belum ada sesi aktif.'),
          branch('hist', false, [icon('stop'), 'Sesi berakhir'], past.length, h('ul', {}, past.slice(0, 40).map((s) => node(s))),
            past.length > 40 ? h('button', { class: 'ghost sm more', onclick: () => setPage('history') }, t('+{0} lainnya di History', past.length - 40)) : null))),
        h('li', {}, branch('vault', false, [icon('box'), 'vault'], vTotal, h('ul', {}, vTotal
          ? VAULT_GROUPS.map(([name, { rows, total, groups }]) => total ? h('li', {}, branch(`vault:${name}`, true, name, total, h('ul', {},
            groups.length ? h('li', { class: 'none' }, groups.map(([g, n]) => `${g} ${n}`).join(' · ')) : null,
            rows.map((c) => fileNode(c, c.uri ? () => openObsidian(c.uri) : () => popFurniture('vault'))),
            total > rows.length ? h('li', { class: 'none' }, t('+{0} lagi di Obsidian', total - rows.length)) : null))) : null)
          : none('Belum ada di brankas.')))))),
  );
  // the git line under the explorer (SAMS "main* ⊙ 2"): the team session's branch and changed files. Its problems count
  // (the team's only, beside the queue's count of all sessions) is gone: the dock's Masalah tab and the queue have them
  const ss = tm && state.sessions.find((x) => x.id === tm.id);
  put($('#gitbar'), h('span', { title: tr('Branch sesi tim') }, icon('branch'), ss?.branch ? `${ss.branch}${ss.gitChanged || ss.filesChanged ? '*' : ''}` : '—'),
    h('span', { title: tr('File diubah') }, icon('file'), String(ss ? ss.gitChanged ?? ss.filesChanged : 0)));
}

// ---------- Agents page: the 8 robots of the shown team ----------
function renderAgents() {
  const { tm, list: team } = roster();
  // no team session on screen: still the eight robots (CEO first), off duty, each with its history below
  const list = team.length ? team : ['Gold_Team', ...Object.keys(ROLES).filter((k) => k !== 'Gold_Team')]
    .map((tag) => ({ tag, name: ROLES[tag].name, color: ROLES[tag].accent, role: ROLES[tag].role, idle: true, st: 'off', pct: null, last: null }));
  // each role's last 7 days (owner, 2026-10-17: a card was empty unless that role had a sub-agent in the shown session)
  const R7 = getReport(7, () => page === 'agents' && renderAgents());
  put($('#agents-sub'), tm ? t('Tim sesi: {0} · {1}/{2} agen online', tm.title, list.filter((a) => a.st === 'active').length, list.length) : tr('Belum ada sesi tim.'));
  put($('#agents-grid'), ...list.map((a) => {
    const [, c, label] = ST[a.st];
    return h('article', { class: `agent-card${a.idle ? ' off' : ''}`, style: `--a:${a.color};--c:${c}` },
      h('div', { class: 'ag-head' }, h('span', { class: 'ag-face', 'aria-hidden': 'true' }, h('i'), h('i')),
        h('div', {}, h('b', {}, a.name), h('small', {}, tr(a.role))), h('span', { class: 'ag-st' }, tr(label))),
      h('p', { class: 'ag-job' }, !tm ? tr('Tidak bertugas sekarang.') : a.idle ? tr('Belum ada sub-agen untuk peran ini di sesi ini.') : a.sid ? t('sub-sesi {0}', a.type) : a.aid ? t('sub-agen {0}', a.type) : tr('agen utama')),
      agentHistory(R7?.roles.find((r) => r.tag === a.tag), a.tag),
      h('p', { class: 'ag-last' }, a.last ? `${a.last.tool}${a.last.cmd ? ' · ' + a.last.cmd : a.last.file ? ' · ' + fileBase(a.last.file) : ''}` : '—'),
      h('div', { class: 'ag-pct' }, h('div', { class: 'bar' }, h('i', { style: `width:${a.pct ?? 0}%` })), h('span', {}, a.pct == null ? tr('belum ada task') : t('{0}% task selesai', a.pct))),
      h('div', { class: 'row-actions' },
        h('button', { class: 'sm', onclick: () => (a.idle ? openRobot(a.tag) : openDetail(a.sid || tm.id, { agent: a.tag })) }, tr('Lihat detail')),
        h('button', { class: 'sm ghost', onclick: () => focus3d(a.aid ? { aid: a.aid } : a.tag || { aid: null }) }, icon('focus'), tr('Lihat di 3D'))));
  }));
}

function agentHistory(r, tag) {
  if (!r) return h('div', { class: 'ag-hist' }, h('small', {}, tr('7 hari terakhir: —')));
  return h('div', { class: 'ag-hist' },
    h('small', { title: r.use && toks(r.use) ? `${t('{0} token', NUM.format(toks(r.use)))} · ${useTitle(r.use)}` : '' }, t('7 hari terakhir: {0}', tag === 'Gold_Team' ? t('{0} sesi', r.count) : t('{0} tugas', r.count)),
      r.workMs ? ` · ${hm(r.workMs)}` : '', state.config.readUsage && r.use && toks(r.use) ? ` · ${usd(r.use)}` : ''),
    r.jobs.length ? h('ul', {}, r.jobs.slice(0, 3).map((j) => h('li', {}, h('button', { class: 'ghost', title: j.desc, onclick: () => openDetail(j.sid) },
      h('span', { class: 'j' }, j.desc), h('span', { class: 'w' }, ago(j.at)))))) : null);
}

// ---------- Whiteboard / Kanban / Design pages: the holo boards in full (owner, 2026-10-18: "jika membuka melalui
// dashboard navigasi isinya harus detail dan lebih fungsional dong ketimbang dari holo 3d officenya"). The same data as
// the board (work.js), all of it: every agent and row, whole titles, start / end / duration, filters by agent, state and
// text; a row opens that agent's work; "Lihat di 3D" still flies to the board ----------
const BOARDS = { whiteboard: ['Whiteboard', 'plan', renderWhiteboardPage], kanban: ['Kanban', 'flow', renderKanbanPage], design: ['Design Board', 'kanban', renderDesignPage] };
const bf = { agent: '', state: '', q: '', view: 'board', sort: 'new' }; // the three pages' filters and Kanban's view, kept while moving between them
function boardTeam() {
  const tm = dockTeam(), s = tm && state.sessions.find((x) => x.id === tm.id);
  return s ? { s, feed: teamFeed(feedById.get(s.id) || {}, tm.agents, (id) => feedById.get(id)), agents: tm.agents } : null;
}
const hhmm = (ts) => (ts ? new Date(ts).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) : '—');
const agentChip = (a) => h('span', { class: 'bd-agent', style: `--a:${a?.color || '#94a3b8'}` }, h('i', { 'aria-hidden': 'true' }), agentLabel(a));
const mineF = (aid) => !bf.agent || (aid || 'main') === bf.agent;
const hasQ = (...txt) => !bf.q || txt.join(' ').toLowerCase().includes(bf.q.toLowerCase());
const noRows = () => h('li', { class: 'none' }, tr(bf.agent || bf.state || bf.q ? 'Tidak ada yang cocok dengan filter.' : 'Kosong.'));
function boardHead(page, team, ...tools) {
  const [title, key] = BOARDS[page];
  return h('div', { class: 'bd-head' },
    h('div', {}, h('h1', {}, tr(title)), h('p', { class: 'muted small' }, team ? t('Tim sesi: {0} · diperbarui {1}', team.s.title, rel(team.s.lastActivityAt)) : tr('Belum ada sesi tim.'))),
    h('div', { class: 'bd-tools' }, team ? tools : null,
      h('button', { class: 'sm', onclick: () => popFurniture(key), title: tr('Papan yang sama di Kantor 3D') }, icon('focus'), tr('Lihat di 3D'))));
}
const searchBox = (ph) => h('input', { type: 'search', class: 'sm', name: 'bd-q', placeholder: tr(ph), 'aria-label': tr(ph), value: bf.q, oninput: (e) => { bf.q = e.target.value; renderPage(); } });
// ms: the tool's own duration, which Log and Design show too (the hook times can share one second)
const timeMeta = (since, end, running, ms) => [since ? h('span', {}, t('mulai {0}', hhmm(since))) : null,
  end ? h('span', {}, since ? t('selesai {0} · {1}', hhmm(end), dur(since, ms != null ? since + ms : end)) : t('selesai {0}', hhmm(end))) : running && since ? h('span', {}, t('berjalan {0}', dur(since))) : null];

// Whiteboard: the goal, then one column per agent - its tasks, or before any task the work it did
function renderWhiteboardPage() {
  const team = boardTeam(), el = $('#page-whiteboard');
  if (!team) return put(el, boardHead('whiteboard', null), emptyState());
  const s = team.s, items = taskBoard(team), done = items.filter((k) => k.col === 'done').length;
  const cols = planColumns(team, 100).filter((c) => mineF(c.a.aid)), trail = (a) => (team.feed.tools || []).filter((k) => (k.aid || null) === (a.aid || null));
  put(el, reuse('whiteboard', boardHead('whiteboard', team, agentSel(team), searchBox('Cari task…'),
    h('div', { class: 'seg', role: 'radiogroup', 'aria-label': tr('Status task') }, ['', 'backlog', 'progress', 'review', 'done'].map((k) =>
      h('button', { role: 'radio', 'aria-checked': String(bf.state === k), onclick: () => { bf.state = k; renderPage(); } }, k ? `${MARK[k][0]} ${tr(MARK[k][2])}` : tr('Semua')))))),
    h('section', { class: 'panel bd-goal' },
      h('span', { class: 'bd-star', 'aria-hidden': 'true' }, '★'),
      h('div', {}, h('h2', { dir: 'auto' }, t('Tujuan: {0}', s.title)),
        h('p', { class: 'muted' }, t('{0}/{1} task selesai · {2} agen · {3} keputusan menunggumu', done, items.length, team.agents.length, s.pending ? 1 : 0), s.activity ? ` · ${tr(s.activity)}` : ''),
        h('div', { class: 'bar', role: 'img', 'aria-label': t('{0}/{1} task selesai', done, items.length) }, h('i', { style: `width:${items.length ? (done / items.length) * 100 : 0}%` }))),
      s.pending ? h('div', { class: 'bd-wait' }, h('span', {}, why(s)), h('button', { class: 'primary sm', onclick: () => copyResume(s.id) }, icon('copy'), tr('Salin resume'))) : null),
    cols.length ? h('div', { class: 'bd-cols' }, cols.map(({ a, rows, tasks }) => {
      const shown = rows.filter((r) => (!bf.state || r.state === bf.state) && hasQ(r.title)), dn = rows.filter((r) => r.state === 'done').length;
      return h('section', { class: 'panel bd-col', style: `--a:${a.color}` },
        h('header', {}, agentChip(a), h('small', { title: a.type || '' }, a.aid ? a.type : tr('agen utama')), h('span', { class: 'badge' }, tasks ? `${dn}/${rows.length}` : t('{0} langkah', rows.length))),
        tasks ? null : h('p', { class: 'note' }, tr('Belum ada task: ini jejak kerjanya.')),
        h('ol', { class: 'bd-rows' }, shown.length ? shown.map((r) => {
          const [m, c, l] = MARK[r.state] || MARK.done;
          return h('li', {}, h('button', { class: 'bd-row', style: `--m:${c}`, onclick: () => openDetail(s.id, { agent: a.tag }), title: r.title },
            h('b', {}, r.title), h('span', { class: 'bd-meta' }, h('span', { class: 'bd-mark' }, `${m} ${tr(l)}`), timeMeta(r.since, r.doneAt, r.state === 'progress', r.tool?.dur))));
        }) : noRows()),
        // beside its tasks, everything the agent ran (the holo shows neither)
        tasks && trail(a).length ? h('details', { class: 'bd-trail', open: treeOpen.get(`trail:${s.id}|${a.aid}`), ontoggle: (e) => treeOpen.set(`trail:${s.id}|${a.aid}`, e.target.open) },
          h('summary', {}, t('Jejak kerja ({0} tool)', trail(a).length)),
          h('ol', {}, trail(a).map((k) => h('li', {}, h('span', { class: 'tag', style: `--c:${(TOOL_TAG[k.status] || TOOL_TAG.unknown)[1]}` }, (TOOL_TAG[k.status] || TOOL_TAG.unknown)[0]),
            h('code', { title: k.cmd || k.file || k.tool }, `${k.tool}${k.cmd ? ' · ' + k.cmd : k.file ? ' · ' + fileBase(k.file) : ''}`), h('span', { class: 'muted' }, hhmm(k.startedAt || k.endedAt)))))) : null);
    })) : h('div', { class: 'empty' }, tr('Belum ada rencana: agen belum membuat task atau menyentuh file.')));
}

// what an agent did, in a word (Kanban's activity strip, the timeline's ticks)
const ACT = (k) => /^(Task|Agent)$/.test(k.tool) ? 'Mendelegasikan' : /^Web/.test(k.tool) ? 'Membuka web' : k.kind === 'edit' ? 'Mengubah' : k.kind === 'read' ? 'Membaca' : k.kind === 'test' ? 'Menjalankan tes'
  : k.kind === 'build' ? 'Build' : k.kind === 'lint' ? 'Lint' : k.cmd ? 'Menjalankan' : k.tool;
const sel = (name, label, val, opts, set) => h('label', { class: 'bd-sel' }, h('span', {}, tr(label)),
  h('select', { class: 'sm', name, onchange: (e) => { set(e.target.value); renderPage(); } }, opts.map(([v, l]) => h('option', { value: v, selected: v === val }, l))));
const agentSel = (team) => sel('bd-agent', 'Agen', bf.agent, [['', t('Semua ({0})', team.agents.length)], ...teamOrder(team).map((a) => [a.aid || 'main', `${agentLabel(a)} · ${a.aid ? a.type : tr('agen utama')}`])], (v) => { bf.agent = v; });
// per agent: tools run, files changed, tests passed / failed, first and last action
function agentStats(team, a) {
  const tools = (team.feed.tools || []).filter((k) => (k.aid || null) === (a.aid || null)), ts = tools.map((k) => k.startedAt || k.endedAt).filter(Boolean);
  return { tools, files: new Set(tools.filter((k) => k.kind === 'edit' && k.file).map((k) => k.file)).size,
    pass: tools.filter((k) => k.kind === 'test' && k.status === 'succeeded').length, fail: tools.filter((k) => k.status === 'failed').length,
    from: ts.length ? Math.min(...ts) : null, to: tools.length ? Math.max(...tools.map((k) => k.endedAt || k.startedAt || 0)) : null };
}

// Kanban (SAMS "Kanban Wall"): the views Board / Timeline / Atribusi, filters for status, agent and order, every card with
// its agent, tags, start, duration, tools and files of its agent, the agent's progress; under it what the agents just did
const KVIEWS = [['board', 'Board'], ['timeline', 'Timeline'], ['attribution', 'Atribusi']];
const KSORT = { new: (a, b) => (b.doneAt || b.at || 0) - (a.doneAt || a.at || 0), old: (a, b) => (a.at || 0) - (b.at || 0),
  agent: (a, b) => agentLabel(a.agent).localeCompare(agentLabel(b.agent)), long: (a, b) => ((b.doneAt || Date.now()) - (b.at || 0)) - ((a.doneAt || Date.now()) - (a.at || 0)) };
function renderKanbanPage() {
  const team = boardTeam(), el = $('#page-kanban');
  if (!team) return put(el, boardHead('kanban', null), emptyState());
  const all = taskBoard(team), ts = testState(team.feed.tools || []), view = bf.view || 'board';
  const items = all.filter((k) => mineF(k.aid) && (!bf.state || k.col === bf.state) && hasQ(k.subject, agentLabel(k.agent), k.agent?.type)).sort(KSORT[bf.sort] || KSORT.new);
  const stats = new Map(team.agents.map((a) => [a.aid || null, agentStats(team, a)]));
  const prog = (aid) => { const m = all.filter((x) => (x.aid || null) === (aid || null)); return `${m.filter((x) => x.col === 'done').length}/${m.length}`; };
  const reviewWhy = (k) => k.col !== 'review' ? null : ts.running ? t('tes berjalan: {0}', ts.running.cmd || ts.running.tool) : ts.failing ? t('tes gagal: {0}', ts.last.cmd || ts.last.tool) : null;
  const card = (k) => {
    const st = stats.get(k.aid || null), a = k.agent;
    return h('li', {}, h('button', { class: 'bd-card kb-card', onclick: () => openDetail(team.s.id, { agent: a.tag }), title: k.subject },
      h('b', {}, k.subject),
      h('span', { class: 'kb-tags' }, a.role ? h('span', { class: 'kb-tag', style: `--c:${a.color}` }, tr(a.role).split(' & ')[0]) : null,
        h('span', { class: 'kb-tag' }, tr(k.job ? 'tugas sub-agen' : 'task')), reviewWhy(k) ? h('span', { class: 'kb-tag warn' }, reviewWhy(k)) : null),
      h('span', { class: 'bd-meta' }, agentChip(a), k.at ? h('span', { title: abs(k.at) }, hhmm(k.at)) : null),
      h('span', { class: 'kb-foot' },
        h('span', { title: tr('tool yang dijalankan agen ini') }, icon('terminal'), st?.tools.length || 0),
        h('span', { title: tr('file yang diubah agen ini') }, icon('file'), st?.files || 0),
        k.at ? h('span', { title: tr('lama dikerjakan') }, icon('activity'), dur(k.at, k.col === 'backlog' || k.col === 'progress' ? null : k.doneAt)) : null,
        h('span', { class: 'kb-prog', title: tr('task agen ini yang selesai') }, prog(k.aid)))));
  };
  // Board: the four lanes of the 3D wall, every card
  const board = () => h('div', { class: 'bd-lanes' }, LANES.map(([id, name, bg, ink]) => {
    const rows = items.filter((k) => k.col === id);
    return h('section', { class: 'bd-lane', style: `--lb:${bg};--ink:${ink}` }, h('header', {}, h('b', {}, tr(name)), h('span', { class: 'badge' }, rows.length)),
      h('ol', {}, rows.length ? rows.map(card) : noRows()));
  }));
  // Timeline: one track per agent over the session - its tasks as bars, each tool it ran as a tick
  const timeline = () => {
    const agents = teamOrder(team).filter((a) => mineF(a.aid)), now = Date.now();
    // from the first thing the team did (a long idle session start would squeeze it all to the right), a minute at least
    const pts = [...(team.feed.tools || []).flatMap((k) => [k.startedAt, k.endedAt]), ...all.flatMap((k) => [k.at, k.doneAt])].filter(Boolean);
    const t1 = Math.max(...pts, team.s.lastActivityAt || 0, all.some((k) => k.col === 'progress') ? now : now - 60e3), first = pts.length ? Math.min(...pts) : t1 - 60e3;
    const t0 = first - Math.max(60e3, t1 - first) * 0.03, x = (ts) => `${Math.max(0, ((ts - t0) / (t1 - t0)) * 100)}%`;
    return h('section', { class: 'panel kb-tl' },
      h('div', { class: 'kb-axis' }, h('span'), h('div', {}, [0, 0.25, 0.5, 0.75, 1].map((f) => h('span', { style: `left:${f * 100}%` }, hhmm(t0 + f * (t1 - t0)))))),
      agents.map((a) => {
        const st = stats.get(a.aid || null), mine = items.filter((k) => (k.aid || null) === (a.aid || null));
        return h('div', { class: 'kb-row' }, h('button', { class: 'ghost', onclick: () => openDetail(team.s.id, { agent: a.tag }) }, agentChip(a), h('small', {}, a.aid ? a.type : tr('agen utama'))),
          h('div', { class: 'kb-track', style: `--a:${a.color}` },
            mine.map((k) => h('span', { class: `kb-bar ${k.col}`, title: `${k.subject} · ${hhmm(k.at)}–${k.doneAt ? hhmm(k.doneAt) : tr('sekarang')}`,
              style: `left:${x(k.at || t0)};width:max(4px, calc(${x(k.doneAt && k.col !== 'progress' ? k.doneAt : now)} - ${x(k.at || t0)}))` })),
            st.tools.filter((k) => hasQ(k.tool, k.cmd, k.file)).map((k) => h('i', { class: `kb-tick ${k.status}`, title: `${hhmm(k.startedAt)} ${tr(ACT(k))} ${k.cmd || fileBase(k.file) || ''}`, style: `left:${x(k.startedAt || k.endedAt || t0)}` }))));
      }));
  };
  // Atribusi: who did what - tasks, tools, files, tests, working span, last action
  const attribution = () => h('div', { class: 'table-wrap' }, h('table', { class: 'tbl kb-attr' },
    h('thead', {}, h('tr', {}, ['Agen', 'Tugas', 'Task selesai', 'Tool', 'File diubah', 'Tes lulus / gagal', 'Rentang kerja', 'Terakhir'].map((c) => h('th', {}, tr(c))))),
    h('tbody', {}, teamOrder(team).filter((a) => mineF(a.aid)).map((a) => {
      const st = stats.get(a.aid || null), last = st.tools[0];
      return h('tr', { class: 'rowlink', onclick: () => openDetail(team.s.id, { agent: a.tag }) }, h('td', {}, h('button', { class: 'ghost' }, agentChip(a))), h('td', { class: 'muted' }, a.aid ? a.type : tr('agen utama')),
        h('td', {}, prog(a.aid)), h('td', {}, st.tools.length), h('td', {}, st.files), h('td', {}, `${st.pass} / ${st.fail}`),
        h('td', {}, st.from ? `${hhmm(st.from)}–${hhmm(st.to)} · ${dur(st.from, st.to)}` : '—'), h('td', { class: 'muted' }, last ? `${tr(ACT(last))} ${last.cmd || fileBase(last.file) || ''} · ${ago(last.startedAt || last.endedAt)}` : '—'));
    }))));
  // what the agents just did (SAMS "Agent Activity"): newest first, the whole log one click away
  const acts = [...(team.feed.tools || []).map((k) => ({ ts: k.startedAt || k.endedAt, a: agentOf(team, k.aid), what: tr(ACT(k)), on: k.cmd || fileBase(k.file) || k.tool })),
    ...all.filter((k) => k.doneAt && !k.job).map((k) => ({ ts: k.doneAt, a: k.agent, what: tr('Task selesai'), on: k.subject }))]
    .filter((x) => x.ts && mineF(x.a.aid)).sort((p, q) => q.ts - p.ts).slice(0, 8);
  put(el, reuse('kanban', boardHead('kanban', team, searchBox('Cari task, agen…'))),
    reuse('kanban-bar', h('div', { class: 'kb-bar-row' },
      h('div', { class: 'seg', role: 'radiogroup', 'aria-label': tr('Tampilan') }, KVIEWS.map(([v, l]) => h('button', { role: 'radio', 'aria-checked': String(view === v), onclick: () => { bf.view = v; renderPage(); } }, tr(l)))),
      h('div', { class: 'bd-tools' },
        sel('bd-state', 'Status', bf.state, [['', tr('Semua')], ...LANES.map(([id, name]) => [id, tr(name)])], (v) => { bf.state = v; }), agentSel(team),
        sel('bd-sort', 'Urutkan', bf.sort || 'new', [['new', tr('Terbaru')], ['old', tr('Terlama')], ['agent', tr('Agen')], ['long', tr('Paling lama dikerjakan')]], (v) => { bf.sort = v; })))),
    // the hand-off chain: a link filters by that agent
    h('section', { class: 'panel bd-chain' }, h('h2', {}, tr('Alur tim')),
      h('ol', {}, teamOrder(team).map((a) => {
        const k = a.aid || 'main';
        return h('li', {}, h('button', { class: `bd-link${k === bf.agent ? ' on' : ''}`, 'aria-pressed': String(k === bf.agent), style: `--a:${a.color};--c:${STATUS[a.status]?.color || '#94a3b8'}`,
          title: t('{0} — tampilkan task agen ini saja', a.aid ? a.type : tr('agen utama')), onclick: () => { bf.agent = k === bf.agent ? '' : k; renderPage(); } },
          h('i', { 'aria-hidden': 'true' }), agentLabel(a), h('small', {}, prog(a.aid)), h('span', { class: 'st', title: STATUS[a.status]?.id })));
      })),
      ts.running || ts.last ? h('p', { class: 'note' }, ts.running ? t('Tes berjalan: {0} — task yang selesai menunggu di Review', ts.running.cmd || ts.running.tool)
        : ts.failing ? t('Tes terakhir gagal: {0} — task yang selesai sesudahnya menunggu di Review', ts.last.cmd || ts.last.tool) : t('Tes terakhir lulus: {0}', ts.last.cmd || ts.last.tool)) : null),
    { board, timeline, attribution }[view](),
    h('section', { class: 'panel kb-activity' },
      h('header', {}, h('h2', {}, tr('Aktivitas agen'), h('span', { class: 'badge' }, acts.length)), h('button', { class: 'ghost sm', onclick: () => setPage('logs') }, tr('Lihat semua aktivitas'), icon('arrow'))),
      acts.length ? h('ol', {}, acts.map((x) => h('li', {}, h('time', { title: abs(x.ts) }, hhmm(x.ts)), agentChip(x.a), h('span', {}, x.what), h('b', { title: x.on }, x.on)))) : h('p', { class: 'note' }, tr('Belum ada aktivitas.'))));
}

// Design (SAMS "Design Board"): the storyboard - the six notes around the four flows, every card of each flow - and the
// board's actions beside it: the same board in 3D, the board as Markdown, resume the session; what was delegated to the
// sub-agents and what came back from them
function boardMarkdown(team, N, cols) {
  return [`# ${team.s.title}`, '', ...[N.say, N.decide, N.next, N.back, N.changes, N.handed].map((n) => `- **${tr(n.label)}:** ${n.text}`), '',
    ...PHASES.flatMap(([name], i) => [`## ${i + 1}. ${tr(name)} (${cols[i].length})`, ...cols[i].map((k) => `- ${cardTitle(k)} — ${agentLabel(agentOf(team, k.aid))} · ${tr(k.status)}`), ''])].join('\n');
}
function renderDesignPage() {
  const team = boardTeam(), el = $('#page-design');
  if (!team) return put(el, boardHead('design', null), emptyState());
  const N = designNotes(team), tools = team.feed.tools || [], cols = PHASES.map(() => []);
  for (const k of tools) if (mineF(k.aid) && hasQ(k.tool, k.cmd, k.file)) cols[phaseOf(k)].push(k);
  const note = (n, rot) => h('article', { class: `bd-note${n.wait ? ' wait' : ''}`, style: `--nb:${n.bg};--ink:${n.ink};--r:${rot}deg` }, h('small', {}, tr(n.label)), h('p', {}, n.text),
    h('footer', {}, n.agent ? agentChip(n.agent) : h('span'), n.at ? h('span', {}, n.rel ? rel(n.at) : hhmm(n.at)) : null));
  const card = (k) => {
    const a = agentOf(team, k.aid), [tag, tc] = TOOL_TAG[k.status] || TOOL_TAG.unknown;
    return h('li', {}, h('button', { class: `bd-card${k.status === 'running' ? ' live' : ''}`, onclick: () => openDetail(team.s.id, { agent: a.tag }), title: k.cmd || k.file || k.tool },
      h('b', {}, cardTitle(k)), h('span', { class: 'kb-tags' }, h('span', { class: 'kb-tag', style: `--c:${a.color}` }, a.role ? tr(a.role).split(' & ')[0] : k.tool), h('span', { class: 'kb-tag', style: `--c:${tc}` }, tag)),
      k.cmd || k.file ? h('code', {}, k.cmd || k.file) : null,
      h('span', { class: 'bd-meta' }, agentChip(a), h('span', { title: abs(k.startedAt || k.endedAt) }, hhmm(k.startedAt || k.endedAt)), k.dur != null ? h('span', {}, `${(k.dur / 1000).toFixed(1)} s`) : null),
      k.err ? h('span', { class: 'bd-err' }, k.err) : null));
  };
  const n = cols.reduce((s, c) => s + c.length, 0);
  // delegated (Task / Agent calls) and what came back (the sub-agents, newest first)
  const sent = tools.filter((k) => /^(Task|Agent)$/.test(k.tool)), subs = teamOrder(team).filter((a) => a.aid);
  const action = (ic, title, desc, onclick) => h('button', { class: 'ds-act', onclick }, icon(ic), h('span', {}, h('b', {}, tr(title)), h('small', {}, tr(desc))), icon('arrow'));
  put(el, reuse('design', boardHead('design', team, agentSel(team), searchBox('Cari tool, perintah, file…'))),
    h('div', { class: 'ds-wrap' },
      h('section', { class: 'panel ds-board' },
        h('header', { class: 'ds-head' }, h('div', {}, h('h2', { dir: 'auto' }, team.s.title), h('p', { class: 'muted small' }, t('{0} kartu · {1} alur · diperbarui {2}', n, PHASES.length, rel(team.s.lastActivityAt)))),
          h('div', { class: 'ds-dots' }, team.agents.map((a) => h('i', { style: `--a:${a.color}`, title: agentLabel(a) })))),
        h('div', { class: 'ds-notes' }, note(N.say, -1.5), note(N.decide, 1), note(N.next, 2)),
        h('div', { class: 'bd-lanes ds-flows' }, PHASES.map(([name, , color], i) => h('section', { class: 'bd-lane phase', style: `--ink:${color}` },
          h('header', {}, h('b', {}, `${i + 1}. ${tr(name)}`), h('span', { class: 'badge' }, cols[i].length)), h('ol', {}, cols[i].length ? cols[i].map(card) : noRows())))),
        h('div', { class: 'ds-notes' }, note(N.back, -2), note(N.changes, 0), note(N.handed, 1.5))),
      h('aside', { class: 'ds-side' },
        h('section', { class: 'panel ds-box' }, h('h2', {}, tr('Aksi papan')),
          action('focus', 'Lihat di 3D', 'Papan yang sama di Kantor 3D', () => popFurniture('kanban')),
          action('copy', 'Salin papan', 'Catatan + 4 alur sebagai Markdown', () => copy(boardMarkdown(team, N, cols), tr('Papan disalin sebagai Markdown.'))),
          action('terminal', 'Salin claude --resume', 'Lanjutkan sesi ini di terminal', () => copyResume(team.s.id))),
        h('section', { class: 'panel ds-box' }, h('h2', {}, tr('Didelegasikan'), h('span', { class: 'badge' }, sent.length)), h('small', { class: 'muted' }, tr('Pekerjaan yang diserahkan agen utama ke sub-agen')),
          // both lists open the session's Conversation tab: the briefs and the answers themselves (one door, dTalk)
          sent.length ? h('ol', { class: 'ds-list' }, sent.map((k) => h('li', {}, h('button', { class: 'ghost', onclick: () => { detailTab = 'talk'; openDetail(team.s.id); }, title: k.cmd || '' },
            h('b', {}, k.cmd || tr('sub-agen')), h('span', { class: 'bd-meta' }, h('span', { class: 'kb-tag', style: `--c:${(TOOL_TAG[k.status] || TOOL_TAG.unknown)[1]}` }, (TOOL_TAG[k.status] || TOOL_TAG.unknown)[0]), h('span', {}, hhmm(k.startedAt))))))) : h('p', { class: 'note' }, tr('Belum ada delegasi.'))),
        h('section', { class: 'panel ds-box' }, h('h2', {}, tr('Hasil sub-agen'), h('span', { class: 'badge' }, subs.length)), h('small', { class: 'muted' }, tr('Yang sedang dan sudah dikerjakan sub-agen')),
          subs.length ? h('ol', { class: 'ds-list' }, subs.map((a) => h('li', {}, h('button', { class: 'ghost', onclick: () => { detailTab = 'talk'; openDetail(team.s.id, { agent: a.tag, q: a.name }); }, title: a.type || '' },
            h('span', { class: 'bd-meta' }, agentChip(a), h('span', { class: 'kb-tag', style: `--c:${STATUS[a.status]?.color || '#94a3b8'}` }, STATUS[a.status]?.id || a.status)),
            h('b', {}, a.type), a.last ? h('small', { class: 'muted' }, `${a.last.tool}${a.last.cmd ? ' · ' + a.last.cmd : a.last.file ? ' · ' + fileBase(a.last.file) : ''}`) : null)))) : h('p', { class: 'note' }, tr('Belum ada sub-agen.'))))));
}

// ---------- Logs page: the four logs of every live session, searchable (owner, 2026-10-19: it was the dock again, full
// height - "double fungsi"). The dock under the office keeps the shown team's; this page has all of them, one session
// or all, filtered by area / status like Workflows, and a search through the lines ----------
let ltab = 'terminal', lsess = '', lq = '';
function renderLogs() {
  document.querySelectorAll('[data-ltab]').forEach((b) => b.setAttribute('aria-selected', b.dataset.ltab === ltab));
  filterBar('#filters-logs');
  const live = visibleLive().filter((s) => matches(s)), tm = dockTeam();
  if (lsess && !live.some((s) => s.id === lsess)) lsess = '';
  const key = live.map((s) => s.id + s.title).join() + lsess;
  if ($('#logs-sess').dataset.key !== key) {
    $('#logs-sess').dataset.key = key;
    put($('#logs-sess'), h('option', { value: '' }, t('Semua sesi ({0})', live.length)), live.map((s) => h('option', { value: s.id, selected: s.id === lsess }, s.title)));
  }
  const q = lq.trim().toLowerCase();
  const rows = live.filter((s) => !lsess || s.id === lsess).flatMap((s) => { const d = feedById.get(s.id); return d ? logRows(ltab, d, tm?.id === s.id ? tm.agents : []) : []; })
    .filter((x) => x.ts && (!q || `${x.el ? x.el.textContent : x.text} ${x.s.title} ${x.a?.name || ''}`.toLowerCase().includes(q)))
    .sort((a, b) => (a.pri ?? 0) - (b.pri ?? 0) || b.ts - a.ts).slice(0, 500);
  put($('#logs-list'), ...(rows.length ? rows.map((x) => x.el || logRow(x.s, x.ts, x.tag, x.text, x.hint ?? areaShort(x.s.area), null, x.a))
    : [h('li', { class: 'empty' }, q ? tr('Tidak ada yang cocok dengan pencarian.') : DOCK_EMPTY[ltab])]));
}

// ---------- action queue (right column) ----------
const why = (s) => s.status === 'permission' ? ['Minta izin: ', h('code', {}, `${s.pending?.tool || 'tool'}${s.pending?.cmd ? ' · ' + s.pending.cmd : s.pending?.file ? ' · ' + s.pending.file : ''}`)]
  : s.status === 'input' ? 'Claude menunggu jawaban Anda'
  : s.status === 'error' ? `Error: ${s.errorMsg || NA}`
  : s.status === 'stalled' ? t('Tidak ada aktivitas sejak {0} (perkiraan)', rel(s.lastActivityAt))
  : s.status === 'detected' ? 'Terdeteksi dari transcript, belum ada event hook (status tidak diketahui)'
  : s.status === 'unknown' ? 'Sumber data terputus'
  : t('Sinyal terakhir {0} (perkiraan)', rel(s.lastActivityAt));
const whyText = (s) => [why(s)].flat().map((x) => (x instanceof Node ? x.textContent : tr(x))).join('');
const waitTs = (s) => s.pending?.since || s.lastActivityAt;
// red age: a permission past Settings → "Izin dianggap menunggu lama" (its 'wait' pattern), anything else after 1 h
const lateCls = (s) => (s.patterns?.some((p) => p.type === 'wait') || Date.now() - waitTs(s) > 3600e3 ? 'late' : '');
// a problem pattern in words; who = the robot (team session) or sub-agent that did it, the main agent otherwise
const patWho = (s, p) => {
  const tm = dockTeam(), x = tm?.id === s.id && tm.agents.find((a) => (a.aid || null) === (p.aid || null));
  return x?.name || (p.aid ? p.agent || tr('Sub-agen') : tr('Agen utama'));
};
const patText = (p) => p.type === 'test' ? t('Tes gagal {0}× berturut-turut: {1}', p.n, p.cmd)
  : p.type === 'edit' ? t('File {0} diubah {1}× dalam turn ini', fileBase(p.file), p.n)
  : t('Izin menunggu lebih dari {0} mnt', state.config.waitMinutes);
const patShort = (p) => p.type === 'test' ? t('Tes gagal {0}×', p.n) : p.type === 'edit' ? t('File diubah {0}×', p.n) : tr('Izin menunggu lama');
// token use (server usage.mjs, Settings "Baca angka pemakaian"): { in, out, cw, cr, cost, unpriced } - a price estimate at
// Anthropic API list prices, not a subscription bill; * = some messages were of a model without a price
const NUM = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 });
const USD = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
const toks = (u) => u.in + u.out + u.cw + u.cr;
const usd = (u) => (u.unpriced && !u.cost ? '—' : u.cost > 0 && u.cost < 0.01 ? '< $0.01' : USD.format(u.cost)) + (u.unpriced && u.cost ? '*' : '');
const useTitle = (u) => t('input {0} · output {1} · tulis cache {2} · baca cache {3}', NUM.format(u.in), NUM.format(u.out), NUM.format(u.cw), NUM.format(u.cr))
  + (u.unpriced ? ` · ${tr('* sebagian pesan dari model tanpa harga')}` : '');
const useTxt = (u) => `${usd(u)} · ${t('{0} token', NUM.format(toks(u)))}`;
const sumUse = (us) => us.reduce((t, u) => { for (const k in t) t[k] += u[k]; return t; }, { in: 0, out: 0, cw: 0, cr: 0, cost: 0, unpriced: 0 });
const PAT_HINT = { test: 'agen mungkin berputar di perbaikan yang sama', edit: 'mungkin bolak-balik tanpa kemajuan', wait: 'jawab di terminal Claude Code' };
const patLine = (s, p) => (p.type === 'wait' ? patText(p) : `${patWho(s, p)}: ${patText(p)}`); // a wait is the session's, nobody's doing
const patChip = (s, p) => h('span', { class: 'pat', title: patLine(s, p) }, icon('alert'), patShort(p));

// ---------- "since you last looked" (owner, 2026-10-19): what happened while this browser was away - turns that ended,
// reports in, briefs sent, tasks done, tools that failed, sessions that ended -, each line a door to where it is. Waiting
// on you stays the queue's (under it). "Last looked" = when the dashboard was last hidden or closed; an unread digest
// keeps its start until "Sudah dibaca" ----------
const AWAY = 10 * 60e3; // away less than this: nothing to sum up
let seenAt = store.get('bm.seenAt', 0), digestSince = seenAt && Date.now() - seenAt > AWAY ? seenAt : null;
if (!seenAt) store.set('bm.seenAt', (seenAt = Date.now()));
// a digest with lines stays unread even if its page was never opened (left from Kanban, data not loaded yet)
const markSeen = () => { if (digestSince && (!state || digestLines(digestSince).length)) return; digestSince = null; store.set('bm.seenAt', (seenAt = Date.now())); };
addEventListener('pagehide', markSeen);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) markSeen();
  else if (!digestSince && Date.now() - seenAt > AWAY) { digestSince = seenAt; renderDigest(); }
});
function digestLines(T) {
  const tm = dockTeam(), G = ROLES.Gold_Team.name, few = (xs) => [...new Set(xs.filter(Boolean))].slice(0, 3).join(', ') + (new Set(xs).size > 3 ? '…' : '');
  const name = (d, aid) => (tm?.id === d.id && tm.agents.find((a) => (a.aid || null) === (aid || null))?.name) || null;
  const turns = [], reports = [], briefs = [], tasks = [], failed = [];
  for (const s of state.sessions) {
    if (!s.endedAt && ['complete', 'idle'].includes(s.status) && s.lastActivityAt > T) turns.push(s);
    const d = feedById.get(s.id); if (!d) continue;
    for (const a of d.subagents || []) {
      const who = name(d, a.id) || a.desc || a.type;
      if (a.reply && a.endedAt > T) reports.push({ s, who });
      if (a.brief && (a.briefAt || 0) > T) briefs.push({ s, who });
    }
    for (const k of d.tasks || []) if (k.status === 'done' && k.doneAt > T) tasks.push({ s, k });
    for (const k of d.tools || []) if (['failed', 'denied'].includes(k.status) && (k.endedAt || k.startedAt) > T) failed.push({ s, k, who: name(d, k.aid) });
  }
  const ended = state.sessions.filter((s) => s.endedAt > T), one = (xs) => new Set(xs.map((x) => x.s.id)).size === 1 ? xs[0].s.id : null;
  const talk = (xs) => () => { const id = one(xs) || xs[0].s.id; detailTab = 'talk'; openDetail(id); };
  return [
    turns.length && { icon: 'done', head: t('{0} turn selesai', turns.length), sub: few(turns.map((s) => s.title)), go: () => (turns.length === 1 ? openDetail(turns[0].id) : setPage('live')) },
    reports.length && { icon: 'users', head: t('{0} laporan masuk', reports.length), sub: few(reports.map((x) => x.who)), go: talk(reports) },
    briefs.length && { icon: 'users', head: t('{0} mengirim {1} brief', G, briefs.length), sub: few(briefs.map((x) => x.who)), go: talk(briefs) },
    tasks.length && { icon: 'check', head: t('{0} task selesai', tasks.length), sub: few(tasks.map((x) => x.k.subject)), go: () => setPage('kanban') },
    failed.length && { icon: 'alert', head: t('{0} tool gagal', failed.length), sub: few(failed.map((x) => `${x.k.cmd || x.k.tool}${x.who ? ` (${x.who})` : ''}`)),
      go: () => { ltab = 'problems'; lsess = one(failed) || ''; setPage('logs'); } },
    ended.length && { icon: 'stop', head: t('{0} sesi berakhir', ended.length), sub: few(ended.map((s) => s.title)), go: () => setPage('history') },
  ].filter(Boolean);
}
function renderDigest() {
  const el = $('#digest'), lines = digestSince && state ? digestLines(digestSince) : [];
  if (el.hidden !== !lines.length) { el.hidden = !lines.length; fitOffice(); }
  if (!lines.length) return;
  put(el, h('h2', { id: 'dg-h' }, tr('Sejak terakhir Anda lihat'), h('small', { class: 'muted', title: abs(digestSince) }, rel(digestSince)),
    h('button', { class: 'ghost sm dg-ok', onclick: () => { digestSince = null; store.set('bm.seenAt', (seenAt = Date.now())); renderDigest(); } }, icon('check'), tr('Sudah dibaca'))),
  h('ul', { class: 'dg-list' }, lines.map((l) => h('li', {}, h('button', { class: 'ghost', onclick: l.go, title: l.sub || '' }, icon(l.icon), h('b', {}, l.head), h('span', { class: 'muted' }, l.sub || ''))))));
}

let seenQueue = null;
// a removal the user asked for gets a short exit; everything else leaves instantly
function ackOut(el, s) {
  if (reduced.matches || !el.animate) return setAck(s, true);
  el.animate([{}, { opacity: 0, transform: 'translateX(8px)' }], { duration: 160, easing: 'ease-in', fill: 'forwards' }).finished.then(() => setAck(s, true));
}
function renderQueue() {
  const act = state.sessions.filter((s) => needsAction(s) && matches(s, { att: false })).sort((a, b) => waitTs(a) - waitTs(b));
  const chk = state.sessions.filter((s) => isLive(s) && needsCheck(s) && matches(s, { att: false })).length; // the ones its link shows on Workflows
  const acked = state.sessions.filter((s) => flagged(s) && isAcked(s)).length;
  // new arrivals (not filter changes, not the first paint) slide in; the count bumps when the queue grows
  const keys = new Set(state.sessions.filter(needsAction).map((s) => `${s.id}|${ackKey(s)}`));
  if (seenQueue) for (const k of keys) if (!seenQueue.has(k)) bornAt.set(`q:${k}`, Date.now());
  const badge = $('#queue-count');
  if (seenQueue && keys.size > seenQueue.size && !reduced.matches) { badge.classList.remove('bump'); void badge.offsetWidth; badge.classList.add('bump'); }
  seenQueue = keys;
  badge.textContent = act.length; badge.dataset.n = act.length;
  $('#side-show-n').textContent = act.length; $('#side-show-n').dataset.n = act.length;
  put($('#queue'), act.length ? act.map((s, i) => {
    const m = STATUS[s.status];
    const li = h('li', { class: 'qitem', style: `--c:${m.color}`, dataset: { sid: s.id } },
      h('span', { class: 'qico', title: m.id }, icon(m.icon)),
      h('div', { class: 'qtop' }, h('button', { class: 'who', onclick: () => openDetail(s.id), title: t('{0} — lihat detail', s.title) }, label(s.title)), modeBadge(s.permissionMode),
        h('span', { class: `age ${lateCls(s)}`, title: t('{0} sejak {1}', m.id, abs(waitTs(s))) }, ago(waitTs(s)))),
      h('div', { class: 'qwhy', title: whyText(s) }, why(s), ` · ${areaShort(s.area)}`),
      s.patterns?.length ? h('div', { class: 'pats' }, s.patterns.map((p) => patChip(s, p))) : null,
      h('div', { class: 'qact' },
        // one primary per panel: the longest-waiting session
        h('button', { class: i === 0 ? 'primary sm' : 'sm', onclick: () => copyResume(s.id), title: 'Salin perintah untuk melanjutkan sesi ini di terminal' }, icon('copy'), 'Salin resume'),
        h('button', { class: 'icon-btn', onclick: () => openTarget(s.id, 'terminal'), title: 'Terminal di folder — membuka terminal BARU di folder sesi, bukan terminal sesi itu', 'aria-label': t('Terminal baru di folder {0}', s.title) }, icon('terminal')),
        h('button', { class: 'icon-btn', onclick: () => ackOut(li, s), title: 'Tandai dilihat — disembunyikan sampai statusnya berubah', 'aria-label': t('Tandai {0} sudah dilihat', s.title) }, icon('check'))));
    motion(li, 'enter', `q:${s.id}|${ackKey(s)}`, 220);
    return motion(li, 'flash', `st:${s.id}`, 900);
  }) : h('li', { class: 'qempty' }, icon('done'), 'Tidak ada sesi yang menunggu Anda.'));
  put($('#queue-foot'),
    // owner, 2026-10-18 ("ini ketika di klik gabisa"): it switched the dock to Masalah, which lists the team session's
    // problems only - the N sessions it counts (all sessions) never showed. Now: Workflows, filtered to exactly those
    chk ? h('button', { class: 'ghost sm', onclick: () => { filters.attention = 'check'; setPage('live'); } }, t('{0} perlu dicek', chk), icon('arrow')) : null,
    acked ? h('button', { class: 'ghost sm', onclick: () => { acks = {}; store.set('bm.ack', acks); renderAll(); } }, icon('undo'), t('Tampilkan {0} yang dilihat', acked)) : null);
  // nobody waiting: a small "all clear" pill in the corner instead of a tall empty panel over the office
  const quiet = !act.length, q = $('.queue');
  if (q.classList.contains('quiet') !== quiet) { q.classList.toggle('quiet', quiet); fitOffice(); }
}

const MODEL_COLORS = ['#2563eb', '#dc2626', '#f59e0b', '#9333ea', '#16a34a', '#ea580c', '#0891b2', '#db2777'];
function renderModels(live) {
  const by = new Map();
  for (const s of live) if (s.model) by.set(s.model, (by.get(s.model) || 0) + 1);
  const unknown = live.filter((s) => !s.model).length;
  const rows = [...by].sort((a, b) => b[1] - a[1]);
  // no session reports a model (hooks often don't) → the card would only say so; hide it
  $('#models').closest('section').hidden = !rows.length;
  put($('#models'),
    rows.map(([m, n], i) => {
      const pct = Math.round((n / live.length) * 100);
      return h('div', { class: 'mrow', style: `--c:${MODEL_COLORS[i % MODEL_COLORS.length]}` },
        h('span', { class: 'dot', 'aria-hidden': 'true' }), h('b', { title: m }, m), h('span', { class: 'muted' }, `${pct}%`), h('span', {}, t('{0} sesi', n)),
        h('div', { class: 'bar', 'aria-hidden': 'true' }, h('i', { style: `width:${pct}%` })));
    }),
    !live.length ? h('p', { class: 'note' }, 'Belum ada sesi aktif.')
      : !rows.length ? h('p', { class: 'note', title: 'Event SessionStart tidak membawa nama model; token & biaya tidak dilaporkan hook.' }, t('Model belum dilaporkan ({0} sesi).', unknown))
      : unknown ? h('p', { class: 'note' }, t('{0} sesi tanpa info model.', unknown)) : null,
    rows.length ? h('div', { class: 'mfoot' }, h('span', {}, 'Total model ', h('b', {}, by.size)), h('span', {}, 'Sesi aktif ', h('b', {}, live.length))) : null,
    state.config.readUsage ? (() => { const u = sumUse(live.map((s) => s.usage).filter(Boolean));
      return toks(u) ? h('p', { class: 'note', title: useTitle(u) }, t('Sesi aktif: {0} (perkiraan harga API)', useTxt(u))) : null; })()
      : rows.length ? h('p', { class: 'note' }, 'Token & biaya tidak dilaporkan oleh hook Claude Code.') : null);
}

const TOOL_TAG = { succeeded: ['SUCCESS', '#16a34a'], failed: ['FAILED', '#dc2626'], denied: ['DENIED', '#d97706'], running: ['RUNNING', '#2563eb'], pending: ['PENDING', '#d97706'], cancelled: ['CANCEL', '#64748b'], unknown: ['INFO', '#64748b'] };
let btab = 'terminal';

function renderOverview() {
  const c = state.counts;
  const live = visibleLive();
  const running = live.filter((s) => ['running', 'starting', 'background'].includes(s.status)).length;
  renderDigest(); renderQueue();
  renderModels(live);
  $('#view-2d').hidden = view !== '2d'; $('#view-3d').hidden = view !== '3d';
  if (view === '2d') renderOfficeOff();
  else ensureOffice();
  renderDock();
  loadDock();
}

// ---------- feed: dock tabs + card extras, one request for all live sessions ----------
let dockAgent = '', dockCleared = 0, feedData = [], feedAt = 0, feedBusy = false, dockSelKey = '';
const feedById = new Map();
async function loadDock(force) {
  if (feedBusy || (!force && Date.now() - feedAt < 1500)) return;
  feedBusy = true;
  const ids = [...new Set(visibleLive().map((s) => s.id))];
  try {
    const r = await fetch(`/api/feed?ids=${ids.map(encodeURIComponent).join(',')}`);
    // ponytail: servers started before /api/feed existed answer 404 → per-session detail calls; drop once restarted
    feedData = r.ok ? await r.json() : (await Promise.all(ids.slice(0, 12).map((id) => fetch(`/api/session/${id}`).then((x) => (x.ok ? x.json() : null)).catch(() => null)))).filter(Boolean);
  } catch { /* keep the last feed; the SSE health already shows disconnects */ }
  finally { feedBusy = false; feedAt = Date.now(); }
  feedById.clear(); for (const d of feedData) feedById.set(d.id, d);
  office?.feed(feedById);
  renderDock(); renderTree();
  if (page === 'agents') renderAgents();
  if (page === 'logs') renderLogs();
  if (BOARDS[page]) BOARDS[page][2]();
  if (page === 'overview') renderDigest(); // reports / briefs / failures come with the feeds
}
// the overview without the office: why, and the two doors - load it, or every session in Workflows (owner, 2026-10-19:
// the 2D List was the Workflows table again, as cards - "double fungsi")
let offMsg = '';
function renderOfficeOff() {
  const off = !state.config.view3d.enabled;
  put($('#overview-list'), h('div', { class: 'empty office-off' }, icon('box'),
    h('p', {}, offMsg || tr(off ? '3D dinonaktifkan di Pengaturan.' : 'Kantor 3D belum dimuat.')),
    h('div', { class: 'row-actions' },
      off ? h('button', { class: 'sm', onclick: () => setPage('settings') }, tr('Buka Pengaturan'))
        : h('button', { class: 'primary sm', onclick: () => { offMsg = ''; setView('3d'); } }, tr('Muat Kantor 3D')),
      h('button', { class: 'sm ghost', onclick: () => setPage('live') }, tr('Lihat semua sesi di Alur kerja')))));
}

// the dock follows the team the 3D office shows (owner, 2026-10-17: like SAMS - an agent picker, not "all live
// sessions"): its main agent (CEO) and its sub-agents, each line under the agent that did it; in the 2D List, the
// session working now (else the latest)
function dockTeam() {
  const tm = office?.team?.();
  if (tm?.id) return tm;
  const pin = teamPin && state.sessions.find((x) => x.id === teamPin);
  const rank = (s) => ['running', 'starting', 'background'].includes(s.status) ? 0 : STATUS[s.status].action ? 1 : 2;
  const live = visibleLive(), ids = new Set(live.map((x) => x.id)); // a CEO's live sub-session is a robot, not a team
  const s = pin || live.filter((x) => !ids.has(x.parentId)).sort((a, b) => rank(a) - rank(b) || b.lastActivityAt - a.lastActivityAt)[0];
  if (!s) return null;
  const feed = feedById.get(s.id), subs = feed?.subagents || [];
  // without the 3D office (2D List, office still loading) the sub-agents get their robots the way office3d pairs them
  // (roles.js: running ones choose first), so the list names them like the office - it read "Explore · undefined"
  const free = Object.keys(ROLES).filter((k) => k !== 'Gold_Team'), pair = new Map();
  const score = (tag, a) => roleScore(tag, { title: a.desc, agentType: a.type }, { tools: (feed?.tools || []).filter((k) => k.aid === a.id) });
  const order = [...subs].sort((a, b) => (b.status === 'running') - (a.status === 'running') || (b.startedAt || 0) - (a.startedAt || 0));
  for (const group of [order.filter((a) => a.status === 'running'), order.filter((a) => a.status !== 'running')])
    for (const [id, tag] of pairRoles(group, free.filter((k) => ![...pair.values()].includes(k)), score)) pair.set(id, tag);
  const G = ROLES.Gold_Team;
  return { id: s.id, title: s.title, agents: [{ aid: null, tag: 'Gold_Team', name: G.name, color: G.accent, role: G.role, status: s.status },
    ...subs.map((a) => { const tag = pair.get(a.id), R = ROLES[tag];
      return { aid: a.id, tag, type: a.desc || a.type, name: R ? R.name : a.desc || a.type, color: R ? R.accent : '#64748b', role: R?.role || '', status: a.status === 'running' ? 'running' : 'complete' }; })] };
}
// an agent is called by its robot's colour alone (owner, 2026-10-18: "cukup pakai nama warnanya saja"); a sub-agent with no
// robot left (more than 7) by its job
const agentName = (a) => a.name || a.type || '';
function renderDockAgents() {
  // all 8 robots (office roster): the CEO, the sub-agents in start order, then the robots this session gave no agent
  const tm = dockTeam(), rank = (a) => (a.idle ? 2 : a.aid ? 1 : 0);
  const agents = [...(tm?.roster || tm?.agents || [])].sort((x, y) => rank(x) - rank(y) || (x.startedAt || 0) - (y.startedAt || 0));
  if (dockAgent && !agents.some((a) => !a.idle && (a.aid || 'main') === dockAgent)) dockAgent = '';
  const key = `${tm?.id}|${dockAgent}|${agents.map((a) => a.aid + a.color + a.idle).join()}`;
  if (key === dockSelKey) return;
  dockSelKey = key;
  put($('#dock-agent'), h('option', { value: '' }, t('Semua agen ({0})', agents.length)),
    agents.map((a) => a.idle
      ? h('option', { value: `idle:${a.tag}`, disabled: true }, `${agentName(a)} — ${tr('tidak bertugas')}`)
      : h('option', { value: a.aid || 'main', selected: (a.aid || 'main') === dockAgent }, agentName(a))));
  $('#dock-term').disabled = !tm;
}
// the team's orchestration status (SAMS: heartbeat, next run, tasks, messages, wiki roots, sources, agents online)
function renderCounts() {
  const tm = dockTeam(), d = tm && feedById.get(tm.id), s = tm && state.sessions.find((x) => x.id === tm.id);
  const kv = (k, v) => [h('dt', {}, k), h('dd', { title: v }, v)];
  const tasks = d?.tasks || [], open = tasks.filter((k) => k.status !== 'done').length, done = tasks.length - open;
  const agents = tm?.roster || tm?.agents || [], online = agents.filter((a) => ['running', 'starting', 'background'].includes(a.status)).length;
  put($('#counts'),
    h('dl', { class: 'kvs' },
      kv(tr('Tim'), tm ? tm.title : '—'), kv(tr('Detak'), rel(state.health.lastReadAt)),
      kv(tr('Turn berjalan'), s?.turnStartedAt ? dur(s.turnStartedAt) : '—'), kv(tr('Task'), tasks.length ? t('{0} tertunda', open) : '—'),
      kv(tr('Event'), d ? String(d.timeline.length) : '—'), kv(tr('Dokumen konteks'), d ? String(vaultTotal(d)) : '—'),
      kv(tr('File disentuh'), s ? String(s.filesChanged) : '—'), kv(tr('Agen online'), `${online}/${agents.length}`)),
    h('div', { class: 'meter', title: t('{0}/{1} task selesai', done, tasks.length) },
      h('div', { class: 'bar', role: 'img', 'aria-label': t('{0}/{1} task selesai', done, tasks.length) }, h('i', { style: `width:${tasks.length ? (done / tasks.length) * 100 : 0}%` }))));
}

const SEV = { error: '#dc2626', warn: '#d97706', info: '#64748b' };
const sec = (ms) => (ms != null ? `  (${(ms / 1000).toFixed(1)}s)` : '');
// the dock: the shown team's lines, by agent (its robots' names); the Logs page: every live session's (logRows)
const dockRows = (tab) => { const tm = dockTeam(), d = tm && feedById.get(tm.id); return d ? logRows(tab, d, tm.agents, (a) => !dockAgent || (a?.aid || 'main') === dockAgent) : []; };
// one session's lines of a log tab; agents: its robots when it is the shown team (else none: a line goes by the session)
function logRows(tab, d, agents = [], want = () => true) {
  const ag = (aid) => agents.find((a) => (a.aid || null) === (aid || null)) || agents.find((a) => !a.aid) || null;
  const byType = (type) => agents.find((a) => a.aid && a.type === type) || ag(null);
  const row = (a, ts, tag, text, hint) => want(a) && { s: d, a, ts, tag, text, hint };
  const tools = d.tools.map((k) => [k, ag(k.aid)]);
  let out;
  if (tab === 'terminal') out = tools.filter(([k]) => k.cmd).map(([k, a]) => row(a, k.startedAt || k.endedAt, TOOL_TAG[k.status] || TOOL_TAG.unknown, `$ ${k.cmd}${sec(k.dur)}${k.err ? ' — ' + k.err : ''}`, areaShort(d.area)));
  else if (tab === 'output') out = [
    ...tools.filter(([k]) => ['test', 'build', 'lint'].includes(k.kind) || k.err).map(([k, a]) => row(a, k.endedAt || k.startedAt, TOOL_TAG[k.status] || TOOL_TAG.unknown,
      `${k.kind || k.tool}: ${k.cmd || k.file || k.tool}${sec(k.dur)}${k.err ? ' — ' + k.err : ''}`)),
    d.lastText ? row(ag(null), d.lastActivityAt, ['RESPONSE', '#2563eb'], d.lastText) : null,
    d.status === 'error' ? row(ag(null), d.lastActivityAt, ['ERROR', '#dc2626'], d.errorMsg || NA) : null];
  else if (tab === 'events') out = d.timeline.map((k) => row(k.agent ? byType(k.agent) : ag(null), k.ts, [k.type.toUpperCase(), SEV[k.severity] || SEV.info], k.summary));
  else { // problems of the team: waiting on you first, then failed / denied tools
    const ss = state.sessions.find((x) => x.id === d.id);
    out = [ss?.attention && want(ag(null)) ? { s: ss, ts: waitTs(ss), pri: isAcked(ss) ? 3 : STATUS[ss.status].action ? 0 : 2, el: attItem(ss) } : null,
      // a pattern sums up the failures under it, so it comes right after what waits on you
      ...(ss ? pats(ss) : []).map((p) => want(ag(p.aid)) && { s: d, a: ag(p.aid), ts: p.at || p.since, pri: isAcked(ss) ? 3 : 0.5, tag: ['POLA', '#d97706'], text: patText(p) }),
      ...tools.filter(([k]) => k.status === 'failed' || k.status === 'denied').map(([k, a]) => want(a) && { s: d, a, ts: k.endedAt || k.startedAt, pri: 1, tag: TOOL_TAG[k.status],
        text: `${k.tool}${k.cmd ? ' · ' + k.cmd : k.file ? ' · ' + k.file : ''}${k.err ? ' — ' + k.err : ''}` })];
  }
  return out.filter(Boolean);
}

const DOCK_EMPTY = { terminal: 'Belum ada perintah shell tercatat.', output: 'Belum ada keluaran test/build, error, atau respons. Respons terakhir hanya tersimpan bila "Simpan prompt & respons" aktif di Pengaturan.', events: 'Belum ada event.', problems: 'Tidak ada masalah.' };
function renderDock() {
  if (!state) return;
  renderDockAgents(); renderCounts();
  document.querySelectorAll('[data-btab]').forEach((b) => b.setAttribute('aria-selected', b.dataset.btab === btab));
  const all = dockRows(btab).filter((x) => x.ts);
  const probs = (btab === 'problems' ? all : dockRows('problems')).filter((x) => x.pri !== 3).length;
  $('#att-count').textContent = probs; $('#att-count').dataset.n = probs;
  const rows = all.filter((x) => x.ts > dockCleared).sort((a, b) => (a.pri ?? 0) - (b.pri ?? 0) || b.ts - a.ts).slice(0, 200);
  const list = $('#dock-list'), scroll = list.parentElement.scrollTop;
  put(list, ...(rows.length ? rows.map((x) => x.el || logRow(x.s, x.ts, x.tag, x.text, x.hint ?? areaShort(x.s.area), null, x.a))
    : [h('li', { class: 'empty' }, dockCleared && all.length ? 'Tampilan dibersihkan — menunggu entri baru.' : DOCK_EMPTY[btab])]));
  list.parentElement.scrollTop = scroll;
}

function attItem(s) {
  const m = STATUS[s.status];
  const where = `${areaShort(s.area)}${s.branch ? ' · ' + s.branch : ''}${s.worktree ? ' · wt:' + s.worktree : ''}`;
  const text = [whyText(s), m.action && t('menunggu {0}', ago(waitTs(s))), isAcked(s) && tr('(dilihat)')].filter(Boolean).join(' · ');
  const row = logRow(s, waitTs(s), [s.status.toUpperCase(), m.color], text, where,
    h('span', { class: 'row-actions' },
      h('button', { class: 'go', onclick: () => copyResume(s.id), title: 'Salin claude --resume untuk sesi ini' }, icon('copy'), 'Resume'),
      h('button', { class: 'go', onclick: () => setAck(s, !isAcked(s)), title: isAcked(s) ? 'Tampilkan lagi di antrean' : 'Sembunyikan sampai statusnya berubah' }, icon(isAcked(s) ? 'undo' : 'check'), isAcked(s) ? 'Batal' : 'Dilihat')));
  if (isAcked(s)) row.classList.add('acked');
  return row;
}

const clock = (ts) => new Date(ts).toLocaleTimeString('en-GB', { hour12: false });
function logRow(s, ts, [tag, tagColor], text, hint, extra, agent) {
  text = tr(text); // server timeline text; the title below joins it with the area
  return h('li', { style: `--c:${STATUS[s.status].color}`, dataset: { sid: s.id } },
    h('time', { datetime: new Date(ts).toISOString(), title: `${rel(ts)} · ${abs(ts)}` }, clock(ts)),
    agent // the agent that did it, in its robot's colour (SAMS "• blue-agent"); opens the session with that robot
      ? h('button', { class: 'who', style: `--c:${agent.color};--ct:${agent.color}`, title: t('{0} — lihat detail', agentName(agent)), onclick: () => openDetail(s.id, { agent: agent.tag || null }) }, agentName(agent))
      : h('button', { class: 'who', title: t('{0} — lihat detail', s.title), onclick: () => openDetail(s.id) }, label(s.title)),
    h('span', { class: 'tag', style: `--c:${tagColor}` }, `[${tr(tag)}]`),
    h('span', { class: 'txt', title: hint ? `${text} — ${hint}` : text }, text),
    extra || h('span'));
}

// ---------- sortable tables ----------
const sorts = store.get('bm.sort', {});
function table(rows, cols, id, onRow) {
  const st = id && sorts[id];
  const col = st && cols[st.i];
  if (col?.[2]) rows = [...rows].sort((a, b) => { const x = col[2](a), y = col[2](b); return (x > y ? 1 : x < y ? -1 : 0) * st.dir; });
  const head = (c, i) => {
    if (!id || !c[2]) return h('th', { scope: 'col' }, c[0]);
    const on = st?.i === i;
    return h('th', { scope: 'col', 'aria-sort': on ? (st.dir > 0 ? 'ascending' : 'descending') : 'none' },
      h('button', { class: 'sort', onclick: () => { sorts[id] = { i, dir: on ? -st.dir : 1 }; store.set('bm.sort', sorts); renderPage(); } }, c[0], icon(on ? (st.dir > 0 ? 'sortUp' : 'sortDown') : 'sortBoth')));
  };
  return h('table', {}, h('thead', {}, h('tr', {}, cols.map(head))),
    h('tbody', {}, rows.map((s) => h('tr', { dataset: { sid: s.id || s.path }, class: onRow ? 'rowlink' : null, onclick: onRow ? (e) => { if (!e.target.closest('button, a, input, select')) onRow(s); } : null }, cols.map((c) => h('td', {}, c[1](s)))))));
}

function renderLive() {
  filterBar('#filters-live');
  const rows = visibleLive();
  put($('#live-list'), rows.length ? table(rows, [
    ['Sesi', (s) => h('button', { class: 'ghost', dir: 'auto', onclick: () => openDetail(s.id) }, s.title), (s) => s.title.toLowerCase()],
    ['Area / branch', (s) => `${areaShort(s.area)}${s.branch ? ' · ' + s.branch : ''}${s.worktree ? ' · wt:' + s.worktree : ''}`, (s) => s.area],
    ['Status', (s) => [h('div', { class: 'row-actions nowrap' }, pill(s.status), modeBadge(s.permissionMode)),
      s.patterns?.length ? h('div', { class: 'pats' }, s.patterns.map((p) => patChip(s, p))) : null], (s) => STATUS[s.status].priority],
    ['Aktivitas', (s) => h('span', { class: 'clamp2', title: s.activity }, s.activity)],
    ['Tool terakhir', (s) => { const t = s.lastTool ? `${s.lastTool.tool}${s.lastTool.cmd ? ' · ' + s.lastTool.cmd : ''}` : '–'; return h('span', { class: 'clamp2', title: t }, t); }],
    ['Durasi', (s) => h('span', { class: 'nw' }, dur(s.startedAt, s.endedAt)), (s) => (s.endedAt || Date.now()) - (s.startedAt || 0)],
    ['Terakhir', (s) => h('span', { class: 'nw' }, time(s.lastActivityAt)), (s) => -s.lastActivityAt],
    ['File · subagent', (s) => h('span', { class: 'nw' }, `${t('{0} file', s.filesChanged)}${s.subagents.total ? ` · ${s.subagents.running}/${s.subagents.total}` : ''}`), (s) => s.filesChanged],
    ...(state.config.readUsage ? [['Biaya', (s) => (s.usage && toks(s.usage) ? h('span', { class: 'nw', title: `${t('{0} token', NUM.format(toks(s.usage)))} · ${useTitle(s.usage)}` }, usd(s.usage)) : '–'), (s) => -(s.usage?.cost || 0)]] : []),
    ['', (s) => h('div', { class: 'row-actions nowrap' },
      h('button', { class: 'icon-btn', onclick: () => copyResume(s.id), title: 'Salin claude --resume', 'aria-label': t('Salin claude --resume {0}', s.title) }, icon('copy')),
      h('button', { class: 'icon-btn', onclick: () => openTarget(s.id, 'terminal'), title: 'Terminal baru di folder sesi', 'aria-label': t('Terminal baru di folder {0}', s.title) }, icon('terminal')))],
  ], 'live', (s) => openDetail(s.id)) : emptyState());
}

// ---------- Reports: what the Bengkelin sessions did (owner, 2026-10-17: it only listed past sessions) ----------
// /api/report?days=N, fetched at most every 15 s; the Agents page reads the same 7-day report for each role's jobs
let repDays = store.get('bm.repDays', 7);
const reports = new Map(); // days → { at, data, busy }
function getReport(days, then) {
  const c = reports.get(days) || {}; reports.set(days, c);
  if (!c.busy && (!c.at || Date.now() - c.at > 15e3)) {
    c.busy = true;
    fetch(`/api/report?days=${days}`).then((r) => r.json()).then((d) => { Object.assign(c, { data: d, at: Date.now() }); then(); }).catch(() => {}).finally(() => { c.busy = false; });
  }
  return c.data || null;
}
// working time to the minute ('2 jam 5 mnt'); seconds only under a minute
const hm = (ms) => {
  if (!(ms > 0)) return '—';
  const m = Math.round(ms / 60e3);
  return m < 1 ? `${Math.max(1, Math.round(ms / 1000))} ${U.s}` : m < 60 ? `${m} ${U.m}` : `${Math.floor(m / 60)} ${U.h} ${m % 60} ${U.m}`;
};
const DAY = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric' });
function renderHistory() {
  document.querySelectorAll('#rep-range [data-days]').forEach((b) => b.setAttribute('aria-checked', String(+b.dataset.days === repDays)));
  const R = getReport(repDays, () => page === 'history' && renderHistory());
  if (!R) { put($('#rep-kpis'), h('div', { class: 'empty' }, tr('Menyusun laporan…'))); return; }
  const T = R.totals;
  const cut = R.retentionDays > 0 && repDays > R.retentionDays;
  put($('#rep-note'), cut ? `${t('Riwayat disimpan {0} hari (Pengaturan → Retensi).', R.retentionDays)} ${tr('Batang bergaris = hari di luar retensi, tidak tersimpan.')}` : '');
  const kpi = (label, value, hint) => h('div', { class: 'kpi', title: hint || '' }, h('small', {}, label), h('b', {}, value));
  put($('#rep-kpis'),
    kpi(tr('Sesi'), String(T.sessions)), kpi(tr('Waktu kerja Claude'), hm(T.workMs), tr('Dari prompt sampai Claude selesai menjawab (agen utama)')),
    kpi(tr('Prompt'), String(T.prompts)), kpi(tr('Tool dijalankan'), String(T.tools)),
    kpi(tr('Tool gagal'), String(T.failed)), kpi(tr('Izin diminta'), String(T.asks)),
    kpi(tr('Sub-agen'), String(T.subs)), kpi(tr('File diubah'), String(T.files)),
    T.use ? [kpi(tr('Token'), NUM.format(toks(T.use)), useTitle(T.use)), kpi(tr('Perkiraan biaya'), usd(T.use), tr('Perkiraan menurut harga API Anthropic, bukan tagihan langganan.'))] : null);
  // per day: tool calls as the bar (the failed ones red on top), prompts and working time in the tooltip; the days past
  // the retention (oldest first, today last) striped - not kept, so not "nothing happened" (owner, 2026-10-19)
  $('.rep-days-card').hidden = repDays === 1;
  const top = Math.max(1, ...R.perDay.map((d) => d.tools)), kept = R.perDay.length - R.retentionDays;
  put($('#rep-days'), R.perDay.map((d, i) => cut && i < kept ? h('div', { class: 'rd out', title: t('{0}: di luar retensi, tidak tersimpan', DAY.format(d.day)) },
    h('span', { class: 'rd-n' }), h('span', { class: 'rd-bar' }), h('small', {}, DAY.format(d.day)))
    : h('div', { class: 'rd', title: t('{0}: {1} prompt · {2} tool · {3} gagal · kerja {4}', DAY.format(d.day), d.prompts, d.tools, d.failed, hm(d.workMs)) + (d.use ? ` · ${useTxt(d.use)}` : '') },
    h('span', { class: 'rd-n' }, d.tools ? String(d.tools) : ''),
    h('span', { class: 'rd-bar' }, h('i', { style: `height:${(d.tools / top) * 100}%` }, d.failed ? h('em', { style: `height:${(d.failed / Math.max(1, d.tools)) * 100}%` }) : null)),
    h('small', {}, DAY.format(d.day)))));
  // per role: the CEO (main agent) and the seven sub-agent roles, with their latest jobs
  put($('#rep-roles'), h('ul', { class: 'rep-roles' }, R.roles.map((r) => h('li', { style: `--a:${r.accent}`, class: r.count ? '' : 'off' },
    h('span', { class: 'dot', 'aria-hidden': 'true' }),
    h('div', { class: 'rr-main' }, h('b', {}, r.name), h('small', {}, tr(r.role)),
      r.jobs[0] ? h('p', { title: r.jobs.map((j) => j.desc).join('\n') }, r.jobs[0].desc) : null),
    h('div', { class: 'rr-num' }, h('b', {}, r.tag === 'Gold_Team' ? t('{0} sesi', r.count) : t('{0} tugas', r.count)), h('small', {}, hm(r.workMs)))))),
    R.otherSubs ? h('p', { class: 'muted small' }, t('{0} sub-agen lain tanpa peran yang cocok', R.otherSubs)) : null);
  const bars = (list, fmt) => list.length ? h('ul', { class: 'rep-bars' }, list.map(([k, n]) => h('li', { title: `${k} — ${n}` },
    h('span', { class: 'rb-k' }, fmt ? fmt(k) : k), h('span', { class: 'rb-bar' }, h('i', { style: `width:${(n / list[0][1]) * 100}%` })), h('b', {}, String(n)))))
    : h('p', { class: 'muted small' }, tr('Belum ada data di periode ini.'));
  put($('#rep-tools'), bars(R.topTools));
  put($('#rep-files'), bars(R.topFiles, fileBase));
  filterBar('#filters-history');
  const byId = new Map(state.sessions.map((s) => [s.id, s]));
  const rows = R.sessions.filter((r) => matches({ ...byId.get(r.id), ...r }));
  put($('#history-list'), rows.length ? table(rows, [
    ['Sesi', (s) => h('button', { class: 'ghost', dir: 'auto', onclick: () => openDetail(s.id) }, s.title), (s) => s.title.toLowerCase()],
    ['Status', (s) => pill(s.status), (s) => STATUS[s.status].priority],
    ['Mulai', (s) => abs(s.startedAt), (s) => -(s.startedAt || 0)],
    ['Waktu kerja', (s) => hm(s.workMs), (s) => -s.workMs],
    ['Prompt', (s) => s.prompts, (s) => -s.prompts],
    ['Tool', (s) => s.tools, (s) => -s.tools],
    ['Gagal', (s) => (s.failed ? h('span', { class: 'bad' }, String(s.failed)) : '0'), (s) => -s.failed],
    ['Sub-agen', (s) => s.subs, (s) => -s.subs],
    ['File', (s) => s.files, (s) => -s.files],
  ], 'history', (s) => openDetail(s.id)) : emptyState('history'));
}
$('#rep-range').addEventListener('click', (e) => { const b = e.target.closest('[data-days]'); if (!b) return; repDays = +b.dataset.days; store.set('bm.repDays', repDays); renderHistory(); });

// ---------- detail drawer ----------
// the hologram panel (robot click) closes on a click outside it, like the enlarged board
addEventListener('pointerdown', (e) => {
  const dr = $('#drawer');
  if (!dr.hidden && dr.classList.contains('is-holo') && !dr.contains(e.target) && !e.target.closest('dialog, .toast')) {
    closeDetail();
    // that click only closes the panel (an enlarged board behind it stays open)
    addEventListener('click', (ev) => { ev.stopPropagation(); ev.preventDefault(); }, { capture: true, once: true });
  }
}, true);
// on phones the drawer covers the screen: keep keyboard/screen-reader focus out of the page behind it
const phone = matchMedia('(max-width: 900px)');
const shellInert = () => { $('.shell').inert = phone.matches && !$('#drawer').hidden; };
phone.addEventListener('change', shellInert);
let detail = null, opener = null;
let detailAgent = null; // the robot clicked to open the detail (its tag), for the agent line
async function openDetail(id, { focus = true, holo = false, agent = null, q = null } = {}) {
  detailAgent = agent;
  if ($('#drawer').hidden) opener = document.activeElement;
  $('#drawer').classList.toggle('is-holo', holo); // from a robot click: centred hologram panel (style.css)
  $('#drawer').classList.remove('is-robot');
  if (id !== selected) { tlAll = false; talkQ = ''; }
  if (q != null) talkQ = q; // a robot's own lines in the Conversation tab, still clearable in its search box
  selected = id; detailTab = detailTab || 'summary';
  $('#drawer').hidden = false; shellInert();
  await refreshDetail();
  if (id !== selected) return; // picked another session (or closed) meanwhile: that call does the rest
  if (focus) $('#d-close').focus({ focusVisible: false }); // keyboard users still get the ring via :focus-visible heuristics
  office?.select(id); $('#cam-focus').disabled = false;
  renderTree(); writeHash();
}
// a robot off duty in the shown team (owner, 2026-10-18: a click on Gold opened its panel, "kenapa ketika klik robot
// lain gamuncul seperti ini"): the same hologram panel, its role and its last 7 days in place of a session
function openRobot(tag) {
  const R = ROLES[tag], dr = $('#drawer'); if (!R) return;
  if (dr.hidden) opener = document.activeElement;
  if (selected) { selected = null; office?.select(null); renderTree(); writeHash(); }
  detail = null; detailAgent = tag;
  dr.classList.add('is-holo', 'is-robot'); dr.hidden = false; shellInert();
  const { tm } = roster(), R7 = getReport(7, () => !dr.hidden && !selected && detailAgent === tag && openRobot(tag));
  put($('#d-agent'), h('span', { class: 'dot', style: `--c:${R.accent}` }), h('b', {}, R.name), h('span', { class: 'd-role' }, tr(R.role))); $('#d-agent').hidden = false;
  $('#d-title').textContent = tr('Tidak bertugas');
  put($('#d-meta'), tm ? t('Tim sesi: {0}', tm.title) : tr('Belum ada sesi tim.'));
  put($('#d-status'));
  put($('#d-body'), h('div', { class: 'box' }, tm ? tr('Belum ada sub-agen untuk peran ini di sesi ini.') : tr('Tidak bertugas sekarang.'), ' ',
    tag === 'Gold_Team' ? tr('Gold mulai bekerja saat ada sesi Claude Code di Bengkelin.') : t('Robot ini mulai bekerja saat agen utama memberi sub-agen dengan peran {0}.', tr(R.role))),
    h('h3', {}, tr('Riwayat peran')), agentHistory(R7?.roles.find((r) => r.tag === tag), tag));
  $('#d-close').focus({ focusVisible: false });
}
function closeDetail() {
  selected = null; $('#drawer').hidden = true; $('#drawer').classList.remove('is-holo', 'is-robot'); shellInert(); office?.select(null); $('#cam-focus').disabled = true; renderTree(); writeHash();
  // the opener is often re-rendered meanwhile: fall back to its equivalent (same session + label)
  const back = opener?.isConnected ? opener : opener && [...document.querySelectorAll('button')].find((n) => focusKey(n) === focusKey(opener) && n.offsetParent);
  (back || $('#main')).focus({ preventScroll: true }); opener = null;
}
let detailSeq = 0, detailShown = 0;
async function refreshDetail() {
  if (!selected) return;
  lastSelKey = selKey();
  // answers land out of order: one for an earlier pick, or older than the one on screen, is dropped (not "latest only":
  // a session changing faster than its detail loads would never show)
  const id = selected, seq = ++detailSeq, stale = () => id !== selected || seq < detailShown;
  let r;
  try { r = await fetch(`/api/session/${id}`); } catch { if (!stale()) toast('Server dashboard tidak bisa dihubungi — detail tidak diperbarui.'); return; }
  if (stale()) return;
  if (!r.ok) { detailShown = seq; detail = null; put($('#d-body'), h('div', { class: 'empty' }, icon('inbox'), 'Sesi tidak ditemukan (mungkin terhapus oleh retensi).')); return; }
  const d = await r.json();
  if (stale()) return;
  detailShown = seq; detail = d;
  renderDetail();
}

function renderDetail() {
  const d = detail;
  $('#d-title').textContent = d.title; $('#d-title').dir = 'auto';
  // the robot working this session, with its role (owner: "sesuaikan juga nama agennya dengan rolenya")
  const ag = office?.agentOf(d.id, detailAgent);
  $('#d-agent').hidden = !ag;
  if (ag) put($('#d-agent'), h('span', { class: 'dot', style: `--c:${ag.color}` }), h('b', {}, ag.name), h('span', { class: 'd-role' }, tr(ag.role)),
    h('span', { class: 'd-role' }, ag.sub ? t('sub-agen {0}', ag.sub) : tr('agen utama')));
  put($('#d-meta'), `${areaShort(d.area)}${d.branch ? ' · ' + d.branch : ''}${d.worktree ? ' · worktree ' + d.worktree : ''}${d.cwd && d.cwd !== d.area ? ' · ' + d.cwd : ''} · id ${d.shortId}`);
  put($('#d-status'), pill(d.status), modeBadge(d.permissionMode), STATUS[d.status].action && !isAcked(d) ? h('span', { class: `age-txt ${lateCls(d)}` }, t('menunggu {0}', ago(waitTs(d)))) : null);
  $('#d-term').disabled = !d.canOpen; $('#d-folder').disabled = !d.canOpen;
  $('#d-ack').hidden = !flagged(d); put($('#d-ack'), icon(isAcked(d) ? 'undo' : 'check'), isAcked(d) ? 'Batal dilihat' : 'Tandai dilihat');
  document.querySelectorAll('[data-dtab]').forEach((b) => b.setAttribute('aria-selected', b.dataset.dtab === detailTab));
  const body = $('#d-body');
  const scroll = body.scrollTop;
  put(body, ...({ summary: dSummary, timeline: dTimeline, files: dFiles, commands: dCommands, talk: dTalk }[detailTab])(d));
  body.scrollTop = scroll;
}

// a session working in an Obsidian vault (server.mjs sessionVault; owner, 2026-10-18: "Vault notes" showed npx vitest and
// nothing of the vault): what the vault holds by category and folder, the notes this session wrote or read, the newest
// ones - names only; a note opens in Obsidian
const VCAT = Object.fromEntries(VAULT.filter((x) => x[3]).map(([title, , color, cat]) => [cat, [title, color]]));
const VCHANGE = { read: 'dibaca', written: 'ditulis', modified: 'diubah' };
function dVault(v) {
  const row = (n, end) => h('li', {}, h('button', { class: 'vnote', title: t('Buka di Obsidian: {0}', n.path), onclick: () => openObsidian(n.uri) },
    icon('file'), h('span', { class: 't' }, fileBase(n.path)), h('small', {}, n.group), end));
  return [h('h3', {}, t('Isi vault · {0} ({1} catatan)', v.vault, v.total)),
    h('ul', { class: 'vcats' }, ['keputusan', 'pengetahuan', 'log'].filter((c) => v.cats[c]).map((c) => h('li', { style: `--c:${VCAT[c][1]}` },
      h('b', {}, tr(VCAT[c][0])), h('span', { class: 'n' }, v.cats[c]),
      h('small', {}, Object.entries(v.groups[c] || {}).sort((a, b) => b[1] - a[1]).map(([g, n]) => `${g} ${n}`).join(' · '))))),
    h('h3', {}, t('Ditulis & dibaca sesi ini ({0})', v.touched.length)),
    v.touched.length ? h('ul', { class: 'vnotes' }, v.touched.map((n) => row(n, h('span', { class: `vchg ${n.change}` }, tr(VCHANGE[n.change] || n.change)))))
      : h('div', { class: 'box' }, tr('Sesi ini belum menulis atau membaca catatan vault.')),
    h('h3', {}, tr('Catatan terbaru di vault')), h('ul', { class: 'vnotes' }, v.newest.map((n) => row(n, h('span', { class: 'muted' }, ago(n.at)))))];
}

function dSummary(d) {
  const tests = d.tools.filter((t) => ['test', 'build', 'lint'].includes(t.kind));
  const gitTotal = d.files.git.reduce((a, f) => [a[0] + (f.add || 0), a[1] + (f.del || 0)], [0, 0]);
  const agentTools = (a) => d.tools.filter((t) => t.aid === a.id);
  const kv = (k, v) => (v == null ? null : [h('dt', {}, k), h('dd', {}, v)]);
  return [
    h('dl', { class: 'kv times' },
      kv('Mulai', abs(d.startedAt)), kv('Durasi', dur(d.startedAt, d.endedAt)), kv('Turn berjalan', d.turnStartedAt ? dur(d.turnStartedAt) : null),
      kv('Aktivitas terakhir', time(d.lastActivityAt)),
      kv('Sumber status', d.statusSource === 'explicit' ? 'event Claude Code' : d.statusSource === 'derived' ? 'diturunkan dari waktu (perkiraan)' : NA)),
    d.pending ? h('div', { class: 'box alert', style: `--c:${STATUS[d.pending.type].color}` }, h('b', {}, d.pending.type === 'permission' ? 'Menunggu izin' : 'Menunggu jawaban'), t(' sejak {0} ({1})', abs(d.pending.since), ago(d.pending.since)),
      d.pending.tool ? `\nTool: ${d.pending.tool}${d.pending.cmd ? ' · ' + d.pending.cmd : ''}${d.pending.file ? ' · ' + d.pending.file : ''}` : '', d.pending.msg ? `\n${d.pending.msg}` : '',
      '\nJawab di terminal Claude Code — dashboard tidak mengirim input. ',
      h('div', { class: 'row-actions', style: 'margin-top:8px' }, h('button', { class: 'sm', onclick: () => copyResume(d.id) }, icon('copy'), 'Salin claude --resume'),
        d.pending.cmd ? h('button', { class: 'sm', onclick: () => copy(d.pending.cmd, 'Perintah disalin.') }, icon('terminal'), 'Salin perintah yang diminta') : null)) : null,
    d.patterns?.length ? h('div', { class: 'box alert pat-box', style: '--c:#d97706' }, h('b', {}, tr('Pola yang perlu dicek')),
      h('ul', {}, d.patterns.map((p) => h('li', {}, p.type === 'wait' ? null : h('b', {}, `${patWho(d, p)}: `), patText(p), h('small', { class: 'muted' }, ` — ${tr(PAT_HINT[p.type])}`))))) : null,
    d.vault ? dVault(d.vault) : null,
    h('h3', {}, 'Tujuan / prompt awal'), h('div', { class: 'box' }, d.prompt || 'Disembunyikan (privacy mode metadata-only). Aktifkan "Simpan teks" di Pengaturan untuk menampilkannya.'),
    h('h3', {}, 'Pekerjaan saat ini'),
    // error: the alert already says what activity would repeat
    d.status === 'error' ? h('div', { class: 'box alert', style: `--c:${STATUS.error.color}` }, `Error: ${d.errorMsg || tr('tanpa detail')}`) : h('div', { class: 'box' }, d.activity),
    d.status === 'ended' ? h('div', { class: 'box' }, t('Sesi berakhir {0} — alasan: {1}', abs(d.endedAt), tr(END_REASON[d.endReason]) || d.endReason || NA)) : null,
    ['complete', 'idle', 'ended'].includes(d.status) ? [h('h3', {}, 'Respons terakhir'), h('div', { class: 'box' }, d.lastText || 'Disembunyikan / tidak tersedia.')] : null,
    h('h3', {}, 'Aktivitas terbaru'), h('ol', { class: 'tl' }, d.timeline.slice(-6).reverse().map(tlItem)),
    h('h3', {}, 'Perubahan file'), h('div', { class: 'box' }, t('{0} file diubah oleh tool Claude; {1}.', d.files.claude.length, d.files.gitState === 'ok' ? t('{0} file berubah di working tree (git, +{1} −{2})', d.files.git.length, gitTotal[0], gitTotal[1]) : t('status git {0}', gitStateLabel(d.files.gitState)))),
    h('h3', {}, 'Pemakaian token'), dUsage(d),
    h('h3', {}, 'Perintah & test terakhir'), tests.length ? h('div', { class: 'box' }, tests.slice(0, 3).map((x) => h('div', {}, `${x.kind}: ${x.cmd || x.tool} — ${tr(x.status)}`))) : h('div', { class: 'box' }, 'Belum ada test/build terdeteksi.'),
    d.subagentList.length ? [h('h3', {}, 'Subagent'), h('ul', { class: 'tl' }, d.subagentList.map((a) => {
      const ts = agentTools(a);
      return h('li', { style: 'grid-template-columns:1fr' }, h('div', {}, h('b', {}, a.desc || a.type || a.id), ` — ${tr(a.status)}${a.startedAt ? ` · ${dur(a.startedAt, a.endedAt)}` : ''} · ${ts.length} tool`),
        ts.length ? h('ul', { class: 'small muted', style: 'margin:2px 0 0;padding-left:16px' }, ts.slice(0, 5).map((x) => h('li', {}, `${x.tool}${x.cmd ? ' · ' + x.cmd : x.file ? ' · ' + x.file : ''} (${tr(x.status)})`))) : null);
    }))] : null,
    d.tasks.length ? [h('h3', {}, t('Tasks ({0}/{1} selesai)', d.tasks.filter((x) => x.status === 'done').length, d.tasks.length)), h('div', { class: 'box' }, d.tasks.map((t) => h('div', {}, `${t.status === 'done' ? '✓' : '○'} ${t.subject || NA}`)))] : null,
    d.model || d.permissionMode ? h('p', { class: 'small muted' }, [d.model && `Model: ${d.model}`, d.permissionMode && t('Permission mode: {0}', tr(d.permissionMode))].filter(Boolean).join(' · ')) : null,
  ];
}

// the session's token use and its price estimate, the main agent and each sub-agent (robot names in the team session)
function dUsage(d) {
  if (!state.config.readUsage) return h('div', { class: 'box' }, tr('Mati. Aktifkan "Baca angka pemakaian" di Pengaturan: dashboard membaca angka token dari transkrip saja, tanpa isinya.'));
  if (!d.usageBy || !toks(d.usage)) return h('div', { class: 'box' }, tr('Belum ada angka pemakaian untuk sesi ini.'));
  return h('div', { class: 'box use-box' },
    h('div', { class: 'use-total', title: useTitle(d.usage) }, h('b', {}, usd(d.usage)), h('span', { class: 'muted' }, t('{0} token', NUM.format(toks(d.usage))))),
    h('table', { class: 'use-rows' }, h('tbody', {}, d.usageBy.map((x) => h('tr', { title: useTitle(x) },
      h('td', {}, patWho(d, { aid: x.aid, agent: x.type })), h('td', { class: 'muted' }, x.model || '—'),
      h('td', { class: 'num' }, NUM.format(toks(x))), h('td', { class: 'num' }, usd(x)))))),
    h('small', { class: 'muted' }, tr('Perkiraan menurut harga API Anthropic, bukan tagihan langganan.')));
}

// what this session's agents said to each other (owner, 2026-10-19: the robots' real words went with their hologram):
// every brief the CEO sent and every answer that came back - its sub-agents (the Task prompt, their last message), its
// role sub-sessions (their prompt, their answer), or this sub-session's own -, oldest first, searchable. Words exist
// only with "Simpan teks" (storeText)
let talkQ = '';
function talkLines(d) {
  const G = ROLES.Gold_Team, ceo = { name: G.name, color: G.accent }, tm = dockTeam();
  const who = (a) => { const x = tm?.id === d.id && tm.agents.find((y) => y.aid === a.id); return x ? { name: x.name, color: x.color } : { name: a.desc || a.type || tr('Sub-agen'), color: '#64748b' }; };
  const role = (tag, title) => (ROLES[tag] ? { name: ROLES[tag].name, color: ROLES[tag].accent } : { name: title, color: '#64748b' });
  const said = [], pair = (r, brief, briefAt, reply, replyAt) => {
    if (brief) said.push({ at: briefAt, from: ceo, to: r, kind: 'brief', text: brief });
    if (reply) said.push({ at: replyAt, from: r, to: ceo, kind: 'reply', text: reply });
  };
  for (const a of d.subagentList) pair(who(a), a.brief, a.briefAt || a.startedAt, a.reply, a.endedAt);
  for (const k of d.kids || []) pair(role(k.role, k.title), k.prompt, k.startedAt, k.lastText, k.lastActivityAt);
  if (d.role && d.parentId) pair(role(d.role, d.title), d.prompt, d.startedAt, d.lastText, d.lastActivityAt);
  return said.sort((x, y) => (x.at || 0) - (y.at || 0));
}
function dTalk(d) {
  const said = talkLines(d), q = talkQ.trim().toLowerCase();
  const shown = q ? said.filter((l) => `${l.from.name} ${l.to.name} ${l.text}`.toLowerCase().includes(q)) : said;
  const search = h('input', { type: 'search', class: 'sm', placeholder: tr('Cari di percakapan…'), 'aria-label': tr('Cari di percakapan'), value: talkQ,
    oninput: (e) => { talkQ = e.target.value; renderDetail(); } }); // put() gives focus and caret back
  const item = (l) => h('li', { class: `talk ${l.kind}`, style: `--c:${l.from.color}` },
    h('div', { class: 'talk-h' }, h('span', { class: 'dot', 'aria-hidden': 'true' }), h('b', {}, l.from.name), h('span', {}, `→ ${l.to.name} · ${tr(l.kind === 'brief' ? 'Brief tugas' : 'Laporan balik')}`),
      l.at ? h('time', { datetime: new Date(l.at).toISOString(), title: abs(l.at) }, hhmm(l.at)) : null),
    h('p', { dir: 'auto' }, l.text));
  if (!said.length) return [h('div', { class: 'box' }, tr(state.config.storeText ? 'Belum ada brief atau laporan di sesi ini.'
    : 'Teks percakapan tidak disimpan. Aktifkan "Simpan teks" di Pengaturan untuk merekam brief dan laporan agen.'))];
  return [h('div', { class: 'talk-tools' }, search, h('small', { class: 'muted' }, q ? t('{0} dari {1} pesan', shown.length, said.length) : t('{0} pesan', said.length))),
    shown.length ? h('ol', { class: 'talks' }, shown.map(item)) : h('div', { class: 'box' }, tr('Tidak ada yang cocok dengan pencarian.'))];
}

const TL_TYPES = ['message', 'tool', 'command', 'file', 'permission', 'input', 'test', 'error', 'lifecycle'];
let tlFilter = new Set(TL_TYPES), tlAll = false;
function tlItem(t) {
  const k = `tl:${t.ts}|${t.type}|${t.summary}`, open = !!treeOpen.get(k); // an expanded entry stays expanded across re-renders
  const txt = h('div', { class: t.summary.length > 160 ? `clip${open ? ' open' : ''}` : '' }, t.summary);
  if (t.summary.length > 160) txt.append(' ', h('button', { class: 'ghost small', onclick: (e) => { treeOpen.set(k, txt.classList.toggle('open')); e.target.textContent = txt.classList.contains('open') ? 'ringkas' : 'selengkapnya'; } }, open ? 'ringkas' : 'selengkapnya'));
  return h('li', { 'data-sev': t.severity }, h('time', { title: abs(t.ts) }, new Date(t.ts).toLocaleTimeString(locale)), h('span', { class: 'typ' }, tr(t.type) + (t.agent ? ` · ${t.agent}` : '')), txt);
}
function dTimeline(d) {
  return [
    h('div', { class: 'filters', role: 'group', 'aria-label': 'Saring jenis event' },
      h('button', { onclick: () => { tlFilter = new Set(TL_TYPES); renderDetail(); } }, 'Semua'),
      h('button', { onclick: () => { tlFilter = new Set(); renderDetail(); } }, 'Kosongkan'),
      TL_TYPES.map((t) => h('label', {}, h('input', { type: 'checkbox', checked: tlFilter.has(t), onchange: (e) => { e.target.checked ? tlFilter.add(t) : tlFilter.delete(t); renderDetail(); } }), t))),
    (() => {
      const list = d.timeline.filter((t) => tlFilter.has(t.type)).reverse();
      return [h('ol', { class: 'tl' }, (tlAll ? list : list.slice(0, 300)).map(tlItem)),
        list.length > 300 && !tlAll ? h('button', { class: 'sm', style: 'margin-top:10px', onclick: () => { tlAll = true; renderDetail(); } }, t('Tampilkan semua ({0})', list.length)) : null];
    })(),
  ];
}
const gitStateLabel = (s) => tr({ 'missing-dir': 'tidak tersedia (folder sudah tidak ada)', 'not-a-repo': 'tidak tersedia (bukan repo git)', unavailable: 'tidak tersedia' }[s] || s);
const wrapT = (t) => h('div', { class: 'table-wrap' }, t);
function dFiles(d) {
  return [
    h('h3', {}, 'Diubah oleh tool Claude (Edit/Write)'),
    d.files.claude.length ? wrapT(table(d.files.claude, [['File', (f) => h('span', { class: 'chg' }, f.path)], ['Jenis', (f) => f.change], ['Tool', (f) => f.tool], ['Waktu', (f) => time(f.at)]])) : h('div', { class: 'muted' }, 'Belum ada.'),
    h('h3', {}, 'Working tree (git status)'),
    h('p', { class: 'small muted' }, 'Status git menunjukkan semua perubahan saat diamati — tidak semuanya dibuat Claude. Kolom "Claude?" hanya "ya" bila ada event Edit/Write untuk file itu.'),
    d.files.gitState !== 'ok' ? h('div', { class: 'empty' }, t('Status git {0}.', gitStateLabel(d.files.gitState)))
      : d.files.git.length ? wrapT(table(d.files.git, [['File', (f) => h('span', { class: `chg chg-${f.change}` }, f.from ? `${f.from} → ${f.path}` : f.path)], ['Jenis', (f) => f.change], ['+/−', (f) => (f.add != null ? `+${f.add} −${f.del}` : NA)], ['Claude?', (f) => (f.byClaude ? 'ya' : 'tidak terbukti')]]))
      : h('div', { class: 'muted' }, 'Working tree bersih.'),
  ];
}
function dCommands(d) {
  const rows = d.tools.filter((t) => t.kind !== 'read');
  return [rows.length ? wrapT(table(rows, [
    ['Tool', (t) => t.tool + (t.agent ? ` (${t.agent})` : '')],
    ['Command / target', (t) => h('span', { class: 'chg' }, t.cmd || t.file || '–')],
    ['Jenis', (t) => t.kind || '–'],
    ['Status', (t) => h('span', { style: `color:${{ succeeded: 'var(--green)', failed: 'var(--red)', denied: 'var(--amber)', running: 'var(--accent)', pending: 'var(--amber)' }[t.status] || 'var(--muted)'}` }, t.status)],
    ['Durasi', (t) => (t.dur != null ? `${(t.dur / 1000).toFixed(1)}s` : NA)],
    ['Exit / error', (t) => t.err || (t.status === 'succeeded' ? 'ok' : NA)],
    ['Mulai', (t) => (t.startedAt ? time(t.startedAt) : NA)],
  ])) : h('div', { class: 'muted' }, 'Belum ada perintah.'),
  h('p', { class: 'small muted' }, 'Exit code numerik tidak dilaporkan Claude Code; status gagal berasal dari event PostToolUseFailure.')];
}

// ---------- actions ----------
let toastTimer = null;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = true; void t.offsetWidth; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 4000); }
async function copy(text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg); } catch { toast(t('Tidak bisa menyalin otomatis — salin manual: {0}', text)); }
}
const copyResume = (id) => copy(`claude --resume ${id}`, t('Disalin: claude --resume {0}… — jalankan di folder sesi (tombol "Terminal di folder").', id.slice(0, 8)));
async function openTarget(id, target) {
  let r;
  try { r = await fetch('/api/open', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, target }) }); } catch { return toast('Server dashboard tidak bisa dihubungi.'); }
  if (!r.ok) toast(t('Gagal membuka: {0}', (await r.json().catch(() => ({}))).error || r.status));
  else toast(target === 'folder' ? 'Folder sesi dibuka.' : 'Terminal baru dibuka di folder sesi.');
}

// ---------- health: one place, the Bengkelin Core card (owner, 2026-10-19: "Online" under Gold, "Bengkelin: Terhubung"
// and the event count in the status bar said the same - "double fungsi"); its detail dialog has the numbers ----------
function renderHealth() {
  if (!state) return;
  const hs = state.health;
  $('#sb-root').textContent = `Root: ${hs.roots.map((r) => r.label).join(', ') || tr('belum ada')}`;
  const issues = [!state.connected, hs.fileState === 'disconnected', hs.hooks === 'missing', hs.parseErrors > 0].filter(Boolean).length;
  $('#core-txt').textContent = issues ? t('{0} masalah', issues) : tr('Semua sistem normal'); $('#core-dot').style.setProperty('--c', issues ? '#dc2626' : '#16a34a');
  const svc = (label, ok, text) => [h('dt', {}, label), h('dd', { style: `--c:${ok === true ? '#16a34a' : ok === false ? '#dc2626' : '#94a3b8'}` }, text)];
  put($('#services'), h('dl', { class: 'svc' },
    svc('Server dashboard', state.connected, state.connected ? 'Terhubung' : 'Terputus'),
    svc('File event', hs.fileState === 'ok' ? true : hs.fileState === 'disconnected' ? false : null, { ok: 'Sehat', waiting: 'Menunggu', disconnected: 'Terputus' }[hs.fileState] || hs.fileState),
    svc('Hook Claude Code', hs.hooks === 'installed' ? true : hs.hooks === 'missing' ? false : null, hs.hooks === 'installed' ? 'Terpasang' : hs.hooks === 'missing' ? 'Belum terpasang' : 'Belum dicek'),
    svc('Git', hs.git === 'ok' ? true : null, hs.git === 'ok' ? 'Sehat' : tr(hs.git) || 'Belum dicek'),
    svc('Parsing', !hs.parseErrors, hs.parseErrors ? `${hs.parseErrors} error` : 'Bersih'),
  ), h('button', { class: 'svc-more', onclick: () => $('#health-panel').showModal() }, 'Detail kesehatan…'));
  put($('#hp-body'), h('dl', { class: 'kv' },
    h('dt', {}, 'Koneksi dashboard'), h('dd', {}, state.connected ? 'terhubung (SSE)' : 'terputus — mencoba ulang'),
    h('dt', {}, 'File event'), h('dd', {}, `${tr(hs.fileState)}${hs.readError ? ` (${hs.readError})` : ''}`),
    h('dt', {}, 'Event terakhir'), h('dd', {}, abs(hs.lastEventAt)),
    h('dt', {}, 'Dibaca terakhir'), h('dd', {}, abs(hs.lastReadAt)),
    h('dt', {}, 'Event dibaca'), h('dd', {}, hs.eventsRead),
    h('dt', {}, 'Byte tertunda'), h('dd', {}, hs.pendingBytes),
    h('dt', {}, 'Error parsing'), h('dd', {}, hs.lastParseError ? t('{0} (terakhir {1})', hs.parseErrors, abs(hs.lastParseError)) : hs.parseErrors),
    h('dt', {}, 'Hook'), h('dd', {}, `${tr(hs.hooks)}${hs.hookFiles?.length ? ' — ' + hs.hookFiles.join(', ') : ''}`),
    h('dt', {}, 'Git'), h('dd', {}, tr(hs.git) || 'belum dicek'),
    h('dt', {}, 'Root Bengkelin'), h('dd', {}, hs.roots.length ? hs.roots.map((r) => `${r.label} (${r.path})${r.worktreeVerify ? tr(' + verifikasi worktree') : ''}`).join('; ') : 'belum diatur'),
  ));
}

// ---------- notifications + screen-reader announcements (local, minimal content: no prompt/command) ----------
const NOTIFY_KEY = { permission: 'permission', input: 'input', error: 'error', stale: 'stale', unknown: 'disconnected', stalled: 'stalled', complete: 'turnComplete', ended: 'ended' };
function notifyChanges() {
  const first = prevStatus.size === 0;
  for (const s of state.sessions) {
    const before = prevStatus.get(s.id);
    prevStatus.set(s.id, s.status);
    if (first || before === s.status) continue;
    if (before) bornAt.set(`st:${s.id}`, Date.now());
    if (STATUS[s.status].action) $('#sr-status').textContent = `${s.title}: ${STATUS[s.status].id}`;
    const key = NOTIFY_KEY[s.status];
    if (!key || !state.config.notify[key] || state.config.mutedAreas.includes(s.area)) continue;
    if ('Notification' in window && Notification.permission === 'granted') {
      const n = new Notification(`Bengkelin — ${STATUS[s.status].id}`, { body: `${areaShort(s.area)}${s.branch ? ' · ' + s.branch : ''} · ${s.title}`, tag: `${s.id}:${s.status}`, silent: false });
      n.onclick = () => { window.focus(); openDetail(s.id); };
    }
  }
}
const askNotify = () => Notification.requestPermission().then((p) => toast(t('Izin notifikasi: {0}', tr({ granted: 'diizinkan', denied: 'ditolak', default: 'belum dipilih' }[p] || p))));

// ---------- settings ----------
function renderSettings() {
  const c = state.config;
  const f = $('#settings');
  const num = (name, label, val, min, max) => h('label', { class: 'row' }, label, h('input', { type: 'number', name, value: val, min, max, required: true, style: 'width:90px' }));
  const chk = (name, label, val) => h('label', {}, h('input', { type: 'checkbox', name, checked: val }), label);
  put(f,
    // per browser, applies at once (reload) — not part of the server config below
    h('fieldset', {}, h('legend', {}, 'Bahasa'),
      h('label', { class: 'row' }, 'Bahasa tampilan', h('select', { id: 'lang', onchange: (e) => setLang(e.target.value) },
        h('option', { value: 'id', selected: lang === 'id' }, 'Bahasa Indonesia'), h('option', { value: 'en', selected: lang === 'en' }, 'English'))),
      h('p', { class: 'small muted' }, 'Disimpan di browser ini; halaman dimuat ulang saat diganti.')),
    h('fieldset', {}, h('legend', {}, 'Root & worktree Bengkelin'),
      h('p', { class: 'small muted' }, 'Satu baris per root, format: ', h('code', {}, 'path | label | git-common-dir'), ' (kolom ketiga opsional, untuk verifikasi worktree di luar root). Contoh: ', h('code', {}, 'C:\\proyek\\Bengkelin | Bengkelin'), '. Hanya sesi di dalam root ini yang dipantau.'),
      h('textarea', { name: 'roots', 'aria-label': 'Daftar root' }, c.roots.map((r) => [r.path, r.label, r.gitCommonDir || ''].join(' | ')).join('\n'))),
    h('fieldset', {}, h('legend', {}, 'Ambang status (menit)'),
      num('idleMinutes', 'Idle setelah', c.idleMinutes, 1, 1440), num('stalledMinutes', 'Diduga macet setelah', c.stalledMinutes, 1, 1440), num('staleMinutes', 'Tidak ada sinyal (stale) setelah', c.staleMinutes, 1, 10080)),
    h('fieldset', {}, h('legend', {}, 'Ambang pola masalah'),
      num('testFailRepeat', 'Tes yang sama gagal berturut-turut (kali)', c.testFailRepeat, 2, 50),
      num('editRepeat', 'File yang sama diubah satu agen dalam satu turn (kali)', c.editRepeat, 2, 200),
      num('waitMinutes', 'Izin dianggap menunggu lama setelah (menit)', c.waitMinutes, 1, 1440),
      h('p', { class: 'small muted' }, 'Sesi dengan pola ini masuk "perlu dicek" dan tab Masalah di Log, walau statusnya terlihat normal.')),
    h('fieldset', {}, h('legend', {}, 'Privasi & retensi'),
      h('label', { class: 'row' }, 'Mode privasi', h('select', { name: 'privacyMode' }, h('option', { value: 'metadata', selected: c.privacyMode === 'metadata' }, 'Metadata saja (bawaan)'), h('option', { value: 'commands', selected: c.privacyMode === 'commands' }, 'Perintah lengkap (disamarkan)'))),
      chk('storeText', ' Simpan prompt & respons terakhir (disamarkan) — berlaku untuk event baru', c.storeText),
      chk('storeResults', ' Simpan ringkasan hasil tool untuk kaca holo (web, MCP, perintah, sub-agen; disamarkan, tanpa isi file)', c.storeResults),
      chk('readUsage', ' Baca angka pemakaian (token & perkiraan biaya) dari transkrip: hanya angkanya, tanpa isi percakapan', c.readUsage),
      chk('showFullPaths', ' Tampilkan path lengkap', c.showFullPaths),
      h('label', { class: 'row' }, 'Retensi riwayat', h('select', { name: 'retentionDays' }, [[0, 'Hanya sesi aktif'], [1, '1 hari'], [7, '7 hari'], [30, '30 hari'], [-1, 'Manual']].map(([v, l]) => h('option', { value: v, selected: c.retentionDays === v }, l)))),
      h('p', { class: 'small muted' }, 'Pola file/path yang disembunyikan (satu per baris):'),
      h('textarea', { name: 'hiddenPatterns', 'aria-label': 'Pola tersembunyi' }, c.hiddenPatterns.join('\n')),
      h('div', {}, h('button', { type: 'button', class: 'danger', onclick: clearHistory }, 'Hapus riwayat (hanya data dashboard)'))),
    h('fieldset', {}, h('legend', {}, 'Notifikasi lokal'),
      h('div', {}, h('button', { type: 'button', onclick: askNotify }, 'Izinkan notifikasi browser')),
      Object.entries({ permission: 'Waiting for Permission', input: 'Waiting for Input', error: 'Error', stale: 'Unknown / Stale', stalled: 'Possibly Stalled', disconnected: 'Source Disconnected', turnComplete: 'Turn Complete', ended: 'Ended' }).map(([k, l]) => chk(`notify.${k}`, ' ' + l, c.notify[k])),
      h('p', { class: 'small muted' }, 'Area yang dibisukan (satu per baris, sesuai nama area):'),
      h('textarea', { name: 'mutedAreas', 'aria-label': 'Area dibisukan' }, c.mutedAreas.join('\n'))),
    h('fieldset', {}, h('legend', {}, 'Tampilan 3D (bawaan saat dashboard dibuka)'),
      chk('view3d.enabled', ' Aktifkan kantor 3D', c.view3d.enabled), chk('view3d.animations', ' Animasi', c.view3d.animations),
      h('label', {}, 'Kualitas ', h('select', { name: 'view3d.quality' }, h('option', { value: 'high', selected: c.view3d.quality === 'high' }, 'Tinggi'), h('option', { value: 'low', selected: c.view3d.quality === 'low' }, 'Rendah'))),
      ...[['robotFinish', 'Robot (aksen warna) '], ['floorFinish', 'Lantai ']].map(([k, l]) => h('label', {}, l,
        h('select', { name: `view3d.${k}` }, h('option', { value: 'gloss', selected: (c.view3d[k] || 'gloss') === 'gloss' }, 'Glossy (bawaan)'), h('option', { value: 'metal', selected: c.view3d[k] === 'metal' }, 'Metalik'))))),
    h('div', { class: 'save-bar' }, h('button', { type: 'submit', class: 'primary', disabled: true }, 'Simpan'), h('span', { id: 'saved', role: 'status', class: 'muted' })),
  );
  f.dataset.ready = '1';
}
$('#settings').addEventListener('input', (e) => { if (e.target.id === 'lang') return; $('#saved').textContent = 'Ada perubahan yang belum disimpan.'; $('#settings [type=submit]').disabled = false; });
$('#settings').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const lines = (n) => String(fd.get(n) || '').split('\n').map((x) => x.trim()).filter(Boolean);
  const body = {
    roots: lines('roots').map((l) => { const [p, label, g] = l.split('|').map((x) => x.trim()); return { path: p, label, gitCommonDir: g || undefined }; }),
    idleMinutes: fd.get('idleMinutes'), stalledMinutes: fd.get('stalledMinutes'), staleMinutes: fd.get('staleMinutes'),
    testFailRepeat: fd.get('testFailRepeat'), editRepeat: fd.get('editRepeat'), waitMinutes: fd.get('waitMinutes'),
    privacyMode: fd.get('privacyMode'), storeText: fd.has('storeText'), storeResults: fd.has('storeResults'), readUsage: fd.has('readUsage'), showFullPaths: fd.has('showFullPaths'),
    retentionDays: Number(fd.get('retentionDays')), hiddenPatterns: lines('hiddenPatterns'), mutedAreas: lines('mutedAreas'),
    notify: Object.fromEntries(['permission', 'input', 'error', 'stale', 'stalled', 'disconnected', 'turnComplete', 'ended'].map((k) => [k, fd.has(`notify.${k}`)])),
    view3d: { enabled: fd.has('view3d.enabled'), animations: fd.has('view3d.animations'), quality: fd.get('view3d.quality'),
      robotFinish: fd.get('view3d.robotFinish'), floorFinish: fd.get('view3d.floorFinish') },
  };
  let r;
  try { r = await fetch('/api/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); } catch { $('#saved').textContent = 'Gagal menyimpan: server tidak bisa dihubungi.'; return; }
  if (!r.ok) { $('#saved').textContent = t('Gagal menyimpan ({0}).', r.status); return; }
  const saved = await r.json();
  state.config = saved; delete $('#settings').dataset.ready; renderSettings();
  $('#saved').textContent = body.roots.length !== saved.roots.length ? 'Tersimpan — sebagian root diabaikan karena folder tidak ditemukan.' : 'Tersimpan.';
});
async function clearHistory() {
  if (!confirm(tr('Hapus riwayat milik dashboard? File Claude Code dan Bengkelin tidak disentuh.'))) return;
  await fetch('/api/clear-history', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  toast('Riwayat dashboard dihapus.');
}

// ---------- help ----------
function renderHelp() {
  put($('#help-body'),
    h('h3', {}, 'Status'),
    h('ul', { class: 'legend' }, Object.values(STATUS).map((m) => h('li', { style: `--c:${m.color}` }, icon(m.icon),
      h('span', {}, h('b', {}, m.id), m.action ? ' — butuh tindakan' : m.attention ? ' — perlu dicek' : '', m.estimated ? ' (perkiraan)' : '')))),
    h('p', { class: 'small' }, h('b', {}, 'Butuh tindakan'), ' = Claude menunggu Anda (izin, jawaban) atau turn gagal. ', h('b', {}, 'Perlu dicek'), ' = tidak ada sinyal / terdeteksi tanpa hook / diduga macet — bisa jadi baik-baik saja. ',
      h('b', {}, '(perkiraan)'), ' = status diturunkan dari waktu sejak aktivitas terakhir, bukan dari event Claude Code.'),
    h('p', { class: 'small' }, 'Dashboard ini hanya membaca. "Salin resume" menyalin ', h('code', {}, 'claude --resume <id>'), '; "Terminal di folder" membuka terminal baru di folder sesi (bukan terminal sesi yang sedang berjalan). "✓ Dilihat" menyembunyikan peringatan sampai statusnya berubah.'),
    h('h3', {}, 'Shortcut keyboard'),
    h('dl', { class: 'keys' }, [['Ctrl K atau /', 'Cari sesi'], ['1 – 4', 'Overview · Live · History · Settings'], ['j / k', 'Sesi berikutnya / sebelumnya (buka detail)'], ['a', 'Sesi pertama yang butuh tindakan'], ['c', 'Salin claude --resume sesi terpilih'], ['?', 'Bantuan ini'], ['f', 'Kantor 3D layar penuh'], ['Esc', 'Tutup detail / dialog / layar penuh'], ['← → ↑ ↓', 'Pindah tab di grup tab']].flatMap(([k, v]) => [h('dt', {}, h('kbd', {}, k)), h('dd', {}, v)])));
}

// ---------- 3D ----------
async function ensureOffice() {
  if (!state.config.view3d.enabled) { setView('2d', '3D dinonaktifkan di Pengaturan.'); return; }
  if (office) { office.update(visibleLive(), state.config); return; }
  if (ensureOffice.busy) return;
  ensureOffice.busy = true;
  $('#anim-toggle').checked = state.config.view3d.animations && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  $('#quality').value = state.config.view3d.quality;
  $('#robot-finish').value = state.config.view3d.robotFinish || 'gloss'; $('#floor-finish').value = state.config.view3d.floorFinish || 'gloss';
  try {
    const { mountOffice } = await import('./office3d.js');
    office = await mountOffice($('#office'), {
      onSelect: (id, tag) => (id ? openDetail(id, { holo: true, agent: tag }) : openRobot(tag)), // no id: a robot off duty
      onFail: (why) => { office = null; setView('2d', t('3D tidak tersedia ({0}).', why)); },
      onMessage: (m) => { if (/^FPS/.test(m)) { toast(m); $('#office-msg').textContent = ''; } else $('#office-msg').textContent = m; },
      // the team's session is picked in the sidebar card (#ws-team-sel); the toolbar's own "Tim" menu did the same thing
      // and was removed (owner, 2026-10-17: the toolbar covered the office)
      onQuality: (q) => { $('#quality').value = q; },
      quality: $('#quality').value, animations: $('#anim-toggle').checked,
      robotFinish: $('#robot-finish').value, floorFinish: $('#floor-finish').value,
    });
    office?.update(visibleLive(), state.config);
    if (teamPin) office?.setSession(teamPin);
    if (pendingPop) { const k = pendingPop; pendingPop = null; setTimeout(() => office?.pop(k), 300); }
    if (pendingFocus) { const w = pendingFocus; pendingFocus = null; setTimeout(() => office?.focusAgent(w), 300); }
    fitOffice();
    if (selected) office?.select(selected);
  } catch (err) {
    office = null; setView('2d', t('3D gagal dimuat ({0}).', err.message));
  } finally { ensureOffice.busy = false; }
}
// the right column floats over the scene on wide screens; keep the office centred in what stays visible
function fitOffice() { const side = $('.side'); office?.setInset(getComputedStyle(side).position === 'absolute' && !side.classList.contains('is-hidden') && !$('.queue').classList.contains('quiet') ? side.offsetWidth + 16 : 0); } // the quiet pill only takes the top corner
// the right column can be hidden (remembered per browser); a glass pill with the queue count brings it back
function setSide(hidden) {
  store.set('bm.side', hidden);
  $('.side').classList.toggle('is-hidden', hidden); $('.side').inert = hidden; $('#side-show').hidden = !hidden; // hidden = out of the Tab order too
  fitOffice();
}
addEventListener('resize', fitOffice);
// the sidebar footer starts on the dock's top line (owner, 2026-10-17: "sejajarkan saja ini digaris yang sama"); on
// pages without the dock it just sits at the bottom
function alignFoot() {
  const foot = $('.ex-foot'), dock = $('.dock'), ex = $('.explorer');
  const on = dock && dock.offsetParent && innerWidth > 900;
  foot.style.minHeight = on ? `${Math.max(0, Math.round(ex.getBoundingClientRect().bottom - dock.getBoundingClientRect().top))}px` : '';
}
new ResizeObserver(alignFoot).observe($('#main'));
addEventListener('resize', alignFoot);
// the 3D office on the whole screen (owner, 2026-10-19: "aku ingin 3d office punya fitur fullscreen"): the page goes
// fullscreen and the office covers it - the robot panel and dialogs live outside the office and still show over it
function isFull() { return document.body.classList.contains('office-full'); }
function officeFull(on) {
  if (on) {
    if (page !== 'overview') setPage('overview');
    if (view !== '3d') setView('3d');
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {}); // refused: the window-sized office still works
  } else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  document.body.classList.toggle('office-full', on);
  const b = $('#office-full'); b.setAttribute('aria-pressed', String(on));
  b.title = on ? tr('Keluar layar penuh (F / Esc)') : tr('Layar penuh (F)'); b.setAttribute('aria-label', on ? tr('Keluar layar penuh') : tr('Layar penuh'));
  b.replaceChildren(icon(on ? 'minimize' : 'maximize'));
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && isFull()) officeFull(false); }); // Esc of the browser itself
function setView(v, msg) { // msg: why the office is off (renderOfficeOff shows it)
  if (v !== '3d' && isFull()) officeFull(false);
  view = v; if (msg) { offMsg = msg; $('#office-msg').textContent = msg; }
  renderPage();
}

// ---------- keyboard ----------
const typing = (e) => e.target.closest?.('input, textarea, select, [contenteditable]');
function step(dir) {
  const list = page === 'history' ? [...document.querySelectorAll('#history-list tbody tr')].map((r) => r.dataset.sid) : page === 'live' ? [...document.querySelectorAll('#live-list tbody tr')].map((r) => r.dataset.sid) : visibleLive().map((s) => s.id);
  if (!list.length) return;
  const i = list.indexOf(selected);
  openDetail(list[i < 0 ? (dir > 0 ? 0 : list.length - 1) : (i + dir + list.length) % list.length], { focus: false });
}
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#q').focus(); return; }
  if (e.key === 'Escape' && !$('#drawer').hidden && !document.querySelector('dialog[open]')) { closeDetail(); return; }
  if (e.key === 'Escape' && isFull() && !document.querySelector('dialog[open]')) { officeFull(false); return; }
  if (e.ctrlKey || e.metaKey || e.altKey || typing(e) || document.querySelector('dialog[open]') || !state) return;
  const k = e.key;
  if (k === '/') { e.preventDefault(); $('#q').focus(); }
  else if ('1234'.includes(k) && k.length === 1) setPage(['overview', 'live', 'history', 'settings'][+k - 1]);
  else if (k === 'j' || k === 'k') step(k === 'j' ? 1 : -1);
  else if (k === 'a') { const s = state.sessions.find(needsAction); if (s) openDetail(s.id); else toast('Tidak ada sesi yang butuh tindakan.'); }
  else if (k === 'c' && selected) copyResume(selected);
  else if (k === '?') { renderHelp(); $('#help-dialog').showModal(); }
  else if (k === 'f') officeFull(!isFull());
});
// arrow keys move between tabs of any tablist (rail, dock, drawer)
document.addEventListener('keydown', (e) => {
  const tab = e.target.closest?.('[role="tab"], [role="radio"]'); if (!tab || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
  const tabs = [...tab.closest('[role="tablist"], [role="radiogroup"]').querySelectorAll('[role="tab"], [role="radio"]')];
  const next = tabs[(tabs.indexOf(tab) + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1) + tabs.length) % tabs.length];
  e.preventDefault(); next.focus(); next.click();
});

// ---------- wiring ----------
document.querySelectorAll('[data-page]').forEach((b) => b.addEventListener('click', () => setPage(b.dataset.page)));
document.querySelectorAll('[data-btab]').forEach((b) => b.addEventListener('click', () => { btab = b.dataset.btab; renderDock(); writeHash(); }));
$('#dock-agent').addEventListener('change', (e) => { dockAgent = e.target.value; dockSelKey = ''; renderDock(); });
$('#dock-term').addEventListener('click', () => { const tm = dockTeam(); if (tm) openTarget(tm.id, 'terminal'); });
$('#dock-clear').addEventListener('click', () => { dockCleared = Date.now(); renderDock(); });
// a session search: typed on a page that lists no sessions, it takes you to Alur kerja (owner, 2026-10-19)
const Q_PAGES = ['overview', 'live', 'history'];
$('#q').addEventListener('input', (e) => { filters.q = e.target.value; if (filters.q && !Q_PAGES.includes(page)) setPage('live'); else renderPage(); });
$('#notify-btn').addEventListener('click', askNotify);
$('#help-btn').addEventListener('click', () => { renderHelp(); $('#help-dialog').showModal(); });
document.querySelectorAll('[data-dtab]').forEach((b) => b.addEventListener('click', () => { detailTab = b.dataset.dtab; renderDetail(); writeHash(); }));
$('#d-close').addEventListener('click', closeDetail);
$('#d-copy').addEventListener('click', () => selected && copyResume(selected));
$('#d-ack').addEventListener('click', () => detail && setAck(detail, !isAcked(detail)));
$('#d-term').addEventListener('click', () => openTarget(selected, 'terminal'));
$('#d-folder').addEventListener('click', () => openTarget(selected, 'folder'));
$('#d-raw').addEventListener('click', async () => {
  if (!confirm(tr('Raw event mungkin berisi data sensitif. Tampilkan?'))) return;
  const r = await fetch(`/api/session/${selected}/raw`);
  $('#raw-body').textContent = JSON.stringify(await r.json(), null, 2);
  $('#raw-dialog').showModal();
});
$('#cam-reset').addEventListener('click', () => office?.reset());
$('#office-full').addEventListener('click', () => officeFull(!isFull()));
$('#cam-focus').addEventListener('click', () => selected && office?.focus(selected));
$('#team-line').addEventListener('click', (e) => { const on = e.currentTarget.getAttribute('aria-pressed') !== 'true'; e.currentTarget.setAttribute('aria-pressed', String(on)); office?.setTeam(on); });
$('#anim-toggle').addEventListener('change', (e) => office?.setAnimations(e.target.checked));
$('#quality').addEventListener('change', (e) => office?.setQuality(e.target.value));
$('#robot-finish').addEventListener('change', (e) => office?.setFinish('robot', e.target.value));
$('#floor-finish').addEventListener('change', (e) => office?.setFinish('floor', e.target.value));
// look settings (quality, robot, floor) in a small menu over the toolbar, closed by a click elsewhere or Esc
const lookMenu = (open) => { $('#look-menu').hidden = !open; $('#look-btn').setAttribute('aria-expanded', open); };
$('#look-btn').addEventListener('click', (e) => { e.stopPropagation(); lookMenu($('#look-menu').hidden); });
$('#look-menu').addEventListener('click', (e) => e.stopPropagation());
document.addEventListener('click', () => lookMenu(false));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') lookMenu(false); });
$('#ws-team-sel').addEventListener('change', (e) => setTeam(e.target.value));
$('#core-card').addEventListener('click', () => $('#health-panel').showModal());
// the CEO's photo at the foot of the rail (owner, 2026-10-17: "agen utamanya adalah ceo, jadi kamu taruh foto ceo
// disini, sama seperti sams"; ceo.png rendered from Gold Team in office.blend): shows Gold in the 3D office
$('#ceo-card').addEventListener('click', () => focus3d('Gold_Team'));
document.querySelectorAll('[data-ltab]').forEach((b) => b.addEventListener('click', () => { ltab = b.dataset.ltab; renderLogs(); }));
$('#logs-sess').addEventListener('change', (e) => { lsess = e.target.value; renderLogs(); });
$('#logs-q').addEventListener('input', (e) => { lq = e.target.value; renderLogs(); });
for (const el of document.querySelectorAll('[data-i]')) el.replaceWith(icon(el.dataset.i));
$('#side-hide').addEventListener('click', () => setSide(true));
$('#side-show').addEventListener('click', () => setSide(false));
setSide(store.get('bm.side', false));
function setBar(hidden) { store.set('bm.bar', hidden); $('.office-bar').classList.toggle('is-hidden', hidden); $('.office-bar').inert = hidden; $('#bar-show').hidden = !hidden; }
$('#bar-hide').addEventListener('click', () => setBar(true));
$('#bar-show').addEventListener('click', () => setBar(false));
setBar(store.get('bm.bar', false));
$('#core-txt').textContent = tr('Menghubungkan…');
put($('#tree'), h('div', { class: 'none' }, 'Menghubungkan ke server…'));
put($('#overview-list'), h('div', { class: 'empty' }, icon('loader'), 'Memuat sesi…'));
const tick = () => { if (state && !document.hidden && ['overview', 'agents', 'logs', 'whiteboard', 'kanban', 'design'].includes(page)) { loadDock(); renderQueue(); } };
setInterval(tick, 15e3);
// a hidden tab skipped renders and feeds (onState, tick): back in view it catches up at once
document.addEventListener('visibilitychange', () => { if (!document.hidden && state) { lastKey = ''; onState(); tick(); } });
connect();
