/**
 * The rider markers are painted IMPERATIVELY: the gateway envelope drives the
 * positions and the overlay pushes the GeoJSON into the map source with
 * setNativeProps (no declarative `shape` prop — React would wipe the frame).
 *
 * These tests therefore drive a fake gateway socket and assert what was
 * painted into the source.
 */
import React from 'react';
import { create, act } from 'react-test-renderer';
import RiderMarkerOverlay, { RiderInfoCard } from '../src/screens/map/overlays/RiderMarkerOverlay';
import { useRidersStore } from '../src/store/ridersStore';
import { riderMarkerLook } from '../src/screens/map/overlays/riderMarkerState';
import { useProfileStore } from '../src/store/profileStore';
import { useRidesStore } from '../src/store/ridesStore';
import { useAppStore } from '../src/store/appStore';
import { useRouteStore } from '@routing/client/routeStore';
import { AvatarColors, avatarColor } from '../src/theme/palettes';
import { ThemeContext, buildTheme } from '../src/theme/ThemeProvider';
import { THEMES, ThemeId, Scheme } from '../src/theme/palettes';
import * as socketService from '../src/services/socketService';

// The gateway only accepts an authenticated handshake.
jest.mock('../src/services/idToken', () => ({
  getIdToken: jest.fn(async () => 'test-id-token'),
}));

