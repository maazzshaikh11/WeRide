import { createPathIndex, distanceAlongPathKm, distanceToSegmentM } from '../src/utils/routeGeo';

describe('full-route spatial index', () => {
  it('matches exhaustive projection on winding, overlapping and degenerate routes', () => {
    const path = Array.from({ length: 2200 }, (_, i) => ({
      lat: 19 + Math.sin(i / 31) * 0.04 + i * 0.00002,
      lng: 72 + Math.cos(i / 47) * 0.05,
    }));
    path[90] = path[89];
    const index = createPathIndex(path);
    for (let i = 0; i < 80; i++) {
      const p = { lat: 19 + Math.sin(i * 7) * 0.09, lng: 72 + Math.cos(i * 13) * 0.09 };
      const result = index.nearest(p)!;
      expect(result.alongM / 1000).toBeCloseTo(distanceAlongPathKm(path, p)!, 7);
      let best = Infinity;
      let nearest = -1;
      for (let j = 0; j < path.length - 1; j++) {
        const d = distanceToSegmentM(p, path[j], path[j + 1]);
        if (d < best) { best = d; nearest = j; }
      }
      expect(result.index).toBe(nearest);
    }
  });
  it('handles paths without segments', () => {
    expect(createPathIndex([]).nearest({ lat: 0, lng: 0 })).toBeNull();
  });
});
