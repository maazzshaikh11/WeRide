/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock factories */
/** Rides without saved road geometry get the real road path fetched once (Ola-backed), else a straight line. */
import React from 'react';
import { act, create } from 'react-test-renderer';
import type { Ride } from '../src/models/domain';
import { pathFromRoute, useRoadPath } from '../src/screens/garage/parts/useRoadPath';

const mockRequestRoute = jest.fn();
jest.mock('@routing/client/routingClient', () => ({
  RoutingClient: jest.fn().mockImplementation(() => ({ requestRoute: mockRequestRoute })),
}));

const ride = (over: Partial<Ride> = {}): Ride => ({
  id: 'r0', name: 'Thane run', created_by: 'me', member_ids: ['me'], crew_id: null, join_code: null, ride_type: null, pace: null,
  start_time_ms: Date.now() + 3600_000, status: 'live', started_ms: null, finished_ms: null, meetup: null, ride_plan: null, invited_ids: [], created_ms: 1, ...over,
});

/** A straight-line ride: plan has a start and a destination only, and no saved road path. */
const straightRide = (id = 'r1') =>
  ride({
    id,
    ride_plan: {
      start: { label: 'Thane', lat: 19.2183, lng: 72.9781 },
      destination: { label: 'Kasarvadavali', lat: 19.2939, lng: 72.9897 },
      stops: [],
    } as Ride['ride_plan'],
  });

let rendered: LatLngLike[][] = [];
type LatLngLike = { lat: number; lng: number };

function Probe({ ride }: { ride: Ride }) {
  const points = useRoadPath(ride);
  rendered.push(points);
  return null;
}

describe('useRoadPath', () => {
  beforeEach(() => {
    mockRequestRoute.mockReset();
    rendered = [];
  });

  it('falls back to the straight line, then swaps in the fetched road path', async () => {
    const id = 'r1';
    mockRequestRoute.mockResolvedValue({ path_points: [[19.2183, 72.9781], [19.25, 72.98], [19.2939, 72.9897]] });
    let t!: ReturnType<typeof create>;
    await act(async () => {
      t = create(<Probe ride={straightRide(id)} />);
    });
    expect(rendered[0].length).toBe(2); // straight line first — the card never waits on the network
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mockRequestRoute).toHaveBeenCalledWith(expect.objectContaining({ group_id: 'hero-r1' }));
    expect(rendered[rendered.length - 1].length).toBe(3); // the real road path
    t.unmount();
  });

  it('serves the second card of the same ride from the session cache without refetching', async () => {
    const id = 'r2';
    mockRequestRoute.mockResolvedValue({ path_points: [[19.2, 72.97], [19.29, 72.99]] });
    let t!: ReturnType<typeof create>;
    await act(async () => {
      t = create(<Probe ride={straightRide(id)} />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const calls = mockRequestRoute.mock.calls.length;
    await act(async () => {
      t.update(<Probe ride={straightRide(id)} />);
    });
    expect(mockRequestRoute.mock.calls.length).toBe(calls);
    expect(rendered[rendered.length - 1].length).toBe(2);
    t.unmount();
  });

  it('two cards of the same ride share one in-flight request', async () => {
    const id = 'r4';
    mockRequestRoute.mockResolvedValue({ path_points: [[19.2, 72.97], [19.29, 72.99]] });
    let t!: ReturnType<typeof create>;
    await act(async () => {
      t = create(
        <>
          <Probe ride={straightRide(id)} />
          <Probe ride={straightRide(id)} />
        </>,
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mockRequestRoute.mock.calls.length).toBe(1);
    t.unmount();
  });

  it('keeps the saved road path when the ride has one (no request at all)', async () => {
    const withRoad = straightRide();
    (withRoad as Ride & { route_stats?: unknown }).route_stats = {
      distance_km: 12, eta_minutes: 20, safety_score: 1, path: [{ lat: 19.2, lng: 72.97 }, { lat: 19.25, lng: 72.98 }, { lat: 19.29, lng: 72.99 }],
    };
    let t!: ReturnType<typeof create>;
    await act(async () => {
      t = create(<Probe ride={withRoad} />);
    });
    expect(rendered[0].length).toBe(3);
    expect(mockRequestRoute).not.toHaveBeenCalled();
    t.unmount();
  });

  it('pathFromRoute drops malformed pairs', () => {
    expect(pathFromRoute([[19.1, 72.8], [null as never, 72.8], ['x' as never, 'y' as never], [19.2, 72.9]])).toEqual([
      { lat: 19.1, lng: 72.8 },
      { lat: 19.2, lng: 72.9 },
    ]);
  });
});
