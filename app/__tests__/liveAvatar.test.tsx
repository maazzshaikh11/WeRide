/**
 * The rider's own marker is a navigator: an arrow that points where the rider
 * is going (the old "YOU" dot only said "here I am").
 */
import React from 'react';
import { act, create } from 'react-test-renderer';
import LiveAvatar, { headingRotation } from '../src/screens/map/live/LiveAvatar';
import { ThemeContext, buildTheme } from '../src/theme/ThemeProvider';
import { THEMES } from '../src/theme/palettes';

describe('headingRotation', () => {
  it('is the heading itself, normalised to 0..360', () => {
    expect(headingRotation(0)).toBe(0);
    expect(headingRotation(90)).toBe(90);
    expect(headingRotation(-90)).toBe(270);
    expect(headingRotation(450)).toBe(90);
  });
  it('is 0 when there is no heading (never a made-up direction)', () => {
    expect(headingRotation(null)).toBe(0);
    expect(headingRotation(undefined)).toBe(0);
    expect(headingRotation(NaN)).toBe(0);
  });
});

describe('LiveAvatar (the navigator)', () => {
  it('rotates the arrow by the heading and keeps the gap label', () => {
    let t!: ReturnType<typeof create>;
    act(() => {
      t = create(
        <ThemeContext.Provider value={buildTheme('demo', THEMES.demo.dark)}>
          <LiveAvatar label="120 m" headingDeg={135} />
        </ThemeContext.Provider>,
      );
    });
    const rotated = t.root.findAll((n) => JSON.stringify(n.props?.style ?? '').includes('rotate'));
    expect(rotated.length).toBeGreaterThan(0);
    expect(JSON.stringify(rotated[0].props.style)).toContain('135deg');
    expect(t.root.findAll((n) => n.props?.testID === 'live-gap-label').length).toBeGreaterThan(0);
    act(() => t.unmount());
  });
});
