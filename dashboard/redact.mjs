// Masks secrets before anything is stored or displayed. Order matters: specific token shapes first.
const RULES = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[PRIVATE KEY]'],
  [/\b(sk-ant-[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9_-]{16,}|(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{8,})/g, '[REDACTED]'],
  // the payment gateways Bengkelin uses (QRIS): Midtrans server/client keys, Xendit keys
  [/\b(?:SB-)?Mid-(?:server|client)-[A-Za-z0-9_-]{8,}/g, '[REDACTED]'],
  [/\bxnd_(?:development|production|public_development|public_production)_[A-Za-z0-9]{8,}/g, '[REDACTED]'],
  [/\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, '[REDACTED]'],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, '[REDACTED]'],
  [/\bglpat-[A-Za-z0-9_-]{16,}\b/g, '[REDACTED]'],
  [/\b(AKIA|ASIA)[A-Z0-9]{16}\b/g, '[REDACTED]'],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g, '[REDACTED]'],
  [/\bAIza[0-9A-Za-z_-]{30,}\b/g, '[REDACTED]'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[JWT]'],
  [/(\bBearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1[REDACTED]'],
  [/(\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:)[^\s@/]+@/gi, '$1[REDACTED]@'],
  // KEY=value / KEY: value where the name looks secret
  [/\b([A-Za-z0-9_.-]*(?:secret|token|pass(?:w(?:or)?d)?(?![a-z])|pwd|api[_-]?key|access[_-]?key|private[_-]?key|server[_-]?key|credential|auth)[A-Za-z0-9_.-]*)(\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s&;|]+)/gi, '$1$2[REDACTED]'],
  // --password x, -p x style flags; curl -u user:pass / -u key: (basic auth; only with a colon, so `git push -u origin` stays)
  [/(--?(?:password|passwd|pass|token|secret|api-key|apikey|key|auth)(?:\s+|=))("[^"]*"|'[^']*'|\S+)/gi, '$1[REDACTED]'],
  [/(\s(?:-u|--user)\s+)("[^"]*:[^"]*"|'[^']*:[^']*'|[^\s:]+:\S*)/g, '$1[REDACTED]'],
  [/(\s-p)(\S{4,})/g, '$1[REDACTED]'],
];

export function redact(text) {
  if (text == null) return text;
  let s = String(text);
  for (const [re, rep] of RULES) s = s.replace(re, rep);
  return s;
}

export const truncate = (s, n = 160) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s);

// glob → regex for hidden path patterns ("*.pem", "**/secrets/**", ".env")
export function globToRegex(glob) {
  const g = glob.replaceAll('\\', '/');
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*' && g[i + 1] === '*') { re += '.*'; i++; if (g[i + 1] === '/') i++; }
    else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]]/g, '\\$&');
  }
  return new RegExp(g.includes('/') ? `(^|/)${re}$` : `(^|/)${re}$`, 'i');
}

const globs = new Map(); // pattern → regex, compiled once (isHiddenPath runs for every path the server shows)
export function isHiddenPath(p, patterns) {
  if (!p) return false;
  const s = String(p).replaceAll('\\', '/');
  return patterns.some((pat) => (globs.get(pat) || globs.set(pat, globToRegex(pat)).get(pat)).test(s));
}

// a hidden path inside free text - a command (`cat .env`), an error (`open 'C:\b\secrets\db.json'`), a message - masked
// the way a file field is, since only `file` goes through the server's displayPath
export function maskHidden(text, patterns) {
  if (!text || !patterns?.length) return text;
  return String(text).replace(/[^\s'"`<>|;,()=]+/g, (tok) => (isHiddenPath(tok.replace(/[:.]+$/, ''), patterns) ? '[disembunyikan]' : tok));
}
