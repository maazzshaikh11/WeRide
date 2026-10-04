/**
 * OnboardScreen — Ember value props (prototype v-onboard).
 * Three pager slides with dots; Next / Get started / Skip all lead to Auth.
 * Copy matches the approved prototype; no backend involved.
 */
import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { EmberColors, EmberFonts, EmberRadius } from '../../theme/ember';
import EmberButton from '../../components/ember/EmberButton';

const SLIDES = [
  {
    glyph: '◎',
    title: 'See every rider,\nlive on one map.',
    text: 'Verified 1 Hz GPS keeps your whole crew on screen — no more "where are you?" calls mid-ride.',
  },
  {
    glyph: '⚠',
    title: 'Hazards & SOS,\nbuilt for the road.',
    text: 'One tap warns the whole crew about a pothole. Hold SOS and your live location reaches everyone who matters.',
  },
  {
    glyph: '⑂',
    title: 'Routes that keep\nyou together.',
    text: 'Safety-scored routes with live per-rider ETAs — the pack never splits without you knowing.',
  },
];

export default function OnboardScreen({ navigation }: any) {
  const [index, setIndex] = useState(0);
  const slide = SLIDES[index];
  const last = index === SLIDES.length - 1;

  const goAuth = () => navigation.replace('Auth');

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.body}>
        <View style={styles.art}>
          <Text style={styles.artGlyph}>{slide.glyph}</Text>
        </View>
        <Text style={styles.title}>{slide.title}</Text>
        <Text style={styles.text}>{slide.text}</Text>
        <View style={styles.dots}>
          {SLIDES.map((_, i) => (
            <View key={i} style={[styles.dot, i === index && styles.dotOn]} />
          ))}
        </View>
      </View>
      <View style={styles.foot}>
        <EmberButton
          title={last ? 'Get started' : 'Next'}
          onPress={() => (last ? goAuth() : setIndex(index + 1))}
          accessibilityLabel={last ? 'Get started' : 'Next onboarding slide'}
        />
        <EmberButton title="Skip" variant="quiet" onPress={goAuth} accessibilityLabel="Skip onboarding" />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: EmberColors.bg1 },
  body: { flex: 1, justifyContent: 'center', paddingHorizontal: 30 },
  art: {
    height: 230,
    borderRadius: EmberRadius.xl,
    backgroundColor: EmberColors.bg2,
    borderWidth: 1,
    borderColor: EmberColors.hair,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  artGlyph: { fontSize: 72, color: EmberColors.ember },
  title: {
    fontFamily: EmberFonts.display,
    fontSize: 30,
    fontWeight: '700',
    lineHeight: 35,
    color: EmberColors.t1,
    marginTop: 26,
  },
  text: { fontFamily: EmberFonts.ui, fontSize: 14, lineHeight: 24, color: EmberColors.t2, marginTop: 10 },
  dots: { flexDirection: 'row', gap: 8, justifyContent: 'center', marginVertical: 22 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: EmberColors.bg3 },
  dotOn: { width: 26, borderRadius: 5, backgroundColor: EmberColors.ember },
  foot: { paddingHorizontal: 24, paddingBottom: 44 },
});
