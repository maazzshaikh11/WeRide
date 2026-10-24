/**
 * The rider's own marker on the live map: a NAVIGATOR — an arrow that points
 * where the rider is going — with the distance to the nearest crew member
 * floating to its right.
 *
 * It used to be a round "YOU" avatar, which reads as "a dot on the map" instead
 * of "the direction I am riding". Google Maps draws a heading arrow here, and so
 * do we: the arrow is rotated by the rider's heading, so the direction of travel
 * is obvious at a glance.
 *
 * The label lives inside the same map marker as the arrow, so it moves with it.
 * A transparent spacer of the same width on the left keeps the arrow itself
 * centred on the coordinate.
 */
import React from 'react';
import { Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useStyles, useTheme } from '../../../theme/ThemeProvider';
import { CAP } from '../../../theme/textPolicy';

export const GAP_LABEL_W = 68;
export const LIVE_AVATAR_SIZE = 40;

/** The arrow points "up" at 0°, so the rotation is the heading itself. */
export function headingRotation(headingDeg: number | null | undefined): number {
  if (headingDeg == null || !Number.isFinite(headingDeg)) return 0;
  return ((headingDeg % 360) + 360) % 360;
}

export default function LiveAvatar({ label, talking, headingDeg }: { label: string | null; talking?: boolean; headingDeg?: number | null }) {
  const { road } = useTheme();
  const s = useStyles(({ road: r, roadType: t }) => ({
    row: { flexDirection: 'row', alignItems: 'center' },
    spacer: { width: GAP_LABEL_W },
    labelSlot: { width: GAP_LABEL_W, alignItems: 'flex-start', paddingLeft: 8 },
    // demo `.ld .gp`: mono 12, ink on the page colour at 78%
    label: {
      ...t.num, fontSize: 12, lineHeight: 14,
      color: r.ink, backgroundColor: r.bg + 'C7', paddingVertical: 2, paddingHorizontal: 5, borderRadius: 5, overflow: 'hidden',
    },
    puck: { width: LIVE_AVATAR_SIZE, height: LIVE_AVATAR_SIZE, alignItems: 'center', justifyContent: 'center' },
    ring: { position: 'absolute', width: LIVE_AVATAR_SIZE + 6, height: LIVE_AVATAR_SIZE + 6, borderRadius: (LIVE_AVATAR_SIZE + 6) / 2, borderWidth: 3, borderColor: r.bg },
    // a green ring while the push-to-talk key is held
    talkRing: { borderColor: r.ok },
  }));
  const rotation = headingRotation(headingDeg);
  return (
    <View style={s.row} pointerEvents="none" testID="live-avatar" accessible accessibilityLabel={label ? `You. Nearest rider ${label} away` : 'You'}>
      <View style={s.spacer} />
      <View style={s.puck}>
        <View style={[s.ring, talking && s.talkRing]} testID={talking ? 'live-avatar-talking' : undefined}>
          {/* The navigator arrow: a triangle pointing up, rotated by the heading. */}
          <View style={{ transform: [{ rotate: `${rotation}deg` }] }}>
            <Svg width={LIVE_AVATAR_SIZE - 4} height={LIVE_AVATAR_SIZE - 4} viewBox="0 0 36 36">
              <Path
                d="M18 3 L31 31 L18 24 L5 31 Z"
                fill={road.pri}
                stroke={road.ink}
                strokeWidth={2}
                strokeLinejoin="round"
              />
            </Svg>
          </View>
        </View>
      </View>
      <View style={s.labelSlot}>
        {label ? (
          <Text style={s.label} numberOfLines={1} testID="live-gap-label" maxFontSizeMultiplier={CAP.fixed}>
            {label}
          </Text>
        ) : null}
      </View>
    </View>
  );
}
