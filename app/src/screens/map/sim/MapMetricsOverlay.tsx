/**
 * QA metrics overlay (M1.6): camera writes/s, overlaps, JS fps and crew paint
 * rate, sampled once a second. Rendered only in ENABLE_MAP_SIM builds.
 */
import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { mapMetrics } from '../../../services/mapDebugLog';

export default function MapMetricsOverlay({ visible }: { visible: boolean }): React.ReactElement | null {
  const [line, setLine] = useState('');
  const [prev, setPrev] = useState({ writes: 0, crewPaints: 0 });

  useEffect(() => {
    if (!visible) return undefined;
    const id = setInterval(() => {
      const m = mapMetrics();
      setPrev((p) => {
        setLine(
          `cam ${m.writes - p.writes}/s · overlap ${m.overlaps} · fps ${m.fps} · crew ${m.crewPaints - p.crewPaints}/s`,
        );
        return { writes: m.writes, crewPaints: m.crewPaints };
      });
    }, 1000);
    return () => clearInterval(id);
  }, [visible]);

  if (!visible) return null;
  return (
    <View
      pointerEvents="none"
      testID="map-metrics"
      style={{
        position: 'absolute',
        top: 4,
        left: 8,
        right: 8,
        zIndex: 60,
        backgroundColor: 'rgba(0,0,0,0.55)',
        borderRadius: 6,
        paddingVertical: 2,
        paddingHorizontal: 6,
      }}
    >
      <Text style={{ color: '#fff', fontSize: 11 }} numberOfLines={1}>
        {line || 'sim…'}
      </Text>
    </View>
  );
}
