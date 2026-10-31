/**
 * An always-valid empty GeoJSON FeatureCollection.
 *
 * MapLibre React Native's ShapeSource crashes (GeoJsonSource with a null url) when it is
 * rendered without a `shape`/`url` — and the map overlays legitimately have no data yet on
 * the first render (no route, no riders, no hazards). Passing this keeps the source valid
 * until the real geometry arrives.
 */
export const EMPTY_FEATURE_COLLECTION = {
  type: 'FeatureCollection' as const,
  features: [] as unknown[],
};
