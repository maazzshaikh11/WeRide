# WeRide — motion mockup v2

Open `design/motion-mockup.html` in a browser. No server, no build.

The mockup uses the app's real fonts, palette and `Motion` timings, and the three
real screens: Ride home, Live ride, Crews. Every idea is a switch in the right
panel, so you can turn one on at a time and judge it alone.

**All off = the app exactly as it is today.** That is the comparison to make.

## Where the ideas come from

| Source | What was taken |
| --- | --- |
| **origin.fit** (CrossFit gym site) | Huge uppercase display type, scrolling ticker bands, numbered step lists, big stats bands, hard edges |
| **21st.dev** (component libraries) | Pill-morph dock, spotlight cards, progressive blur, sliding-number odometer, shimmer rim, text scramble |
| **dribbble** (mobile interaction reels) | Rubber-band sheet, morphing FAB, success burst, scroll reveal, liquid SOS fill, parallax header, magnetic icons |

origin.fit is a marketing site, not a product UI — only its *type and rhythm*
carried over, not its layout. 21st.dev is web-first; the patterns kept are the
ones that survive a 390 pt touch screen with no pointer.

## The 17 ideas

### origin.fit — editorial

| # | Idea | Where it ships | Cost |
| --- | --- | --- | --- |
| A1 | **Ticker band** — ride facts scroll continuously under the greeting | Ride home | S · a `Reanimated` loop on one `Text` row |
| A2 | **Count-up stats** — 70 / 6 / 86 count from 0 on appear | Ride home, Crews | S · one `useEffect` + `withTiming` |
| A3 | **Numbered steps** — outlined numerals fill yellow as they scroll into view | Ride home | S · `onViewableItemsChanged` or a scroll listener |
| A4 | **Uppercase display** — 52 pt Black headings, tight leading | All screens | XS · `typography.ts` variant only, no motion |

### 21st.dev — component libraries

| # | Idea | Where it ships | Cost |
| --- | --- | --- | --- |
| B1 | **Pill-morph dock** — active tab expands into a labelled pill, others collapse to icons | Tab bar | M · replaces `GarageTabBar` well; width animates |
| B2 | **Spotlight card** — soft radial highlight follows the finger across a card | Ride home, Crews | S · `LinearGradient` + press position |
| B3 | **Progressive blur** — content dissolves under the status bar and dock | All scroll screens | S · gradient overlays, no blur API needed |
| B4 | **Sliding digits** — each digit rolls to its new value | Live speed, stats | M · digit columns in `Animated.View` |
| B5 | **Shimmer rim** — highlight travels around the live card's border | Live ride | M · masked gradient sweep, needs `MaskedView` |
| B6 | **Text scramble** — the LIVE badge decodes from noise | Live ride, headers | S · interval that swaps glyphs |

### dribbble — app micro-interactions

| # | Idea | Where it ships | Cost |
| --- | --- | --- | --- |
| C1 | **Rubber-band sheet** — sheet overshoots its stop and springs back | All sheets | S · `withSpring` overshoot, already close |
| C2 | **Morphing FAB** — `+` rotates into `×` as its sheet opens | Ride home | S · rotate + radius on one shared value |
| C3 | **Success burst** — short strokes fly out from the control that completed | RSVP, signal, hazard | S · 8 views, one shared progress |
| C4 | **Scroll reveal** — sections clip and slide in as they cross the fold | Ride home, Crews | S · `entering` on `Animated.View` |
| C5 | **Liquid SOS fill** — the SOS fills bottom-up with a scalloped edge | Live ride | M · masked view; the ring version was dropped (see below) |
| C6 | **Parallax header** — the greeting drifts and fades on scroll | Ride home | S · `useAnimatedScrollHandler` |
| C7 | **Magnetic icons** — icons lift toward the finger on press | All icon buttons | XS · scale + translate in `PressableScale` |

## What to judge hardest

A1, A2 and B1 add **structure**, not just motion. They change what is on the
screen, so they are the ones that need a real opinion. Everything else is
reversible polish.

## Two things the mockup proves are bad

- **A ring around SOS.** The control is wide and short, so a circular progress
  ring either leaves dead space or clips. The liquid fill reads better at that
  aspect ratio; the ring was cut.
- **Ticker + stats band on the same screen.** Both are full-bleed bands; stacked
  they eat 90 pt of a 844 pt screen. Ship one per screen.

## Recommended order

1. **Ship first, cheap:** A4, C7, C1, C3, B3, C4 — small, additive, no layout change.
2. **Then the live-ride feel:** B4, B5, C5 — this is where the app feels most alive.
3. **Then the look:** A1, A2, A3, B1, B2, B6 — these need design sign-off.
4. **Last:** C6 — cheap, but it fights the sticky header if the scroll refactor lands first.

## Implementation notes

- All timings read from `app/src/ui/motion.ts` (`press`, `enter`, spring
  `friction: 7 / tension: 160`). Do not invent a second motion language.
- `useReducedMotion` already exists — every idea here must no-op when it is on.
  The mockup mirrors this with the `reduced` class.
- The panel's speed slider maps to `--m`; in the app the equivalent is a single
  duration constant, not a user setting.
- Nothing under `app/` has been changed. This is a review artefact only.
