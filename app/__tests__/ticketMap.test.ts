/** The ride thumbnail lays satellite tiles under our own route drawing. */
import { projectRoute, routeBbox, sampleRoute, satelliteTiles } from '../src/screens/garage/parts/TicketMap';

const P = [
  { lat: 19.15, lng: 72.83 },
  { lat: 19.16, lng: 72.84 },
  { lat: 19.17, lng: 72.85 },
];

const merc = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

describe('TicketMap satellite tiles', () => {
  it('fits the route in a box whose Mercator aspect matches the card', () => {
    const box = routeBbox(P, 2)!;
    const dx = ((box.maxLng - box.minLng) * Math.PI) / 180;
    const dy = merc(box.maxLat) - merc(box.minLat);
    expect(dx / dy).toBeCloseTo(2, 2);
    expect(box.minLng).toBeLessThan(72.83);
    expect(box.maxLng).toBeGreaterThan(72.85);
    expect(box.minLat).toBeLessThan(19.15);
    expect(box.maxLat).toBeGreaterThan(19.17);
  });

  it('projects the box centre to the card centre and corners to the edges', () => {
    const box = routeBbox(P, 2)!;
    const latOf = (y: number) => ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI;
    const midLat = latOf((merc(box.minLat) + merc(box.maxLat)) / 2);
    const [c] = projectRoute([{ lat: midLat, lng: (box.minLng + box.maxLng) / 2 }], box, 300, 150);
    expect(c.x).toBeCloseTo(150, 3);
    expect(c.y).toBeCloseTo(75, 3);
    const [nw] = projectRoute([{ lat: box.maxLat, lng: box.minLng }], box, 300, 150);
    expect(nw.x).toBeCloseTo(0, 3);
    expect(nw.y).toBeCloseTo(0, 3);
  });

  it('covers the whole card with tiles placed in card coordinates', () => {
    const box = routeBbox(P, 2)!;
    const tiles = satelliteTiles(box, 300, 150);
    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles.length).toBeLessThanOrEqual(9);
    const left = Math.min(...tiles.map((t) => t.left));
    const top = Math.min(...tiles.map((t) => t.top));
    const right = Math.max(...tiles.map((t) => t.left + t.size));
    const bottom = Math.max(...tiles.map((t) => t.top + t.size));
    expect(left).toBeLessThanOrEqual(0);
    expect(top).toBeLessThanOrEqual(0);
    expect(right).toBeGreaterThanOrEqual(300);
    expect(bottom).toBeGreaterThanOrEqual(150);
    // one shared zoom, inside Ola's native range
    expect(new Set(tiles.map((t) => t.z)).size).toBe(1);
    expect(tiles[0].z).toBeLessThanOrEqual(14);
    expect(tiles[0].z).toBeGreaterThanOrEqual(6);
  });

  it('steps the zoom down so a long ride stays within the tile budget', () => {
    const long = Array.from({ length: 20 }, (_, i) => ({ lat: 19, lng: 72 + i * 0.05 }));
    const tiles = satelliteTiles(routeBbox(long, 2)!, 300, 150);
    expect(tiles.length).toBeLessThanOrEqual(9);
    expect(tiles[0].z).toBeLessThan(14);
  });

  it('returns nothing without a usable route or size', () => {
    expect(routeBbox([P[0]], 2)).toBeNull();
    const box = routeBbox(P, 2)!;
    expect(satelliteTiles(box, 0, 150)).toEqual([]);
  });

  it('samples a long track down to the cap, keeping both ends', () => {
    const many = Array.from({ length: 500 }, (_, i) => ({ lat: 19 + i * 1e-4, lng: 72 + i * 1e-4 }));
    const sampled = sampleRoute(many);
    expect(sampled.length).toBeLessThanOrEqual(51);
    expect(sampled[0]).toEqual(many[0]);
    expect(sampled[sampled.length - 1]).toEqual(many[many.length - 1]);
  });
});
