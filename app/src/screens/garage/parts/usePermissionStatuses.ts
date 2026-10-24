/**
 * Live OS permission statuses for Me > Permissions. Re-reads on mount, when the app returns to the foreground
 * (after the rider changed something in system settings) and on demand.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { PermKind, PermStatus, getPermissionStatus, hasAlwaysLocation } from '../../../services/permissionsService';

export const PERM_KINDS: readonly PermKind[] = ['location', 'notifications', 'microphone'];
export type PermStatuses = Partial<Record<PermKind, PermStatus>>;

export default function usePermissionStatuses(
  active = true,
): { statuses: PermStatuses; loaded: boolean; backgroundGranted: boolean | null; refresh: () => Promise<void> } {
  const [statuses, setStatuses] = useState<PermStatuses>({});
  const [loaded, setLoaded] = useState(false);
  // "Allow all the time" — without it the rider cannot be tracked with the
  // screen off, so it is worth showing as its own row.
  const [backgroundGranted, setBackgroundGranted] = useState<boolean | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    const entries = await Promise.all(
      PERM_KINDS.map(async (k) => {
        try {
          return [k, await getPermissionStatus(k)] as const;
        } catch {
          return [k, 'undetermined'] as const;
        }
      }),
    );
    if (!alive.current) return;
    setStatuses(Object.fromEntries(entries) as PermStatuses);
    try {
      setBackgroundGranted(await hasAlwaysLocation());
    } catch {
      setBackgroundGranted(null);
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!active) return undefined;
    refresh();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') refresh();
    });
    return () => sub.remove();
  }, [active, refresh]);

  return { statuses, loaded, backgroundGranted, refresh };
}
