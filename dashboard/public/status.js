// Single source of truth for status meaning, shared by server, 2D and 3D (FR-18).
// priority: lower = more urgent (Overview ordering §12.2). estimated = time-inferred (label "perkiraan").
// action = the owner must do something (answer, approve, fix); other attention statuses only need a look.
// icon = a name from public/icons.js.
export const STATUS = {
  permission: { label: 'Waiting for Permission', id: 'Menunggu izin', icon: 'alert', color: '#f59e0b', attention: true, action: true, priority: 0 },
  input: { label: 'Waiting for Input', id: 'Menunggu jawaban', icon: 'question', color: '#3b82f6', attention: true, action: true, priority: 0 },
  error: { label: 'Error', id: 'Error', icon: 'error', color: '#ef4444', attention: true, action: true, priority: 0 },
  stalled: { label: 'Possibly Stalled', id: 'Diduga macet', icon: 'pause', color: '#f59e0b', attention: true, priority: 1, estimated: true },
  stale: { label: 'Unknown / Stale', id: 'Tidak ada sinyal', icon: 'dashed', color: '#94a3b8', attention: true, priority: 1, estimated: true },
  unknown: { label: 'Unknown', id: 'Sumber data terputus', icon: 'unplug', color: '#94a3b8', attention: true, priority: 1 },
  // a session found from its transcript that sends no hook events: listed, but nothing to check (owner, 2026-10-19:
  // they swelled "N perlu dicek" with the owner's own Claude Code sessions)
  detected: { label: 'Unknown', id: 'Terdeteksi, tanpa hook', icon: 'scan', color: '#94a3b8', attention: false, priority: 1 },
  running: { label: 'Running', id: 'Berjalan', icon: 'play', color: '#22c55e', attention: false, priority: 2 },
  starting: { label: 'Starting', id: 'Memulai', icon: 'loader', color: '#22c55e', attention: false, priority: 2 },
  background: { label: 'Waiting Background', id: 'Tugas latar berjalan', icon: 'layers', color: '#14b8a6', attention: false, priority: 2 },
  idle: { label: 'Idle', id: 'Idle', icon: 'moon', color: '#64748b', attention: false, priority: 3, estimated: true },
  complete: { label: 'Turn Complete', id: 'Turn selesai', icon: 'done', color: '#8b8f96', attention: false, priority: 4 },
  ended: { label: 'Ended', id: 'Sesi berakhir', icon: 'stop', color: '#525252', attention: false, priority: 5 },
};

export const TOOL_STATUS = ['pending', 'running', 'succeeded', 'failed', 'denied', 'cancelled', 'unknown'];
