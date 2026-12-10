import type { QueuedOperation } from '@hazard/crdt/localQueue';

/** Recover only this signed-in rider's unsent SOS groups after a process restart. */
export function pendingSosGroups(queue: QueuedOperation[], uid: string, activeGroup: string | null): string[] {
  const groups = new Set<string>();
  if (activeGroup) groups.add(activeGroup);
  for (const op of queue) {
    if (op.type !== 'sos_event') continue;
    const sos = op.data as { rider_id?: string; group_id?: string };
    if (sos.rider_id === uid && sos.group_id) groups.add(sos.group_id);
  }
  return Array.from(groups);
}
