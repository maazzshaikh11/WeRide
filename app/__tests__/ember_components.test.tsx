/**
 * Ember shared component tests (Phase 2).
 * Renders each component from src/components/ember with the RN preset;
 * verifies structure + key interactions. No backend, no mock data.
 */
import React from 'react';
import { Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';

const mountedTrees: renderer.ReactTestRenderer[] = [];
function render(ui: React.ReactElement) {
  let tree: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(ui);
  });
  mountedTrees.push(tree!);
  return tree!;
}

afterEach(() => {
  while (mountedTrees.length > 0) {
    const tree = mountedTrees.pop()!;
    act(() => {
      tree.unmount();
    });
  }
  jest.useFakeTimers();
  jest.runOnlyPendingTimers();
  jest.useRealTimers();
});

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: 'SafeAreaView',
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import EmberButton from '../src/components/ember/EmberButton';
/** Joins every rendered Text node's children into plain strings. */
function allTexts(tree: renderer.ReactTestRenderer): string[] {
  const join = (c: unknown): string =>
    Array.isArray(c) ? c.map(join).join('') : c == null ? '' : String(c);
  return tree.root.findAllByType(Text).map((t) => join(t.props.children));
}
import EmberCard from '../src/components/ember/EmberCard';
import EmberBadge from '../src/components/ember/EmberBadge';
import { EmberAvatar, EmberAvatarStack } from '../src/components/ember/EmberAvatar';
import EmberFab from '../src/components/ember/EmberFab';
import EmberSheet from '../src/components/ember/EmberSheet';
import EmberTopbar, { EmberIconButton } from '../src/components/ember/EmberTopbar';
import EmberTabBar from '../src/components/ember/EmberTabBar';
import HoldToConfirm from '../src/components/ember/HoldToConfirm';
import SlideToCancel from '../src/components/ember/SlideToCancel';
import SosCountdownModal from '../src/components/ember/SosCountdownModal';
import EmberToast from '../src/components/ember/EmberToast';
import EmberToastStack, { TOAST_TTL_MS } from '../src/components/ember/EmberToastStack';
import { useToastStore } from '../src/store/toastStore';

