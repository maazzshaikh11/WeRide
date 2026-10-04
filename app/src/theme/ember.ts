/**
 * Ember design tokens — FINAL APPROVED UI/UX spec (weride-e2e-demo.html).
 *
 * Presentation-layer only. Independent of theme.ts (owned by Person C);
 * nothing here imports from or mutates the existing design system.
 * Custom fonts are bundled under app/assets/fonts (see react-native.config.js):
 * file names are the PostScript names, which resolve on both platforms.
 */

/** Ember surface + text palette (prototype :root). */
export const EmberColors = {
  bg0: '#05070B',
  bg1: '#0A0E14',
  bg2: '#101722',
  bg3: '#16202E',

  hair: 'rgba(148,178,208,0.13)',
  hair2: 'rgba(148,178,208,0.22)',

  ember: '#FF4D00',
  emberDeep: '#C23A00',
  emberSoft: 'rgba(255,77,0,0.13)',

  go: '#2FD180',
  goSoft: 'rgba(47,209,128,0.13)',

  ice: '#5EB2FF',
  iceSoft: 'rgba(94,178,255,0.13)',

  warn: '#FFB020',
  warnSoft: 'rgba(255,176,32,0.13)',

  danger: '#FF3B5C',
  dangerSoft: 'rgba(255,59,92,0.13)',

  t1: '#F2F6FA',
  t2: '#93A3B5',
  t3: '#5D6E82',
} as const;

/** Ember border-radius scale (prototype :root). */
export const EmberRadius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 22,
  pill: 99,
} as const;

/**
 * Ember font families. Names match the bundled .ttf file names
 * (PostScript names), same convention as the existing theme.
 */
export const EmberFonts = {
  display: 'SpaceGrotesk-Bold',
  displaySemiBold: 'SpaceGrotesk-SemiBold',
  displayMedium: 'SpaceGrotesk-Medium',
  displayRegular: 'SpaceGrotesk-Regular',
  ui: 'Inter-Regular',
  uiMedium: 'Inter-Medium',
  uiSemiBold: 'Inter-SemiBold',
  uiBold: 'Inter-Bold',
  mono: 'JetBrainsMono-Regular',
  monoMedium: 'JetBrainsMono-Medium',
  monoBold: 'JetBrainsMono-Bold',
} as const;

/** Ember type scale (sizes/weights/tracking from the prototype). */
export const EmberType = {
  splashTitle: { fontFamily: EmberFonts.display, fontSize: 52, letterSpacing: 0.5 },
  showcaseTitle: { fontFamily: EmberFonts.display, fontSize: 44, lineHeight: 45 },
  topbarTitle: { fontFamily: EmberFonts.display, fontSize: 24, letterSpacing: 0.2 },
  sheetTitle: { fontFamily: EmberFonts.display, fontSize: 22 },
  rideTitle: { fontFamily: EmberFonts.display, fontSize: 19, letterSpacing: 0.2 },
  liveTitle: { fontFamily: EmberFonts.display, fontSize: 18 },
  turnTitle: { fontFamily: EmberFonts.display, fontSize: 21, letterSpacing: 0.4 },
  sosCount: { fontFamily: EmberFonts.display, fontSize: 88, lineHeight: 88 },
  body: { fontFamily: EmberFonts.ui, fontSize: 14 },
  bodySm: { fontFamily: EmberFonts.ui, fontSize: 13.5 },
  button: { fontFamily: EmberFonts.ui, fontSize: 15, fontWeight: '700' as const },
  klabel: {
    fontFamily: EmberFonts.mono,
    fontSize: 10,
    letterSpacing: 1.8,
    textTransform: 'uppercase' as const,
  },
  eyebrow: {
    fontFamily: EmberFonts.mono,
    fontSize: 10,
    letterSpacing: 2,
    textTransform: 'uppercase' as const,
  },
  badge: { fontFamily: EmberFonts.mono, fontSize: 9.5, fontWeight: '700' as const, letterSpacing: 1 },
  livePill: { fontFamily: EmberFonts.mono, fontSize: 10, fontWeight: '700' as const, letterSpacing: 1.2 },
  codeBig: { fontFamily: EmberFonts.monoBold, fontSize: 34, fontWeight: '700' as const, letterSpacing: 10 },
  statValue: { fontFamily: EmberFonts.display, fontSize: 21, fontWeight: '700' as const },
  statMono: { fontFamily: EmberFonts.mono, fontSize: 17, fontWeight: '700' as const },
} as const;

/** Avatar gradient pairs (prototype .avatar g2/g3/g4). */
export const EmberAvatarGradients = {
  ember: ['#FF4D00', '#C23A00'],
  ice: ['#5EB2FF', '#2B6FD1'],
  go: ['#2FD180', '#189A5C'],
  warn: ['#FFB020', '#C77F0A'],
} as const;

/** Ember motion durations (ms) matching prototype view/sheet easing. */
export const EmberMotion = {
  viewIn: 340,
  fadeUp: 420,
  sheet: 320,
  scrim: 240,
  toast: 280,
  press: 140,
} as const;
