import React from 'react';
import { Animated, Text } from 'react-native';
import { act, create } from 'react-test-renderer';
import HomeSheet, { HomeSheetHandle } from '../src/screens/garage/parts/HomeSheet';
import { ThemeContext, buildTheme } from '../src/theme/ThemeProvider';
import { THEMES } from '../src/theme/palettes';

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

test('the handle expands the panel and the map can collapse it', () => {
  const start = jest.fn();
  const timing = jest.spyOn(Animated, 'timing').mockReturnValue({ start, stop: jest.fn(), reset: jest.fn() } as any);
  const sheet = React.createRef<HomeSheetHandle>();
  const tree = create(<ThemeContext.Provider value={buildTheme('demo', THEMES.demo.light)}><HomeSheet ref={sheet}><Text>Content</Text></HomeSheet></ThemeContext.Provider>);
  act(() => tree.root.findByProps({ testID: 'home-sheet-handle' }).props.onPress());
  const expanded = (timing.mock.calls[timing.mock.calls.length - 1][1] as any).toValue;
  act(() => sheet.current!.collapse());
  const collapsed = (timing.mock.calls[timing.mock.calls.length - 1][1] as any).toValue;
  expect(expanded).toBe(0);
  expect(collapsed).toBeGreaterThan(expanded);
  act(() => tree.unmount());
  timing.mockRestore();
});
