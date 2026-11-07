/** E — diagnostics MVP: bounded copy, effective flags, Safe Mode, mock notice. */
import React from 'react';
import { act, create } from 'react-test-renderer';
import DiagnosticsScreen from '../src/screens/map/DiagnosticsScreen';
import {
  MAX_DIAG_BYTES,
  bump,
  diagnosticsText,
  effectiveFlags,
  noteFix,
  noteMockLocation,
  noteTick,
  recordError,
} from '../src/services/mapDiagnostics';
import { flag, setFlagOverride, setSafeMode } from '../src/config/mapFlags';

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

  it('per-flag overrides apply, persist in the effective table, and Safe Mode still wins', () => {
    expect(effectiveFlags()['search.savedPlaces']).toBe(false);
    setFlagOverride('search.savedPlaces', true);
    expect(effectiveFlags()['search.savedPlaces']).toBe(true);
    expect(flag('search.savedPlaces')).toBe(true);
    setSafeMode(true);
    expect(flag('search.savedPlaces')).toBe(false); // Safe Mode overrides the switch
    setSafeMode(false);
    expect(flag('search.savedPlaces')).toBe(true);
    setFlagOverride('search.savedPlaces', false);
  });

  it('includes a last-ride summary (accuracy, intervals, spoof, gpsWeak, held share) in the copy', () => {
    noteFix(5, false, false);
    noteFix(9, true, false);
    noteFix(7, false, true);
    noteTick(false);
    noteTick(true);
    const text = diagnosticsText();
    expect(text).toContain('last ride:');
    expect(text).toMatch(/accuracy p50\/p95=/);
    expect(text).toMatch(/fix interval p50\/p95=/);
    expect(text).toContain('spoofFlags=1');
    expect(text).toContain('heldTicks=50%');
  });

  it('B6: every new control carries an accessibility label and state', () => {
    let tree!: ReturnType<typeof create>;
    act(() => { tree = create(React.createElement(DiagnosticsScreen)); });
    const byTestID = (id: string) => tree.root.findAll((n) => n.props?.testID === id)[0];
    const safe = byTestID('safe-mode-switch');
    expect(safe.props.accessibilityLabel).toContain('Safe Mode');
    expect(safe.props.accessibilityRole).toBe('switch');
    const flag = byTestID('flag-nav.pipeline');
    expect(flag.props.accessibilityLabel).toBe('nav.pipeline flag');
    expect(flag.props.accessibilityState).toMatchObject({ checked: expect.any(Boolean) });
    expect(byTestID('copy-diagnostics').props.accessibilityLabel).toBeTruthy();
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
