/**
 * TurnGuide — the live turn-by-turn banner ("Turn right onto Ghodbunder Road · in 250 m").
 *
 * Sits below the header plate. Backed entirely by REAL Mapbox maneuvers (the
 * route's `turn_steps`); when the route has none (degraded straight-line) or the
 * rider is past every maneuver, it renders nothing — never a made-up prompt.
 */
import React from 'react';
import { Text, View } from 'react-native';
import { useRouteStore } from '@routing/client/routeStore';
import { useStyles, useTheme } from '../../../theme/ThemeProvider';
import { Icon, IconName } from '../../../ui';
import { formatTurnDistance, navigationHeading, nextTurn, turnIconForAngle } from '../../../utils/routeProgress';
import type { TurnStep } from '../../../models/routeResponse';
import { CAP } from '../../../theme/textPolicy';

/**
 * The arrow glyph for a maneuver.
 *
 * The live banner decides the arrow from the GEOMETRY of the drawn route (the
 * signed turn angle) — a provider's maneuver string cannot say "right"
 * reliably, and only the geometry matches the line on screen. The route sheet
 * (no live position) falls back to the modifier text.
 */
export function turnIcon(step: TurnStep, angleDeg?: number | null): IconName {
  const t = (step.maneuverType ?? '').toLowerCase();
  const m = (step.modifier ?? '').toLowerCase();
  // Providers spell it "uturn", "u-turn" or only say it in the instruction
  // ("Make a U-turn onto …"). The geometry alone is not enough: a U-turn drawn as
  // two 90° bends scored as a plain right turn and the rider saw a right arrow.
  const text = `${t} ${m} ${step.instruction ?? ''}`.toLowerCase();
  if (/u[\s-]?turn|make a u\b|reverse direction/.test(text)) return 'auturn';
  if (t === 'arrive') return 'pin';
  if (t === 'roundabout' || t === 'rotary' || t === 'exit roundabout' || t === 'roundabout turn' || m.includes('roundabout')) return 'aroundb';
  if (angleDeg != null) return turnIconForAngle(angleDeg);
  if (m.includes('left')) return 'aleft';
  if (m.includes('right')) return 'aright';
  return 'aup'; // straight / continue / merge / fork / ramps, and depart (which nextTurn skips)
}

export default function TurnGuide() {
  const route = useRouteStore((s) => s.route);
  const pos = useRouteStore((s) => s.lastValidLocation);
  const { road } = useTheme();
  const styles = useStyles(({ colors: c, type: t }) => ({
    wrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      alignSelf: 'center',
      backgroundColor: c.card,
      borderWidth: 2,
      borderColor: c.line2,
      borderRadius: 18,
      paddingVertical: 10,
      paddingHorizontal: 16,
      maxWidth: '100%',
    },
    disk: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.bg,
    },
    text: { flexShrink: 1 },
    instruction: { ...t.label, color: c.ink, textTransform: 'none', fontSize: 17, lineHeight: 22, letterSpacing: 0 },
    chip: { ...t.smStrong, color: c.pri, marginTop: 2, fontSize: 13.5, lineHeight: 18 },
  }));

  const guide = nextTurn(route?.path_points, pos, route?.turn_steps,
    pos ? navigationHeading(pos.speed_mps, pos.heading_deg) : null);
  if (!guide) return null;

  return (
    <View style={styles.wrap} pointerEvents="none" accessibilityLiveRegion="polite" testID="turn-guide">
      <View style={styles.disk}>
        <Icon name={turnIcon(guide.step, guide.angleDeg)} size={26} color={road.pri} />
      </View>
      <View style={styles.text}>
        <Text numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={CAP.hud} style={styles.instruction}>
          {guide.step.instruction || 'Next maneuver'}
        </Text>
        <Text style={styles.chip} maxFontSizeMultiplier={CAP.hud}>{formatTurnDistance(guide.distanceM)}</Text>
      </View>
    </View>
  );
}

