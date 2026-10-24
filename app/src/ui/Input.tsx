/**
 * Code entry: CodeBoxes (the readout — six boxes, the active one ringed in `ink`) and Keypad (the 3×4 digit pad
 * used for the SMS code). They are controlled: the screen owns the string.
 *
 * There is deliberately NO letter keypad: codes are typed on the phone's own keyboard (the app must not draw a
 * keyboard of its own), so a code screen shows an input over the boxes.
 */
import React from 'react';
import { StyleProp, Text, View, ViewStyle } from 'react-native';
import { useResponsive } from '../theme/responsive';
import { useStyles, useTheme } from '../theme/ThemeProvider';
import { CAP } from '../theme/textPolicy';
import Icon from './Icon';
import PressableScale from './PressableScale';

export function CodeBoxes({ value, length = 6, height = 64, fontSize = 28, error, style, testID }: {
  value: string; length?: number; height?: number; fontSize?: number; error?: boolean; style?: StyleProp<ViewStyle>; testID?: string;
}) {
  const { colors, type } = useTheme();
  return (
    <View style={[{ flexDirection: 'row', gap: 8, justifyContent: 'space-between' }, style]} testID={testID} accessibilityLabel={`Code, ${value.length} of ${length} entered`}>
      {Array.from({ length }, (_, i) => {
        const active = i === value.length;
        return (
          <View
            key={i}
            style={{
              flex: 1, height, borderRadius: 16, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center',
              borderWidth: active ? 3 : 1.5, borderColor: error ? colors.bad : active ? colors.ink : colors.line2,
            }}
          >
            <Text style={[type.num, { fontSize, lineHeight: fontSize + 4, color: colors.ink }]} maxFontSizeMultiplier={CAP.fixed}>{value[i] ?? ''}</Text>
          </View>
        );
      })}
    </View>
  );
}

type KeyProps = { label: React.ReactNode; onPress: () => void; a11y: string; flex?: number; h: number; radius: number; soft?: boolean; fontSize: number; testID?: string };
function KeyBtn({ label, onPress, a11y, flex, h, radius, soft, fontSize, testID }: KeyProps) {
  const { colors, type } = useTheme();
  return (
    <PressableScale
      onPress={onPress}
      haptic="tap"
      scaleTo={0.94}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      testID={testID}
      style={{ ...(flex === undefined ? { alignSelf: 'stretch' as const } : { flex }), height: h, borderRadius: radius, alignItems: 'center', justifyContent: 'center', backgroundColor: soft ? colors.card2 : colors.card, borderWidth: 1.5, borderColor: colors.line }}
    >
      {typeof label === 'string' ? <Text style={[type.num, { fontSize, lineHeight: fontSize + 4, color: colors.ink }]} maxFontSizeMultiplier={CAP.fixed}>{label}</Text> : label}
    </PressableScale>
  );
}

/** 3×4 digit pad (demo `otpkeys`). */
export function Keypad({ onKey, onBackspace }: { onKey: (d: string) => void; onBackspace: () => void }) {
  const { colors } = useTheme();
  const { usableHeight } = useResponsive();
  // The pad is pinned at the bottom of its screen: on short screens it must leave room for the code above it.
  // 62 pt keys on a regular phone; 54 / 44 pt (never under 44) as the usable height shrinks.
  const keyH = usableHeight < 560 ? 44 : usableHeight < 700 ? 54 : 62;
  const gap = usableHeight < 700 ? 6 : 8;
  const s = useStyles(() => ({ cell: { width: '31.6%' } }));
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'];
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap }} testID="keypad">
      {keys.map((k, i) =>
        k === '' ? (
          <View key={i} style={s.cell} />
        ) : (
          <View key={i} style={s.cell}>
            <KeyBtn
              label={k === 'del' ? <Icon name="back" size={24} color={colors.ink} /> : k}
              a11y={k === 'del' ? 'Delete' : k}
              onPress={() => (k === 'del' ? onBackspace() : onKey(k))}
              h={keyH} radius={16} fontSize={keyH < 54 ? 22 : 26}
            />
          </View>
        ),
      )}
    </View>
  );
}

