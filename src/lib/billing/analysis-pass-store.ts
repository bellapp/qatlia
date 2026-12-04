/**
 * Browser-side keeping of the analysis pass (see analysis-pass.ts), so that a
 * page reload inside the window does not charge a re-optimization again.
 *
 * The pass is opaque here: only the server can tell whether it is still valid,
 * and an invalid one just means the next run is charged. Storage can be
 * unavailable (private mode, blocked site data), so every access is guarded.
 */

const STORAGE_KEY = 'qatlia-analysis-pass';

export function readAnalysisPass(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

/**
 * True while the pass still covers a run for at least `marginMs`, read from
 * the expiry written in it (`<userId>.<expiresAt>.<signature>`). Only the
 * server can tell whether it is genuine; this tells a run started on the
 * artisan's behalf (the plan after a photo) that it would not be charged.
 * Any other shape counts as no pass.
 */
export function analysisPassStillOpen(pass: unknown, now: number, marginMs = 2 * 60 * 1000): boolean {
  if (typeof pass !== 'string') return false;
  const parts = pass.split('.');
  if (parts.length !== 3) return false;
  const expiresAt = Number(parts[1]);
  return Number.isSafeInteger(expiresAt) && expiresAt - now > marginMs;
}

export function storeAnalysisPass(pass: unknown): void {
  if (typeof pass !== 'string' || pass === '') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, pass);
  } catch {
    // Without storage the pass only lives until the next charged run.
  }
}
