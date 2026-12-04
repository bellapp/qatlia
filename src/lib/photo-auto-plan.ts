/**
 * The plan computed on its own once the photo of a cut list is read (owner's
 * request 2026-12-04): « photo → plan » without pressing « Calculer ».
 *
 * It starts only when:
 * - every photo of the batch was read (a failed one leaves the list
 *   incomplete, and a plan of half the pieces would mislead);
 * - at least one was read;
 * - the pass the reading left still covers the calculation, so this run never
 *   spends a credit the artisan did not choose to spend;
 * - no calculation is already running.
 */
export interface PhotoPlanInput {
  readCount: number;
  allRead: boolean;
  hasAnalysisPass: boolean;
  optimizing: boolean;
}

export function shouldPlanAfterPhoto({ readCount, allRead, hasAnalysisPass, optimizing }: PhotoPlanInput): boolean {
  return readCount > 0 && allRead && hasAnalysisPass && !optimizing;
}
