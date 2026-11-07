/** The ride thumbnail requests an Ola bounds-mode image and draws our own route on top. */
import { projectRoute, routeBbox, sampleRoute, staticMapUrl } from '../src/screens/garage/parts/TicketMap';

const P = [
  { lat: 19.15, lng: 72.83 },
  { lat: 19.16, lng: 72.84 },
  { lat: 19.17, lng: 72.85 },
];

describe('TicketMap static map', () => {
  it('fits the route in a box whose Mercator aspect matches the card', () => {
    const box = routeBbox(P, 2)!;
    expect(box).not.toBeNull();
    const merc = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
    const dx = ((box.maxLng - box.minLng) * Math.PI) / 180;
    const dy = merc(box.maxLat) - merc(box.minLat);
    expect(dx / dy).toBeCloseTo(2, 2);
    // The route sits inside its own box.
    expect(box.minLng).toBeLessThan(72.83);
    expect(box.maxLng).toBeGreaterThan(72.85);
    expect(box.minLat).toBeLessThan(19.15);
    expect(box.maxLat).toBeGreaterThan(19.17);
  });

  it('projects the box centre to the card centre and corners to the edges', () => {
    const box = routeBbox(P, 2)!;
    const merc = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
    const latOf = (y: number) => ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI;
    const midLat = latOf((merc(box.minLat) + merc(box.maxLat)) / 2);
    const [c] = projectRoute([{ lat: midLat, lng: (box.minLng + box.maxLng) / 2 }], box, 300, 150);
    expect(c.x).toBeCloseTo(150, 3);
    expect(c.y).toBeCloseTo(75, 3);
    const [nw] = projectRoute([{ lat: box.maxLat, lng: box.minLng }], box, 300, 150);
    expect(nw.x).toBeCloseTo(0, 3);
    expect(nw.y).toBeCloseTo(0, 3);
  });

  it('builds a bounds-mode proxy URL with device-pixel size and style', () => {
    const url = staticMapUrl(routeBbox(P, 2)!, 720, 360, 'dark')!;
    expect(url).toContain('/staticmap?bbox=');
    expect(url).toContain('&w=720');
    expect(url).toContain('&h=360');
    expect(url).toContain('style=dark');
    expect(url).not.toContain('path=');
  });

  it('returns null without a usable route or size', () => {
    expect(routeBbox([P[0]], 2)).toBeNull();
    expect(staticMapUrl(routeBbox(P, 2)!, 40, 20, 'light')).toBeNull();
  });

  it('samples a long track down to the cap, keeping both ends', () => {
    const many = Array.from({ length: 500 }, (_, i) => ({ lat: 19 + i * 1e-4, lng: 72 + i * 1e-4 }));
    const sampled = sampleRoute(many);
    expect(sampled.length).toBeLessThanOrEqual(51);
    expect(sampled[0]).toEqual(many[0]);
    expect(sampled[sampled.length - 1]).toEqual(many[many.length - 1]);
  });
});
