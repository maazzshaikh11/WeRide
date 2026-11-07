/** B3.2 — rider strip ordering, gap, SOS pinning, overflow, solo. */
import { riderStrip } from '../src/screens/map/live/liveGeometry';

const ROUTE: Array<[number, number]> = [
  [18.52, 73.85],
  [18.53, 73.85],
  [18.54, 73.85],
];
const at = (northM: number) => ({ lat: 18.52 + northM / 111_320, lng: 73.85 });
const rider = (id: string, northM: number) => ({ riderId: id, location: at(northM) });

describe('riderStrip', () => {
  it('orders leader-first by along-route position and reports the gap', () => {
    const { entries } = riderStrip(at(1000), [rider('behind', 900), rider('leader', 1600), rider('mid', 1200)], ROUTE, []);
    expect(entries.map((e) => e.riderId)).toEqual(['leader', 'mid', 'behind']);
    expect(Math.round(entries[0].gapM)).toBe(600);
    expect(Math.round(entries[2].gapM)).toBe(100);
  });

  it('pins SOS riders first and flags them', () => {
    const { entries } = riderStrip(at(1000), [rider('leader', 1600), rider('sos', 800)], ROUTE, ['sos']);
    expect(entries[0]).toMatchObject({ riderId: 'sos', sos: true });
    expect(entries[1].sos).toBe(false);
  });

  it('falls back to straight-line gap off route and puts off-route riders last', () => {
    const off = { lat: 18.52, lng: 73.87 }; // ~2 km east of the line
    const { entries } = riderStrip(at(1000), [{ riderId: 'off', location: off }, rider('on', 1200)], ROUTE, []);
    expect(entries.map((e) => e.riderId)).toEqual(['on', 'off']);
    expect(entries[1].alongM).toBeNull();
    expect(entries[1].gapM).toBeGreaterThan(1000);
  });

  it('collapses beyond 8 and hides on a solo ride', () => {
    const many = Array.from({ length: 10 }, (_, i) => rider(`r${i}`, 1000 + i * 10));
    const { entries, overflow } = riderStrip(at(1000), many, ROUTE, []);
    expect(entries).toHaveLength(8);
    expect(overflow).toBe(2);
    expect(riderStrip(at(0), [], ROUTE, [])).toEqual({ entries: [], overflow: 0 });
  });
});
