/**
 * Live-hazard freshness — presentation helper for the Live hazard card.
 * The card must only interrupt for hazards reported AFTER the rider went
 * live (prototype: the alert "rolls in" mid-ride), never for clusters
 * that already existed when the ride started.
 */

export function hlcPhysicalMs(hlc: string | undefined): number | null {
  if (!hlc) return null;
  const physical = Number(hlc.split(':')[0]);
  return Number.isFinite(physical) && physical > 0 ? physical : null;
}

/** True when the cluster was created at/after the live-session start. */
export function isLiveHazard(createdAtHlc: string | undefined, liveSinceMs: number): boolean {
  const physical = hlcPhysicalMs(createdAtHlc);
  // Unparseable timestamps fail open — live subscription data still surfaces.
  if (physical == null) return true;
  return physical >= liveSinceMs;
}
