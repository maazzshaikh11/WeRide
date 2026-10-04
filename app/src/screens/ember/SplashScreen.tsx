/**
 * SplashScreen — Ember brand moment (prototype v-splash).
 * Ember mark + wordmark, progress bar fills over 2.4s, then hands off
 * to Onboard. Pure presentation; navigation target is the real flow.
 */
import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { EmberColors, EmberFonts } from '../../theme/ember';

const SPLASH_MS = 2400;

export default function SplashScreen({ navigation }: any) {
  const bar = useRef(new Animated.Value(0)).current;
  const titleIn = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(titleIn, { toValue: 1, duration: 520, useNativeDriver: true }).start();
    Animated.timing(bar, { toValue: 1, duration: SPLASH_MS, useNativeDriver: false, easing: (t) => t }).start();
    const t = setTimeout(() => navigation.replace('Onboard'), SPLASH_MS + 300);
    return () => clearTimeout(t);
  }, [navigation, bar, titleIn]);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.center}>
        <Animated.View style={{ opacity: titleIn }}>
          <View style={styles.mark}>
            <Text style={styles.markGlyph}>W</Text>
          </View>
          <Text style={styles.title}>WeRide</Text>
          <Text style={styles.tag}>RIDE TOGETHER · ARRIVE TOGETHER</Text>
        </Animated.View>
      </View>
      <View style={styles.barWrap}>
        <View style={styles.track}>
          <Animated.View
            style={[
              styles.fill,
              { width: bar.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) },
            ]}
          />
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: EmberColors.bg1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 34 },
  mark: {
    width: 92,
    height: 92,
    borderRadius: 28,
    backgroundColor: EmberColors.ember,
    justifyContent: 'center',
    alignItems: 'center',
    alignSelf: 'center',
  },
  markGlyph: { fontFamily: EmberFonts.display, fontSize: 44, fontWeight: '700', color: '#0B0500' },
  title: {
    fontFamily: EmberFonts.display,
    fontSize: 52,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: EmberColors.t1,
    textAlign: 'center',
    marginTop: 26,
  },
  tag: {
    fontFamily: EmberFonts.ui,
    fontSize: 14,
    letterSpacing: 1,
    color: EmberColors.t2,
    textAlign: 'center',
    marginTop: 10,
  },
  barWrap: { paddingHorizontal: 34, paddingBottom: 54 },
  track: { height: 6, borderRadius: 4, backgroundColor: EmberColors.bg3, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4, backgroundColor: EmberColors.ember },
});
