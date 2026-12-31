// Nothing here may suggest a resume after a fault or possible damage. The official texts of the printer sometimes do, so they pass through this.
export const LOOK = 'Look first: loose parts, broken supports, the head cover, plastic on the nozzle. A resume after damage once made a real failure worse.';
const GO_ON = /\b(resum\w*|continu\w*|retry\w*|try again|proceed\w*|carry on|go on|restart(?:ing)? the print\w*)\b/i, FORBIDS = /\b(never|do not|don't|must not)\s+(resume|continue|retry|proceed)\b/i;
export function withoutResume(text) {
  if (typeof text !== 'string') return null;
  const kept = text.split(/(?<=[.!?;])\s+|\n+/).filter(s => FORBIDS.test(s) || !GO_ON.test(s)).join(' ').trim();
  return kept || null;
}
export const problem = p => ({ ...p, message: withoutResume(p.message) ?? `The printer reports ${p.code ?? 'a problem'}.`, action: withoutResume(p.action), look: LOOK });
// A recorded event keeps its words, except when they are the printer's own advice.
export const event = e => (e.kind === 'problem' ? { ...e, message: withoutResume(e.message) ?? `The printer reported ${e.code ?? 'a problem'}.` } : e);
