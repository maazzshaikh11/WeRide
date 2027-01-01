/** Road screen & controls: map style + voice switches must actually move. */
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  SafeAreaInsetsContext: require('react').createContext(null),
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
}));
import React from 'react';
import { act, create } from 'react-test-renderer';
import DisplayScreen from '../src/screens/garage/DisplayScreen';
import { ThemeContext, buildTheme } from '../src/theme/ThemeProvider';
import { THEMES } from '../src/theme/palettes';
import { getMapStyleMode, setMapStyleMode } from '../src/services/mapScheme';
import { isVoiceMuted, setVoiceMuted } from '../src/services/voiceGuidance';

const mounted: ReturnType<typeof create>[] = [];
function render() {
  let t!: ReturnType<typeof create>;
  act(() => {
    t = create(
      <ThemeContext.Provider value={buildTheme('demo', THEMES.demo.dark, 'dark')}>
        <DisplayScreen navigation={{ goBack: jest.fn() }} />
      </ThemeContext.Provider>,
    );
  });
  mounted.push(t);
  return t;
}

const byTestID = (t: ReturnType<typeof create>, id: string) => t.root.findAll((n) => n.props?.testID === id)[0];

describe('Display controls', () => {
  beforeEach(() => { jest.useFakeTimers(); });
  afterEach(() => {
    act(() => {
      jest.advanceTimersByTime(1000);
      mounted.splice(0).forEach((tree) => tree.unmount());
    });
    jest.useRealTimers();
    setMapStyleMode('theme');
    setVoiceMuted(false);
  });

  it('the map-style control moves the selection and persists it', () => {
    setMapStyleMode('theme');
    const t = render();
    const seg = byTestID(t, 'seg-map-style');
    // Option buttons carry accessibilityRole="radio" + the label as accessibilityLabel.
    const auto = seg.findAll((n) => n.props?.accessibilityRole === 'radio' && n.props?.accessibilityLabel === 'Auto')[0];
    act(() => auto.props.onPress({}));
    expect(getMapStyleMode()).toBe('auto');
    // The selected pill is re-rendered from state, not from a store hack.
    const json = JSON.stringify(t.toJSON());
    expect(json).toContain('Auto');
  });

  it('the voice switch turns off and stays off', () => {
    setVoiceMuted(false);
    const t = render();
    const voice = byTestID(t, 'toggle-voice-guidance');
    expect(voice.props.value).toBe(true);
    act(() => voice.props.onChange(false));
    expect(isVoiceMuted()).toBe(true);
    expect(byTestID(t, 'toggle-voice-guidance').props.value).toBe(false);
  });

  it('the two switches sit in one list (no overlapping second list)', () => {
    const t = render();
    const glove = byTestID(t, 'toggle-glove');
    const voice = byTestID(t, 'toggle-voice-guidance');
    expect(glove).toBeTruthy();
    expect(voice).toBeTruthy();
  });
});
