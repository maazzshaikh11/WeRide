/**
 * The live map must not be fed faster than it can draw: the marker source is
 * refreshed at a fixed rate even when rider positions arrive faster.
 */
import React from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { useThrottledValue } from '../src/hooks/useThrottledValue';

describe('useThrottledValue', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('passes the first value straight through', () => {
    let seen: number | null = null;
    function Probe({ value }: { value: number }) {
      seen = useThrottledValue(value, 250);
      return null;
    }
    act(() => { create(<Probe value={1} />); });
    expect(seen).toBe(1);
  });

  it('holds a fast stream at the interval and then catches up with the latest value', () => {
    const seen: number[] = [];
    let setValue: (v: number) => void = () => {};
    function Probe() {
      const [v, setV] = React.useState(1);
      setValue = setV;
      const out = useThrottledValue(v, 250);
      seen.push(out);
      return null;
    }
    act(() => { create(<Probe />); });
    // Five updates in 100 ms: the drawn value must not change yet.
    act(() => {
      setValue(2); setValue(3); setValue(4); setValue(5); setValue(6);
      jest.advanceTimersByTime(100);
    });
    expect(seen[seen.length - 1]).toBe(1);
    // After the interval it jumps to the newest value (not to an intermediate one).
    act(() => { jest.advanceTimersByTime(200); });
    expect(seen[seen.length - 1]).toBe(6);
  });

  it('keeps feeding at the interval while the stream continues', () => {
    const seen: number[] = [];
    let setValue: (v: number) => void = () => {};
    function Probe() {
      const [v, setV] = React.useState(1);
      setValue = setV;
      const out = useThrottledValue(v, 250);
      seen.push(out);
      return null;
    }
    act(() => { create(<Probe />); });
    act(() => { jest.advanceTimersByTime(300); setValue(2); });
    act(() => { jest.advanceTimersByTime(300); });
    expect(seen[seen.length - 1]).toBe(2);
  });
});
