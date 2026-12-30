// Compare each audit, including zero-weight / hidden rules. Scores are rounded and
// an additional failing element often leaves the score completely unchanged.
export function evaluateLighthouse(lhr, auditRefs, baseline = {}) {
  if (lhr.runtimeError) throw Error(lhr.runtimeError.message);
  const counts = {};
  const regressions = [];
  let passed = 0, manual = 0, notApplicable = 0;
  for (const { id } of auditRefs) {
    const audit = lhr.audits[id];
    if (audit?.scoreDisplayMode === 'manual') { manual++; continue; }
    if (audit?.scoreDisplayMode === 'notApplicable') { notApplicable++; continue; }
    if (!Number.isFinite(audit?.score) || audit.scoreDisplayMode === 'error') {
      throw Error(id + ' missing or errored. ' + (audit?.errorMessage ?? ''));
    }
    if (audit.score === 1) { passed++; continue; }
    const count = audit.details?.items?.length || 1;
    const previous = baseline[id] ?? 0;
    counts[id] = count;
    if (count > previous) regressions.push(id + ' (' + previous + ' → ' + count + ')');
  }
  return { counts, regressions, passed, manual, notApplicable };
}
