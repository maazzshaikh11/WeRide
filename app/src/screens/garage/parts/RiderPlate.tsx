/**
 * The RIDER PLATE on Me (demo: label, name 27, "bike ∙ style", logo 52). Brand ember orange, not road yellow.
 */
import React from 'react';
import { Text, View } from 'react-native';
import { Plates } from '../../../theme/palettes';
import { useStyles, useTheme } from '../../../theme/ThemeProvider';
import { Icon, PressableScale } from '../../../ui';

export default function RiderPlate({ name, detail, ridingStyle, stats, onScan }: { name: string; detail?: string; ridingStyle?: string; stats?: string[]; onScan?: () => void }) {
  const { type } = useTheme();
  const p = Plates.ember;
  const s = useStyles(() => ({
    plate: { borderRadius: 22, paddingVertical: 22, paddingHorizontal: 22, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14, backgroundColor: p.bg },
    rim: { position: 'absolute', top: 5, left: 5, right: 5, bottom: 5, borderRadius: 17, borderWidth: 1.5, borderColor: p.rim, opacity: 0.72 },
    text: { flex: 1, minWidth: 0 },
    // Just the WR mark sits on black so it reads on the orange plate.
    logoBox: { width: 58, height: 58, borderRadius: 16, backgroundColor: '#14140F', alignItems: 'center', justifyContent: 'center' },
  }));
  return (
    <View style={[s.plate, stats && { flexWrap: 'wrap' }]} testID="rider-plate">
      <View style={s.text}>
        <Text style={[type.label, { color: p.fg, opacity: 0.6 }]}>RIDER PLATE</Text>
        <Text style={[type.plateTitle, { color: p.fg, fontSize: 27, lineHeight: 32, marginTop: 8 }]} numberOfLines={1}>{name.toUpperCase()}</Text>
        {detail ? <Text style={[type.plateSub, { color: p.fg, opacity: 0.85, marginTop: 4 }]} numberOfLines={1}>{detail}</Text> : null}
      </View>
      <View style={{ alignItems: 'center', gap: 8 }}>
        {ridingStyle ? <Text style={{ color: '#fff', backgroundColor: '#14140f', overflow: 'hidden', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4, fontWeight: '700', fontSize: 11 }}>{ridingStyle.toUpperCase()}</Text> : null}
        <PressableScale onPress={onScan} accessibilityRole="button" accessibilityLabel="Scan a crew invitation code" testID="rider-plate-scan" style={s.logoBox}>
          <Icon name="qr" size={36} color="#fff" />
        </PressableScale>
      </View>
      {stats ? <View style={{ width: '100%', flexDirection: 'row', gap: 8, marginTop: 4 }}>{stats.map((value) => <View key={value} style={{ flex: 1, padding: 10, borderRadius: 12, backgroundColor: '#df4200' }}><Text style={[type.smStrong, { color: '#171310' }]} numberOfLines={2}>{value}</Text></View>)}</View> : null}
      <View pointerEvents="none" style={s.rim} />
    </View>
  );
}
