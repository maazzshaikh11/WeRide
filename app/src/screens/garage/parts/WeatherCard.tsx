/** Current conditions under the Ride tab greeting. */
import React from 'react';
import { Text, View } from 'react-native';
import type { Units } from '../../../models/domain';
import { useStyles } from '../../../theme/ThemeProvider';
import { Card, IconWell } from '../../../ui';
import type { IconName } from '../../../ui';
import { formatSpeed } from '../../../utils/units';
import { isDaylight, type Weather } from '../../../utils/weather';

function iconFor(w: Weather): IconName {
  if (w.fair) return isDaylight(w) ? 'sun' : 'moon';
  if (w.precipMm > 0 || (w.code != null && w.code >= 51)) return 'drop';
  return 'wind';
}

export function weatherLines(w: Weather, units: Units): { title: string; sub: string } {
  const parts: string[] = [];
  if (w.precipMm > 0) parts.push(`rain ${w.precipMm < 10 ? w.precipMm.toFixed(1) : Math.round(w.precipMm)} mm`);
  parts.push(`wind ${formatSpeed(w.windKmh, units)} ${units === 'mi' ? 'mph' : 'km/h'}`);
  if (w.sunrise) parts.push(`sunrise ${w.sunrise}`);
  return { title: `${Math.round(w.tempC)}° ∙ ${w.sky}`, sub: parts.join(' ∙ ') };
}

export default function WeatherCard({ weather, units }: { weather: Weather; units: Units }) {
  const styles = useStyles(({ colors: c, type: t }) => ({
    card: { backgroundColor: c.card, borderRadius: 18, paddingVertical: 9, paddingHorizontal: 12 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    text: { flex: 1, minWidth: 0 },
    condition: { ...t.smStrong },
    sub: { ...t.sm, marginTop: 2 },
    temperature: { ...t.num, fontSize: 23, lineHeight: 30 },
  }));
  const { sub } = weatherLines(weather, units);
  const temperature = Math.round(weather.tempC);
  return (
    <Card pad={false} style={styles.card} testID="weather-card">
      <View style={styles.row} accessible accessibilityLabel={`Weather: ${temperature} degrees Celsius. ${weather.sky}. ${sub}`}>
        <IconWell icon={iconFor(weather)} size={36} />
        <View style={styles.text}>
          <Text style={styles.condition} numberOfLines={2}>{weather.sky}</Text>
          <Text style={styles.sub} numberOfLines={2}>{sub}</Text>
        </View>
        <Text style={styles.temperature}>{`${temperature}°C`}</Text>
      </View>
    </Card>
  );
}
