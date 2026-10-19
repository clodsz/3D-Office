// The owner's team: robot = role (name - its colour alone, owner 2026-10-18: 'cukup pakai nama warnanya saja'; the two
// greens are Lime (Green_Chart, #84cc16) and Green (Green_Gear) -, role, accent, keywords that match a sub-agent's description to it). Kept
// free of three.js so the server (reports) and the 2D pages share it with the 3D office (cluster.js re-exports it).
export const ROLES = {
  Purple_Card: { name: 'Purple', role: 'Payment & Subscription', icon: 'card', family: 'compare', accent: '#8b5cf6',
    kw: /billing|payment|subscri|entitle|purchase|nitro|plus\b|trial|play.?billing|kasir|bayar|langganan|tagihan|keuangan|invoice|qris|midtrans|xendit/ },
  Green_Chart: { name: 'Lime', role: 'Growth & ASO', icon: 'chart', family: 'gather', accent: '#84cc16',
    kw: /growth|aso|store.?listing|keyword|play.?store|marketing|conversion|retention|review|pertumbuhan|pemasaran|ulasan|laporan|analiti|metri[ck]/ },
  Green_Gear: { name: 'Green', role: 'Operations & Release', icon: 'package', family: 'parallel', accent: '#22a06b',
    kw: /release|scripts\/|ci\/|deploy|rollout|gradle|apk|aab|version(code|name)|signing|pipeline|backup|ops\b|rilis|knowledge.?graph|graphify/ },
  Cyan_Code: { name: 'Cyan', role: 'Frontend', icon: 'code', family: 'patch', accent: '#0fb5c9',
    kw: /frontend|\bui\/|\bui\b|compose|screen|viewmodel|layout|component|\.kt\b.*ui|onboarding|tampilan|layar|halaman|navigasi|pengaturan|desain|design|ikon|icon|launcher|drawable/ },
  Red_Shield: { name: 'Red', role: 'QA & Security', icon: 'shield', family: 'verify', accent: '#e5484d',
    kw: /\bqa\b|security|src\/test|test|audit|rls|idor|vulnerab|regression|pengujian|\buji\b|keamanan|verifikasi/ },
  Orange_Database: { name: 'Orange', role: 'Backend & Data', icon: 'database', family: 'trace', accent: '#f08a24',
    kw: /backend|data\/|database|migration|supabase|room|sqlite|sync|repository|ledger|\.sql\b|kontrak|lintas.?modul|skema|schema|\bapi\b|work.?order|sinkron/ },
  Pink_Headset: { name: 'Pink', role: 'Customer Support', icon: 'headset', family: 'inspect', accent: '#e0559a',
    kw: /support|feedback|faq|help|ticket|complain|keluhan|bug.?report|onboarding.?guide|dukungan|bantuan|pelanggan|notifikasi/ },
  Gold_Team: { name: 'Gold', role: 'CEO', icon: 'crown', family: 'handoff', accent: '#d4a017',
    kw: /\bceo\b|lead|roadmap|priorit|prd|ui_ux_spec|scope|approval|orchestr/ },
};
export const roleOf = (tag) => ROLES[tag];
// A sub-session the CEO started: the app opens its first prompt with "Background (from the session that started this
// one)" and the CEO's brief carries "[bengkelin-role: Cyan_Code | ceo: <its CLAUDE_CODE_SESSION_ID>]" (hooks get no
// parent id, checked 2026-10-18). → { role, parent } or null; only a known non-CEO role and a UUID pass.
export function childMark(prompt) {
  if (!/^\s*Background \(from the session that started this one\)/.test(prompt || '')) return null;
  const m = prompt.match(/\[bengkelin-role:\s*(\w+)\s*\|\s*ceo:\s*([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s*\]/i);
  return m && ROLES[m[1]] && m[1] !== 'Gold_Team' ? { role: m[1], parent: m[2].toLowerCase() } : null;
}
// how well a session fits a robot's role: its words (title - for a sub-agent its description -, agent type, area,
// branch, paths, commands, sub-agent types). Indonesian words too: Bengkelin's main agent describes its sub-agents in
// Indonesian ("Digest UI_UX_SPEC Bagian 9 Langganan" → Payment & Subscription).
export function roleScore(tag, s, d) {
  const r = ROLES[tag]; if (!r || !s) return 0;
  const words = [s.title, s.agentType, s.area, s.branch, s.cwd, s.lastTool?.file, s.lastTool?.cmd,
    ...(d?.tools || []).slice(0, 40).flatMap((t) => [t.file, t.cmd, t.agent])].filter(Boolean).join(' ').toLowerCase();
  return (words.match(new RegExp(r.kw.source, 'g')) || []).length;
}
// a robot for each new sub-agent (`subs` in priority order): the strongest role matches first - one by one in order, a
// weak match ("Work Order") took Orange before the strong one ("Kontrak lintas modul") came - then the rest take the
// free robots in order. scoreOf(tag, sub) → roleScore.
export function pairRoles(subs, free, scoreOf) {
  const out = new Map(), left = new Set(free), pairs = [];
  for (const a of subs) for (const t of free) pairs.push([scoreOf(t, a), a, t]);
  pairs.sort((p, q) => q[0] - p[0]); // stable: ties keep the subs' order, then the robots'
  for (const [sc, a, t] of pairs) if (sc > 0 && !out.has(a.id) && left.has(t)) { out.set(a.id, t); left.delete(t); }
  for (const a of subs) if (!out.has(a.id) && left.size) { const t = left.values().next().value; out.set(a.id, t); left.delete(t); }
  return out;
}
