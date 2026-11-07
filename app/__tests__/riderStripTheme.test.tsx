/** The strip's gap text must be readable in both themes (it was hardcoded white). */
import React from 'react';
import { act, create } from 'react-test-renderer';
import { StyleSheet } from 'react-native';
import { RiderStrip } from '../src/screens/map/live/RiderStrip';
import { ThemeContext, buildTheme } from '../src/theme/ThemeProvider';
import { THEMES } from '../src/theme/palettes';

const entry = { riderId: 'm', alongM: 100, gapM: 0, sos: false };

function render(scheme: 'light' | 'dark') {
  const palette = scheme === 'light' ? THEMES.demo.light : THEMES.demo.dark;
  let t!: ReturnType<typeof create>;
  act(() => {
    t = create(
      <ThemeContext.Provider value={buildTheme('demo', palette, scheme)}>
        <RiderStrip entries={[entry]} overflow={0} nameOf={() => 'Meera'} onFocus={() => undefined} />
      </ThemeContext.Provider>,
    );
  });
  return t;
}

describe('RiderStrip colours', () => {
  it('gap text uses the theme ink, not white, in light mode', () => {
    const t = render('light');
    const gap = t.root.findAll((n) => typeof n.type === 'string' && n.props.children === '0 m')[0];
    const color = StyleSheet.flatten(gap.props.style).color;
    const ink = buildTheme('demo', THEMES.demo.light, 'light').colors.ink;
    expect(color).toBe(ink);
    expect(color).not.toBe('#fff');
  });

  it('stays the theme ink in dark mode too', () => {
    const t = render('dark');
    const gap = t.root.findAll((n) => typeof n.type === 'string' && n.props.children === '0 m')[0];
    const ink = buildTheme('demo', THEMES.demo.dark, 'dark').colors.ink;
    expect(StyleSheet.flatten(gap.props.style).color).toBe(ink);
  });
});
