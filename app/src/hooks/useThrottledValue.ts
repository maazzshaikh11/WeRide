/**
 * A value that only refreshes every `intervalMs`.
 *
 * The live map is fed rider positions as they arrive (one update per rider per
 * second). Rebuilding the marker GeoJSON on every one of them makes the map
 * stutter while riding. The map does not need four updates a second to look
 * smooth — the camera moves natively — so the source is fed at a fixed rate.
 */
import { useEffect, useRef, useState } from 'react';

export function useThrottledValue<T>(value: T, intervalMs = 250): T {
  const [out, setOut] = useState(value);
  const lastAt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(value);
  latest.current = value;

  useEffect(() => {
    const flush = () => {
      timer.current = null;
      lastAt.current = Date.now();
      setOut(latest.current);
    };
    const elapsed = Date.now() - lastAt.current;
    if (elapsed >= intervalMs) {
      flush();
      return;
    }
    // One pending timer, not one per change: a fast stream must not starve it.
    if (timer.current == null) timer.current = setTimeout(flush, intervalMs - elapsed);
  }, [value, intervalMs]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return out;
}
