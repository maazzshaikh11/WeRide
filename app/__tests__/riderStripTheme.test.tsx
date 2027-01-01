/** The strip's gap text must be readable in both themes (it was hardcoded white). */
import React from 'react';
import { act, create } from 'react-test-renderer';
import { StyleSheet } from 'react-native';
import { RiderStrip } from '../src/screens/map/live/RiderStrip';
import { ThemeContext, buildTheme } from '../src/theme/ThemeProvider';
import { THEMES } from '../src/theme/palettes';

const entry = { riderId: 'm', alongM: 100, gapM: 0, sos: false };

function render(scheme: 'light' | 'dark', mapScheme: 'light' | 'dark' = scheme) {
  const palette = scheme === 'light' ? THEMES.demo.light : THEMES.demo.dark;
  let t!: ReturnType<typeof create>;
  act(() => {
    t = create(
      <ThemeContext.Provider value={buildTheme('demo', palette, scheme)}>
        <RiderStrip entries={[entry]} nameOf={() => 'Meera'} onFocus={() => undefined} mapScheme={mapScheme} />
      </ThemeContext.Provider>,
    );
  });
  return t;
}

describe('RiderStrip colours', () => {
  it('uses black on a light map even with a dark app theme', () => {
    const t = render('dark', 'light');
    const gap = t.root.findAll((n) => typeof n.type === 'string' && n.props.children === '0 m')[0];
    const color = StyleSheet.flatten(gap.props.style).color;
    expect(color).toBe('#000000');
  });

  it('uses white on a dark map even with a light app theme', () => {
    const t = render('light', 'dark');
    const gap = t.root.findAll((n) => typeof n.type === 'string' && n.props.children === '0 m')[0];
    expect(StyleSheet.flatten(gap.props.style).color).toBe('#FFFFFF');
  });
});
