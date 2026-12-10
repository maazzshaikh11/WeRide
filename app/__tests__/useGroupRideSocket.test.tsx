/**
 * The gateway client must survive a flaky ride link: it reconnects with
 * backoff, replays our last position, and pushes rider positions into the map
 * source imperatively (no React render per frame).
 */
import React from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { useGroupRideSocket } from '../src/hooks/useGroupRideSocket';

class FakeWebSocket {
  static OPEN = 1;
  static CLOSED = 3;
  static instances: FakeWebSocket[] = [];

  url: string;
  readyState = 0;
  sent: string[] = [];
  onopen: ((event?: unknown) => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: ((event?: unknown) => void) | null = null;
  onclose: ((event?: unknown) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.readyState = FakeWebSocket.CLOSED;
  }

  /** Test helpers */
  open() {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.();
  }

  emit(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

const originalWebSocket = (global as any).WebSocket;

describe('useGroupRideSocket', () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    (global as any).WebSocket = FakeWebSocket as any;
    jest.useFakeTimers();
  });

  afterEach(() => {
    (global as any).WebSocket = originalWebSocket;
    jest.useRealTimers();
  });

  const setup = (rideId = 'ride-1', extra: Partial<Parameters<typeof useGroupRideSocket>[0]> = {}) => {
    const shapeCalls: any[] = [];
    const mapSourceRef = { current: { setNativeProps: (props: any) => shapeCalls.push(props) } };
    let api: ReturnType<typeof useGroupRideSocket> | null = null;
    function Probe() {
      api = useGroupRideSocket({
        rideId,
        userId: 'u1',
        mapSourceRef: mapSourceRef as any,
        baseUrl: 'ws://localhost:8080',
        ...extra,
      });
      return null;
    }
    let renderer: ReactTestRenderer;
    act(() => {
      renderer = create(<Probe />);
    });
    return {
      get api() {
        return api!;
      },
      shapeCalls,
      renderer: () => renderer!,
    };
  };

  it('connects with the gateway query string', () => {
    setup();
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(FakeWebSocket.instances[0].url).toBe('ws://localhost:8080/ws?ride_id=ride-1&user_id=u1');
  });

  it('keeps rider snapshots without starting a second painter when painting is disabled', () => {
    const onRiders = jest.fn();
    const harness = setup('ride-1', { paintMarkers: false, onRiders });
    const ws = FakeWebSocket.instances[0];
    const riders = [{ user_id: 'u2', lat: 1, lng: 2, bearing: 90 }];
    act(() => { ws.open(); ws.emit({ ride_id: 'ride-1', timestamp: 'now', riders }); });
    expect(harness.api.riders).toEqual(riders);
    expect(onRiders).toHaveBeenCalledWith(riders);
    expect(harness.shapeCalls).toHaveLength(0);
    act(() => harness.renderer().unmount());
  });

  it('carries the live auth token in the handshake', () => {
    setup('ride-1', { authToken: 'tok en/1' });
    expect(FakeWebSocket.instances[0].url).toBe(
      'ws://localhost:8080/ws?ride_id=ride-1&user_id=u1&token=tok%20en%2F1',
    );
  });

  it('merges live metadata into every painted feature', () => {
    const { shapeCalls } = setup('ride-1', {
      enrich: (riderId: string) => ({ avatar_icon_id: `icon-${riderId}` }),
    });
    const ws = FakeWebSocket.instances[0];
    act(() => {
      ws.open();
    });
    act(() => {
      ws.emit({
        ride_id: 'ride-1',
        timestamp: '2026-10-26T10:00:00Z',
        riders: [{ user_id: 'u2', lat: 1, lng: 2, bearing: 90 }],
      });
    });
    const props = shapeCalls[shapeCalls.length - 1].shape.features[0].properties;
    expect(props.avatar_icon_id).toBe('icon-u2');
    expect(props.rider_id).toBe('u2');
    expect(props.bearing).toBe(90);
  });

  it('sends a ping in the gateway layout only while the socket is open', () => {
    const { api } = setup();
    const ws = FakeWebSocket.instances[0];

    expect(api.sendLocationPing(12.97, 77.59, 90)).toBe(false);
    expect(ws.sent).toHaveLength(0);

    act(() => {
      ws.open();
    });
    expect(api.sendLocationPing(12.97, 77.59, 90)).toBe(true);
    expect(JSON.parse(ws.sent[ws.sent.length - 1])).toEqual({
      ride_id: 'ride-1',
      user_id: 'u1',
      lat: 12.97,
      lng: 77.59,
      bearing: 90,
    });
  });

  it('feeds rider positions into the map source without a React render', () => {
    const harness = setup();
    const ws = FakeWebSocket.instances[0];
    act(() => {
      ws.open();
    });

    act(() => {
      ws.emit({
        ride_id: 'ride-1',
        timestamp: '2026-10-26T10:00:00Z',
        riders: [{ user_id: 'u2', lat: 12.97, lng: 77.59, bearing: 90 }],
      });
    });

    expect(harness.api.riders).toHaveLength(1);
    expect(harness.shapeCalls.length).toBeGreaterThan(0);
    const shape = harness.shapeCalls[harness.shapeCalls.length - 1].shape;
    expect(shape.type).toBe('FeatureCollection');
    expect(shape.features[0].geometry.coordinates).toEqual([77.59, 12.97]);
  });

  it('reconnects with backoff after an unexpected drop and replays the last position', () => {
    const { api } = setup();
    const ws = FakeWebSocket.instances[0];
    act(() => {
      ws.open();
    });
    act(() => {
      api.sendLocationPing(1, 2, 3);
    });

    act(() => {
      ws.onclose?.();
    });
    expect(FakeWebSocket.instances).toHaveLength(1); // not yet reconnected

    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(FakeWebSocket.instances[1].url).toBe(ws.url);

    act(() => {
      FakeWebSocket.instances[1].open();
    });
    const replayed = JSON.parse(FakeWebSocket.instances[1].sent[0]);
    expect(replayed).toEqual({ ride_id: 'ride-1', user_id: 'u1', lat: 1, lng: 2, bearing: 3 });
  });

  it('closes the socket and stops reconnecting when unmounted', () => {
    const { renderer } = setup();
    const ws = FakeWebSocket.instances[0];
    act(() => {
      ws.open();
    });

    act(() => {
      renderer().unmount();
    });
    expect(ws.readyState).toBe(FakeWebSocket.CLOSED);

    act(() => {
      jest.advanceTimersByTime(30000);
    });
    expect(FakeWebSocket.instances).toHaveLength(1);
  });
});
