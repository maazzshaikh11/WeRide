/**
 * The map header of a ride ticket: a crisp on-device sketch of the route (the saved road geometry when the ride
 * has one, else start → stops → destination). Drawn locally — no tile API, no key, and it works offline.
 */
import React from 'react';
import { View } from 'react-native';
import { MapSketch } from '../../../ui';
import type { LatLng } from '../../../utils/mapFit';

export default function TicketMap({ points, height = 158 }: { points: LatLng[]; height?: number }) {
  return (
    <View style={{ height, overflow: 'hidden' }} testID="ticket-map" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <MapSketch points={points} height={height} />
    </View>
  );
}