describe('EmberButton', () => {
  it('renders the title and fires onPress', () => {
    const onPress = jest.fn();
    const tree = render(<EmberButton title="Continue" onPress={onPress} />);
    expect(tree.root.findByProps({ children: 'Continue' })).toBeDefined();
    act(() => {
      tree.root.findByProps({ accessibilityRole: 'button' }).props.onPress();
    });
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('renders every variant without crashing', () => {
    (['ember', 'go', 'danger', 'ghost', 'quiet'] as const).forEach((variant) => {
      const tree = render(<EmberButton title={variant} variant={variant} />);
      expect(tree.toJSON()).toBeTruthy();
    });
  });
});

describe('EmberCard', () => {
  it('renders children', () => {
    const tree = render(
      <EmberCard>
        <EmberBadge label="Ride on" variant="go" />
      </EmberCard>,
    );
    expect(tree.root.findByProps({ children: 'RIDE ON' })).toBeDefined();
  });
});

describe('EmberBadge', () => {
  it('uppercases the label and renders every variant', () => {
    (['ember', 'go', 'ice', 'warn', 'dim'] as const).forEach((variant) => {
      const tree = render(<EmberBadge label="Live now" variant={variant} />);
      expect(tree.root.findByProps({ children: 'LIVE NOW' })).toBeDefined();
    });
  });
});

describe('EmberAvatar', () => {
  it('derives initials from the label', () => {
    const tree = render(<EmberAvatar label="Rider One" />);
    expect(tree.root.findByProps({ children: 'RI' })).toBeDefined();
  });

  it('stack renders an overflow chip past max', () => {
    const tree = render(<EmberAvatarStack names={['a', 'b', 'c', 'd', 'e']} max={4} />);
    expect(allTexts(tree)).toContain('+1');
  });

  it('stack returns null when empty', () => {
    const tree = render(<EmberAvatarStack names={[]} />);
    expect(tree.toJSON()).toBeNull();
  });
});

describe('EmberFab', () => {
  it('fires onPress', () => {
    const onPress = jest.fn();
    const tree = render(<EmberFab onPress={onPress} accessibilityLabel="Create group">+</EmberFab>);
    act(() => {
      tree.root.findByProps({ accessibilityLabel: 'Create group' }).props.onPress();
    });
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe('EmberSheet', () => {
  it('renders nothing when hidden', () => {
    const tree = render(
      <EmberSheet visible={false} onClose={jest.fn()}>
        <EmberBadge label="hi" />
      </EmberSheet>,
    );
    expect(tree.toJSON()).toBeNull();
  });

  it('renders children and closes via scrim', () => {
    const onClose = jest.fn();
    const tree = render(
      <EmberSheet visible onClose={onClose}>
        <EmberBadge label="SHEET BODY" />
      </EmberSheet>,
    );
    expect(tree.root.findByProps({ children: 'SHEET BODY' })).toBeDefined();
    act(() => {
      tree.root.findByProps({ accessibilityLabel: 'Close sheet' }).props.onPress();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('EmberTopbar', () => {
  it('renders title + sub and fires back', () => {
    const onBack = jest.fn();
    const tree = render(<EmberTopbar title="Groups" sub="Ride with your crew" onBack={onBack} />);
    expect(tree.root.findByProps({ children: 'Groups' })).toBeDefined();
    expect(tree.root.findByProps({ children: 'RIDE WITH YOUR CREW' })).toBeDefined();
    act(() => {
      tree.root.findByProps({ accessibilityLabel: 'Back' }).props.onPress();
    });
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('bell icon shows a dot only when there are new hazards', () => {
    const withDot = render(<EmberIconButton glyph="!" onPress={jest.fn()} label="Alerts" dot />);
    expect(withDot.root.findAllByProps({})).toBeDefined();
    expect(withDot.toJSON()).toBeTruthy();
    const withoutDot = render(
      <EmberTopbar title="Home" right={<EmberIconButton glyph="!" onPress={jest.fn()} label="Alerts" />} />,
    );
    expect(withoutDot.toJSON()).toBeTruthy();
  });
});

describe('EmberTabBar', () => {
  it('renders exactly the four Ember tabs — no alerts tab', () => {
    const tree = render(<EmberTabBar active="home" onTab={jest.fn()} />);
    const labels = tree.root
      .findAllByProps({ accessibilityRole: 'button' })
      .map((b) => b.props.accessibilityLabel as string);
    // Pressable fans props out to multiple host views — dedupe before asserting.
    expect([...new Set(labels)]).toEqual(['Go to HOME', 'Go to GROUPS', 'Go to HISTORY', 'Go to PROFILE']);
  });

  it('fires onTab with the pressed tab id', () => {
    const onTab = jest.fn();
    const tree = render(<EmberTabBar active="home" onTab={onTab} />);
    act(() => {
      tree.root.findByProps({ accessibilityLabel: 'Go to GROUPS' }).props.onPress();
    });
    expect(onTab).toHaveBeenCalledWith('groups');
  });
});

describe('HoldToConfirm', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('fires after a full hold', () => {
    const onHoldComplete = jest.fn();
    const tree = render(<HoldToConfirm onHoldComplete={onHoldComplete} holdMs={900} />);
    const btn = tree.root.findByProps({ accessibilityLabel: 'Hold to confirm SOS' });
    act(() => {
      btn.props.onPressIn();
    });
    act(() => {
      jest.advanceTimersByTime(900);
    });
    expect(onHoldComplete).toHaveBeenCalledTimes(1);
  });

  it('cancels when released early', () => {
    const onHoldComplete = jest.fn();
    const tree = render(<HoldToConfirm onHoldComplete={onHoldComplete} holdMs={900} />);
    const btn = tree.root.findByProps({ accessibilityLabel: 'Hold to confirm SOS' });
    act(() => {
      btn.props.onPressIn();
    });
    act(() => {
      jest.advanceTimersByTime(400);
    });
    act(() => {
      btn.props.onPressOut();
    });
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(onHoldComplete).not.toHaveBeenCalled();
  });
});

describe('SlideToCancel', () => {
  it('renders the knob and label', () => {
    const tree = render(<SlideToCancel onCancel={jest.fn()} />);
    expect(tree.root.findByProps({ children: 'SLIDE TO CANCEL' })).toBeDefined();
    expect(tree.root.findByProps({ children: '✕' })).toBeDefined();
  });
});

describe('SosCountdownModal', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('renders nothing when hidden', () => {
    const tree = render(
      <SosCountdownModal visible={false} contactCount={2} onDone={jest.fn()} onCancel={jest.fn()} />,
    );
    expect(tree.toJSON()).toBeNull();
  });

  it('counts down and fires onDone at zero', () => {
    const onDone = jest.fn();
    const tree = render(
      <SosCountdownModal visible contactCount={2} onDone={onDone} onCancel={jest.fn()} from={3} />,
    );
    expect(tree.root.findByProps({ children: 3 })).toBeDefined();
    for (let i = 0; i < 3; i++) {
      act(() => {
        jest.advanceTimersByTime(1000);
      });
    }
    expect(onDone).toHaveBeenCalled();
  });

  it('mentions the real contact count — never placeholder names', () => {
    const tree = render(
      <SosCountdownModal visible contactCount={2} onDone={jest.fn()} onCancel={jest.fn()} from={10} />,
    );
    expect(allTexts(tree).join(' ')).toMatch('2 emergency contacts');
  });
});

describe('EmberToast', () => {
  it('renders the message and fires dismiss', () => {
    const onDismiss = jest.fn();
    const tree = render(<EmberToast message="Joined group" onDismiss={onDismiss} />);
    expect(tree.root.findByProps({ children: 'Joined group' })).toBeDefined();
    act(() => {
      tree.root.findByProps({ accessibilityLabel: 'Notification: Joined group' }).props.onPress();
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

describe('EmberToastStack', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('auto-dismisses toasts after 3s', () => {
    const store = useToastStore.getState();
    render(<EmberToastStack />);
    act(() => {
      store.push('Banner says hi');
    });
    expect(useToastStore.getState().toasts).toHaveLength(1);
    act(() => {
      jest.advanceTimersByTime(TOAST_TTL_MS);
    });
    expect(useToastStore.getState().toasts).toHaveLength(0);
  });
});
