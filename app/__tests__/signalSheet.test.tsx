/**
 * SignalSheet must not claim a signal was sent when the socket is down.
 * Online it emits 'signal:send' (the server relays it to the group).
 */
import React from 'react';
import { act, create } from 'react-test-renderer';

const mockSocket = { connected: true, emit: jest.fn() };
jest.mock('../src/services/socketService', () => ({
  getLocationSocket: () => mockSocket,
}));

import SignalSheet, { SIGNAL_OPTIONS } from '../src/components/SignalSheet';
import { useToastStore } from '../src/store/toastStore';

const mounted: ReturnType<typeof create>[] = [];
function render(el: React.ReactElement) {
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(el);
  });
  mounted.push(tree);
  return tree;
}

function pressOption(tree: ReturnType<typeof create>, label: string) {
  const node = tree.root.findByProps({ accessibilityLabel: `Send signal: ${label}` });
  act(() => node.props.onPress());
}

describe('SignalSheet', () => {
  afterEach(() => {
    // Unmount so Animated effects don't flush after environment teardown.
    mounted.splice(0).forEach((t) => act(() => t.unmount()));
  });

  beforeEach(() => {
    mockSocket.emit.mockClear();
    useToastStore.setState({ toasts: [] });
  });

  it('emits signal:send with group, rider and label when online', () => {
    mockSocket.connected = true;
    const onSend = jest.fn();
    const tree = render(<SignalSheet visible groupId="g1" riderId="r1" onSend={onSend} />);
    pressOption(tree, 'Pull over');
    expect(mockSocket.emit).toHaveBeenCalledWith('signal:send', {
      group_id: 'g1',
      rider_id: 'r1',
      label: 'Pull over',
    });
    expect(onSend).toHaveBeenCalledWith('Pull over');
    expect(useToastStore.getState().toasts.map((t: any) => t.message)).toEqual([
      expect.stringContaining('PULL OVER sent'),
    ]);
    // Demo two-line form: the subtitle names the real result.
    expect(useToastStore.getState().toasts.map((t: any) => t.subtitle)).toEqual(['Crew notified']);
  });

  it('offline: does NOT emit, does NOT report success, tells the rider', () => {
    mockSocket.connected = false;
    const onSend = jest.fn();
    const tree = render(<SignalSheet visible groupId="g1" riderId="r1" onSend={onSend} />);
    pressOption(tree, 'Need fuel');
    expect(mockSocket.emit).not.toHaveBeenCalled();
    expect(onSend).not.toHaveBeenCalled();
    const msgs = useToastStore.getState().toasts.map((t: any) => t.message);
    expect(msgs).toEqual([expect.stringContaining('not sent')]);
  });

  it('keeps the server-allowlisted labels', () => {
    expect(SIGNAL_OPTIONS.map((o) => o.label)).toEqual(['Wait up', 'Pull over', 'All good', 'Need fuel']);
  });

  it('renders nothing when closed and one tile per signal when open', () => {
    const closed = render(<SignalSheet visible={false} groupId="g1" riderId="r1" onSend={jest.fn()} />);
    expect(closed.toJSON()).toBeNull();

    const open = render(<SignalSheet visible groupId="g1" riderId="r1" onSend={jest.fn()} />);
    SIGNAL_OPTIONS.forEach((o) => {
      expect(open.root.findAllByProps({ accessibilityLabel: `Send signal: ${o.label}` }).length).toBeGreaterThan(0);
    });
  });
});
