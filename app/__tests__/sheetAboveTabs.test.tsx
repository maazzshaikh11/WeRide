/**
 * Sheets render inside their screen; the Garage tab bar floats above the
 * screens. If the bar is not told to step aside it covers every sheet and its
 * scrim (reported on device: the four tabs sat on top of Intel/Perms).
 */
import React from 'react';
import { Text } from 'react-native';
import { act, create, ReactTestRenderer } from 'react-test-renderer';

import { GarageTabBar } from '../src/navigation/GarageTabBar';
import Sheet from '../src/ui/Sheet';
import { useSheetStore } from '../src/store/sheetStore';
import { ThemeContext, buildTheme } from '../src/theme/ThemeProvider';
import { THEMES } from '../src/theme/palettes';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  SafeAreaInsetsContext: require('react').createContext(null),
}));

const wrap = (el: React.ReactElement) => (
  <ThemeContext.Provider value={buildTheme('demo', THEMES.demo.light)}>{el}</ThemeContext.Provider>
);

const tabBarProps = () => ({
  state: {
    index: 0,
    key: 'tabs',
    routes: ['Ride', 'Crews', 'Log', 'Me'].map((name, i) => ({ key: `${name}-${i}`, name })),
  },
  descriptors: Object.fromEntries(
    ['Ride', 'Crews', 'Log', 'Me'].map((name, i) => [`${name}-${i}`, { options: {} }]),
  ),
  navigation: { emit: jest.fn(() => ({ defaultPrevented: false })), dispatch: jest.fn() },
}) as any;

describe('sheets over the tab bar', () => {
  let tree: ReactTestRenderer | null = null;
  afterEach(async () => {
    await act(async () => {
      tree?.unmount();
      tree = null;
    });
    useSheetStore.setState({ open: 0 });
  });

  it('hides the tab bar while a sheet is on screen', async () => {
    await act(async () => {
      tree = create(wrap(<GarageTabBar {...tabBarProps()} />));
    });
    expect(tree!.root.findAllByProps({ testID: 'garage-tab-bar' }).length).toBeGreaterThan(0);

    await act(async () => {
      useSheetStore.setState({ open: 1 });
    });
    expect(tree!.root.findAllByProps({ testID: 'garage-tab-bar' })).toHaveLength(0);

    await act(async () => {
      useSheetStore.setState({ open: 0 });
    });
    expect(tree!.root.findAllByProps({ testID: 'garage-tab-bar' }).length).toBeGreaterThan(0);
  });

  it('marks a mounted sheet open and clears it when the sheet goes', async () => {
    await act(async () => {
      tree = create(wrap(<Sheet visible onClose={() => {}}><Text>body</Text></Sheet>));
    });
    expect(useSheetStore.getState().open).toBe(1);

    await act(async () => {
      tree!.unmount();
      tree = null;
    });
    expect(useSheetStore.getState().open).toBe(0);
  });
});