/** The gateway socket, faked: the overlay opens it and we push envelopes into it. */
class FakeWebSocket {
  static OPEN = 1;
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
    this.readyState = 3;
  }
  open() {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.();
  }
  emit(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

type EnvelopeRider = { user_id: string; lat: number; lng: number; bearing?: number };

/**
 * The overlay opens the gateway only once the live ID token is in hand, so the
 * test has to let the token promise settle before the socket exists.
 */
async function settle() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

/** Push a room snapshot through the socket and return what was painted. */
function paint(riders: EnvelopeRider[]) {
  act(() => {
    const ws = FakeWebSocket.instances[0];
    ws.open();
    ws.emit({ ride_id: 'group-1', timestamp: new Date().toISOString(), riders });
  });
  const calls = (global as any).__shapeSourceCalls || [];
  return calls[calls.length - 1];
}

describe('RiderMarkerOverlay', () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    (global as any).WebSocket = FakeWebSocket as any;
    (global as any).__shapeSourceCalls = [];
    act(() => {
      useRidersStore.getState().clear();
      useAppStore.setState({ userId: 'me-1' });
    });
  });

  afterEach(() => {
    act(() => {
      useAppStore.setState({ userId: null });
    });
  });

  it('does not start the high-frequency animation timer when riders are stationary', async () => {
    const intervals = jest.spyOn(global, 'setInterval');
    let tree!: ReturnType<typeof create>;
    act(() => { tree = create(<RiderMarkerOverlay groupId="group-1" />); });
    await settle();
    expect(intervals.mock.calls.some(([, delay]) => delay === 33)).toBe(false);
    act(() => tree.unmount());
    intervals.mockRestore();
  });

  it('does not publish a second raw position when the local fix changes', async () => {
    const emit = jest.fn();
    const socket = jest.spyOn(socketService, 'getLocationSocket').mockReturnValue({ emit } as never);
    let tree!: ReturnType<typeof create>;
    act(() => { tree = create(<RiderMarkerOverlay groupId="group-1" />); });
    await settle();
    act(() => {
      useRouteStore.setState({ lastValidLocation: {
        rider_id: 'me-1', group_id: 'group-1', timestamp_hlc: `${Date.now()}:0`,
        lat: 18.5, lng: 73.8, speed_mps: 0, heading_deg: 0,
        spoof_flag: false, nis_score: 0, accuracy_m: 5,
      } });
    });
    expect(emit).not.toHaveBeenCalled();
    act(() => tree.unmount());
    socket.mockRestore();
  });

  it('animates a new rider fix and settles at the latest position', async () => {
    jest.useFakeTimers();
    const now = Date.now();
    const fix = (lat: number, ts: number) => ({
      rider_id: 'rider-moving', group_id: 'group-1', timestamp_hlc: `${ts}:0`,
      lat, lng: 73.8, speed_mps: 5, heading_deg: 0, spoof_flag: false, nis_score: 1, accuracy_m: 5,
    });
    act(() => useRidersStore.getState().upsertRider(fix(18.5, now)));
    let tree!: ReturnType<typeof create>;
    act(() => { tree = create(<RiderMarkerOverlay groupId="group-1" />); });
    await settle();
    act(() => { jest.advanceTimersByTime(1000); useRidersStore.getState().upsertRider(fix(18.5001, now + 1000)); });
    act(() => { jest.advanceTimersByTime(1600); });
    const calls = (global as any).__shapeSourceCalls;
    const feature = calls[calls.length - 1].props.shape.features[0];
    expect(feature.geometry.coordinates[1]).toBeCloseTo(18.5001, 6);
    const count = calls.length;
    act(() => { jest.advanceTimersByTime(200); });
    expect(calls.length).toBe(count);
    act(() => tree.unmount());
    jest.useRealTimers();
  });

  it('aligns a nearby crew fix to the current route but leaves a real detour alone', async () => {
    jest.useFakeTimers();
    const now = Date.now();
    const route = { route_id: 'r', path_points: [[18.5, 73.8], [18.501, 73.8]],
      distance_km: 1, eta_minutes: 3, safety_score: 1, recalculated_at_hlc: '1:0' };
    act(() => {
      useRouteStore.setState({ route: route as never });
      for (const [id, lng] of [['near', 73.80005], ['far', 73.802]] as const) {
        useRidersStore.getState().upsertRider({ rider_id: id, group_id: 'group-1', timestamp_hlc: `${now}:0`,
          lat: 18.5005, lng, speed_mps: 0, heading_deg: 0, spoof_flag: false, nis_score: 0, accuracy_m: 5 });
      }
    });
    let tree!: ReturnType<typeof create>;
    act(() => { tree = create(<RiderMarkerOverlay groupId="group-1" />); });
    await settle();
    act(() => { jest.advanceTimersByTime(50); });
    const calls = (global as any).__shapeSourceCalls;
    const features = calls[calls.length - 1].props.shape.features;
    expect(features.find((f: any) => f.id === 'near').geometry.coordinates[0]).toBeCloseTo(73.8, 6);
    expect(features.find((f: any) => f.id === 'far').geometry.coordinates[0]).toBeCloseTo(73.802, 6);
    act(() => { tree.unmount(); useRouteStore.setState({ route: null }); });
    jest.useRealTimers();
  });

  it('keeps an animated crew marker on the route around a corner', async () => {
    jest.useFakeTimers();
    const now = Date.now();
    const route = { route_id: 'bend', path_points: [[18.5, 73.8], [18.5002, 73.8], [18.5002, 73.8002]],
      distance_km: 1, eta_minutes: 3, safety_score: 1, recalculated_at_hlc: '1:0' };
    const fix = (lat: number, lng: number, ts: number) => ({
      rider_id: 'bend-rider', group_id: 'group-1', timestamp_hlc: `${ts}:0`,
      lat, lng, speed_mps: 5, heading_deg: 0, spoof_flag: false, nis_score: 0, accuracy_m: 5,
    });
    act(() => { useRouteStore.setState({ route: route as never }); useRidersStore.getState().upsertRider(fix(18.5001, 73.8, now)); });
    let tree!: ReturnType<typeof create>;
    act(() => { tree = create(<RiderMarkerOverlay groupId="group-1" />); });
    await settle();
    act(() => { jest.advanceTimersByTime(1000); useRidersStore.getState().upsertRider(fix(18.5002, 73.8001, now + 1000)); });
    act(() => { jest.advanceTimersByTime(500); });
    const calls = (global as any).__shapeSourceCalls;
    const [lng, lat] = calls[calls.length - 1].props.shape.features.find((f: any) => f.id === 'bend-rider').geometry.coordinates;
    expect(Math.min(Math.abs(lng - 73.8), Math.abs(lat - 18.5002))).toBeLessThan(0.0000001);
    act(() => { tree.unmount(); useRouteStore.setState({ route: null }); });
    jest.useRealTimers();
  });

  it('paints a GREY marker for a rider older than 10 seconds (stale_marker_grey)', async () => {
    const NOW = Date.now();
    const staleTime = NOW - 11000; // 11 seconds ago

    // Insert a stale rider directly into the store
    act(() => {
      useRidersStore.getState().upsertRider({
        rider_id: 'rider-stale',
        group_id: 'group-1',
        timestamp_hlc: `${staleTime}:0`,
        lat: 37.7749,
        lng: -122.4194,
        speed_mps: 5,
        heading_deg: 90,
        spoof_flag: false,
        nis_score: 1.0,
        accuracy_m: 5,
      });
      // Force an immediate sweep to ensure marker state is updated against Date.now()
      useRidersStore.getState().refreshStaleStates();
    });

    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(<RiderMarkerOverlay groupId="group-1" />);
    });
    await settle();
    const root = tree.root;
    const { colors } = buildTheme('demo', THEMES.demo.dark);

    // The mock for @maplibre/maplibre-react-native exposes a 'ShapeSource' host element.
    const shapeSource = root.findByType('ShapeSource' as unknown as React.ElementType);
    // A4 paints imperatively with a stable empty shape; React does not own the data.
    expect(shapeSource.props.shape).toBeTruthy();

    // Drive painting from the store (A4 motionTrack-driven at ≤30 Hz).
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    const calls = (global as any).__shapeSourceCalls || [];
    const painted = calls[calls.length - 1];
    expect(painted.props.shape.features).toHaveLength(1);

    const feature = painted.props.shape.features[0];
    expect(feature.properties.markerState).toBe('GREY');

    // demo `.ld.stale`: a hollow dot (page colour fill) with an ink3 ring and initials
    expect(feature.properties.markerColor).toBe(colors.bg);
    expect(feature.properties.ringColor).toBe(colors.ink3);
    expect(feature.properties.initialsColor).toBe(colors.ink3);

    // The CircleLayer should be bound to use the 'markerColor' property dynamically
    const circleLayer = root.findByType('CircleLayer' as unknown as React.ElementType);
    expect(circleLayer.props.style.circleColor).toEqual(['get', 'markerColor']);

    // Clean up interval to prevent open handles
    act(() => {
      tree.unmount();
    });
  });

  it('RiderInfoCard shows the selected rider\'s real fields and dismisses on tap', () => {
    act(() => {
      useRidersStore.getState().upsertRider({
        rider_id: 'rider-card-1',
        group_id: 'group-1',
        timestamp_hlc: `${Date.now()}:0`,
        lat: 18.5,
        lng: 73.8,
        speed_mps: 10,
        heading_deg: 90,
        spoof_flag: false,
        nis_score: 1.0,
        accuracy_m: 4,
      });
      useRidersStore.getState().selectRider('rider-card-1');
    });

    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(<RiderInfoCard />);
    });
    const texts = tree.root.findAllByType('Text' as unknown as React.ElementType).map((n) => n.props.children);
    const flat = JSON.stringify(texts);
    expect(flat).toContain('36.0 km/h');
    expect(flat).toContain('90° E');
    expect(flat).toContain('4.0 m');

    const card = tree.root.findByProps({ accessibilityLabel: 'Rider rider-ca details. Tap to dismiss.' });
    act(() => card.props.onPress());
    expect(useRidersStore.getState().selectedRiderId).toBeNull();
    act(() => {
      tree.unmount();
    });
  });

  const up = (rider_id: string, ts: number, spoof_flag = false, lat = 18.5, lng = 73.8) =>
    useRidersStore.getState().upsertRider({
      rider_id, group_id: 'group-1', timestamp_hlc: `${ts}:0`, lat, lng,
      speed_mps: 5, heading_deg: 90, spoof_flag, nis_score: 1, accuracy_m: 5,
    });

  /** Mount the overlay and paint from the store; returns the painted properties per rider. */
  const mountMarkers = async (
    theme: ReturnType<typeof buildTheme>,
    sosRiderIds?: string[],
    _riders: EnvelopeRider[] = [],
  ) => {
    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(
        <ThemeContext.Provider value={theme}>
          <RiderMarkerOverlay groupId="group-1" sosRiderIds={sosRiderIds} />
        </ThemeContext.Provider>,
      );
    });
    await settle();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });
    const calls = (global as any).__shapeSourceCalls || [];
    const painted = calls[calls.length - 1];
    const feats = painted?.props?.shape?.features ?? [];
    return { tree, feat: (rid: string) => feats.find((f: any) => f.properties.rider_id === rid).properties };
  };

  afterEach(() => {
    act(() => {
      useProfileStore.setState({ byId: {} });
      useRidesStore.setState({ rides: [] });
      useRouteStore.setState({ lastValidLocation: null } as any);
    });
  });

  it.each([
    ['demo', 'dark'],
    ['demo', 'light'],
    ['ember', 'dark'],
    ['ember', 'light'],
  ] as [ThemeId, Scheme][])('markers follow the demo look: crew colour / hollow stale / bad flagged, page-bg ring (%s %s)', async (id, scheme) => {
    const theme = buildTheme(id, THEMES[id][scheme]);
    const now = Date.now();
    act(() => {
      up('rider-ok', now);
      up('rider-bad', now, true);
      up('rider-stale', now - 20000);
      useRidersStore.getState().refreshStaleStates();
    });
    const { tree, feat } = await mountMarkers(theme, undefined, [
      { user_id: 'rider-ok', lat: 18.5, lng: 73.8, bearing: 90 },
      { user_id: 'rider-bad', lat: 18.5, lng: 73.8, bearing: 90 },
      { user_id: 'rider-stale', lat: 18.5, lng: 73.8, bearing: 90 },
    ]);
    // not in any crew order: a stable palette colour, never random
    expect(AvatarColors).toContain(feat('rider-ok').markerColor);
    expect(feat('rider-ok').ringColor).toBe(theme.colors.bg);
    expect(feat('rider-bad')).toMatchObject({ markerColor: theme.colors.bad, initialsColor: '#FFFFFF' });
    expect(feat('rider-stale')).toMatchObject({ markerColor: theme.colors.bg, ringColor: theme.colors.ink3 });
    const ring = tree.root.findByType('CircleLayer' as unknown as React.ElementType).props.style;
    expect(ring.circleColor).toEqual(['get', 'markerColor']);
    expect(ring.circleStrokeColor).toEqual(['get', 'ringColor']);
    expect(ring.circleStrokeWidth).toBe(2.5);
    act(() => tree.unmount());
  });

  it('initials and colour come from the profile store and the ride\'s crew order', async () => {
    const theme = buildTheme('demo', THEMES.demo.dark);
    act(() => {
      useRidesStore.setState({ rides: [{ id: 'group-1', member_ids: ['me-1', 'seed-meera', 'seed-zoya'] }] as any });
      useProfileStore.setState({ byId: { 'seed-meera': { name: 'Meera Rao' }, 'seed-zoya': { name: 'Zoya' } } as any });
      up('seed-meera', Date.now());
      up('seed-zoya', Date.now());
      up('seed-9f3a', Date.now());
    });
    const { tree, feat } = await mountMarkers(theme, undefined, [
      { user_id: 'seed-meera', lat: 18.5, lng: 73.8, bearing: 90 },
      { user_id: 'seed-zoya', lat: 18.5, lng: 73.8, bearing: 90 },
      { user_id: 'seed-9f3a', lat: 18.5, lng: 73.8, bearing: 90 },
    ]);
    expect(feat('seed-meera').initials).toBe('MR');
    expect(feat('seed-meera').markerColor).toBe(avatarColor(1));
    expect(feat('seed-zoya').initials).toBe('ZO');
    expect(feat('seed-zoya').markerColor).toBe(avatarColor(2));
    // unknown profile: the last two characters of the id, never "SE"
    expect(feat('seed-9f3a').initials).toBe('3A');
    act(() => tree.unmount());
  });

  it('the avatar icon id comes from the rider\'s live profile (never a constant)', async () => {
    const theme = buildTheme('demo', THEMES.demo.dark);
    act(() => {
      useProfileStore.setState({
        byId: { 'seed-avatar': { name: 'Avatar Rider', avatar_icon_id: 'avatar-kabir' } } as any,
      });
      up('seed-avatar', Date.now());
    });
    const { tree, feat } = await mountMarkers(theme, undefined, [
      { user_id: 'seed-avatar', lat: 18.5, lng: 73.8, bearing: 90 },
    ]);
    expect(feat('seed-avatar').avatar_icon_id).toBe('avatar-kabir');
    act(() => tree.unmount());
  });

  it('a far rider gets the primary ring and a name chip; an SOS rider is bad-filled; nearby riders have no chip', async () => {
    const theme = buildTheme('demo', THEMES.demo.dark);
    act(() => {
      useProfileStore.setState({ byId: { 'seed-kabir': { name: 'Kabir Shah' }, 'seed-near': { name: 'Nina' }, 'seed-help': { name: 'Dev' } } as any });
      useRouteStore.setState({ lastValidLocation: { lat: 18.5, lng: 73.8 } } as any);
      up('seed-kabir', Date.now(), false, 18.5 + 0.02, 73.8); // ~2.2 km away
      up('seed-near', Date.now(), false, 18.5 + 0.001, 73.8); // ~110 m
      up('seed-help', Date.now(), false, 18.5 + 0.002, 73.8);
    });
    const { tree, feat } = await mountMarkers(theme, ['seed-help'], [
      { user_id: 'seed-kabir', lat: 18.5 + 0.02, lng: 73.8, bearing: 90 },
      { user_id: 'seed-near', lat: 18.5 + 0.001, lng: 73.8, bearing: 90 },
      { user_id: 'seed-help', lat: 18.5 + 0.002, lng: 73.8, bearing: 90 },
    ]);
    expect(feat('seed-kabir')).toMatchObject({ ringColor: theme.colors.pri, name: 'KABIR' });
    expect(feat('seed-near')).toMatchObject({ ringColor: theme.colors.bg, name: '' });
    expect(feat('seed-help')).toMatchObject({ markerColor: theme.colors.bad, initialsColor: '#FFFFFF', name: 'DEV' });
    act(() => tree.unmount());
  });

  it('riderMarkerLook is pure: crew colour with dark initials, hollow stale, bad SOS', () => {
    const pal = buildTheme('ember', THEMES.ember.light).colors;
    expect(riderMarkerLook({ state: 'GREEN', avatar: '#7CC4FF' }, pal)).toEqual({ fill: '#7CC4FF', ring: pal.bg, text: '#10110E' });
    expect(riderMarkerLook({ state: 'GREEN', avatar: '#7CC4FF', far: true }, pal).ring).toBe(pal.pri);
    // speaking on the crew channel: the green talk ring, same as the own avatar's
    expect(riderMarkerLook({ state: 'GREEN', avatar: '#7CC4FF', speaking: true }, pal).ring).toBe(pal.ok);
    // far AND speaking: talking wins (it is the live, present signal)
    expect(riderMarkerLook({ state: 'GREEN', avatar: '#7CC4FF', far: true, speaking: true }, pal).ring).toBe(pal.ok);
    expect(riderMarkerLook({ state: 'GREY', avatar: '#7CC4FF' }, pal)).toEqual({ fill: pal.bg, ring: pal.ink3, text: pal.ink3 });
    expect(riderMarkerLook({ state: 'GREEN', avatar: '#7CC4FF', sos: true }, pal).fill).toBe(pal.bad);
  });

  it('RiderInfoCard re-colours with the theme (card surface + rim)', () => {
    act(() => {
      useRidersStore.getState().upsertRider({
        rider_id: 'rider-theme-1', group_id: 'group-1', timestamp_hlc: `${Date.now()}:0`, lat: 18.5, lng: 73.8,
        speed_mps: 10, heading_deg: 90, spoof_flag: false, nis_score: 1, accuracy_m: 4,
      });
      useRidersStore.getState().selectRider('rider-theme-1');
    });
    const bodyStyle = (id: ThemeId, scheme: Scheme) => {
      const theme = buildTheme(id, THEMES[id][scheme]);
      let tree!: ReturnType<typeof create>;
      act(() => {
        tree = create(
          <ThemeContext.Provider value={theme}>
            <RiderInfoCard />
          </ThemeContext.Provider>,
        );
      });
      const card = tree.root.findByProps({ accessibilityLabel: 'Rider rider-th details. Tap to dismiss.' });
      const flat = ([] as any[]).concat(card.props.style).flat(3).filter(Boolean);
      act(() => tree.unmount());
      return { flat, theme };
    };
    for (const [id, scheme] of [['demo', 'dark'], ['demo', 'light'], ['ember', 'light']] as [ThemeId, Scheme][]) {
      const { flat, theme } = bodyStyle(id, scheme);
      expect(flat.some((s: any) => s.backgroundColor === theme.colors.card && s.borderColor === theme.colors.line)).toBe(true);
    }
  });
});
