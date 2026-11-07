/** E — diagnostics MVP: bounded copy, effective flags, Safe Mode, mock notice. */
import React from 'react';
import { act, create } from 'react-test-renderer';
import DiagnosticsScreen from '../src/screens/map/DiagnosticsScreen';
import {
  MAX_DIAG_BYTES,
  bump,
  diagnosticsText,
  effectiveFlags,
  noteMockLocation,
  recordError,
} from '../src/services/mapDiagnostics';
import { flag, setSafeMode } from '../src/config/mapFlags';

describe('diagnostics (E)', () => {
  afterEach(() => {
    setSafeMode(false);
  });

  it('caps the copy at 8 KB even with 50 huge errors, and keeps the newest', () => {
    for (let i = 0; i < 50; i += 1) recordError('overlay', `${i}:` + 'x'.repeat(400));
    const text = diagnosticsText(new Date('2026-01-01T00:00:00Z'));
    const bytes = new TextEncoder().encode(text).length;
    expect(bytes).toBeLessThanOrEqual(MAX_DIAG_BYTES);
    expect(text).toContain('49:'); // the newest error survives the trim
  });

  it('lists every flag with its effective value, and Safe Mode turns the post-M1 ones off', () => {
    const on = effectiveFlags();
    expect(on['camera.controller']).toBe(true);
    expect(on['tracking.holdFix']).toBe(true);
    setSafeMode(true);
    const safe = effectiveFlags();
    expect(safe['tracking.holdFix']).toBe(false);
    expect(safe['tracking.realDt']).toBe(false);
    expect(safe['camera.controller']).toBe(true); // M1 behaviour stays
    expect(flag('tracking.headingQ4')).toBe(false);
  });

  it('renders the screen, the counter and the mock-location notice', () => {
    bump('fixes.accepted');
    noteMockLocation();
    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(React.createElement(DiagnosticsScreen));
    });
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('Safe Mode');
    expect(json).toContain('fixes.accepted');
    expect(json).toContain('Mock location detected');
    expect(json).toContain('Copy diagnostics');
  });
});
