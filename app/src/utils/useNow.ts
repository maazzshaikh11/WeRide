import { useEffect, useState } from 'react';

/** Re-renders on a timer so "IN 49 MIN", ride pills and header clocks stay true on long-lived tab screens. */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
