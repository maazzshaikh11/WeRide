#!/usr/bin/env bash
# Demo-fiction scan gate — Phase 6 of docs/DEMO_UI_REAL_DATA_IMPLEMENTATION_PLAN.md.
#
# Fails if any fictional value from demo.html / WeRide_DEMO (1).html appears in
# PRODUCTION runtime code under app/src. Test fixtures (app/__tests__), the
# screenshot harness (app/scripts/screenshots) and the Firestore seed
# (infra/firebase/seed) are intentionally NOT scanned — those are the only
# allowed homes for demo-flavoured values.
#
# Comment-only lines and trailing `//` comments are stripped before matching,
# because design provenance ("from demo.html") is documented in comments all
# over the codebase and is not runtime data. A small explicit exception list
# covers the remaining known-legitimate occurrences (input placeholder hints);
# anything else fails the gate.
set -u

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SRC="$ROOT/app/src"

# Banned tokens: fictional names, crews, rides, codes, numbers and accents.
# (Plain place names like Lonavala/Khopoli are NOT banned: they are real
# geography that the live /route API and the geocoder legitimately handle.)
read -r -d '' PATTERN <<'EOF'
Arjun|Meera|Zoya|Ishan|Kabir|Kiran Sir|Hritika|Ujjwala|Keval|Ashok|Piyush
EOF
PATTERN="$(echo "$PATTERN" | tr '\n' '|')"
PATTERN="${PATTERN}Ghat Ghosts|Slow Rollers|Office Bikers|Sunrise Ghat|Mulshi Lake|Mahabaleshwar"
PATTERN="${PATTERN}|GHOST7|TUES42|K4N9TZ|482913|weride\.app/s/k7m2"
PATTERN="${PATTERN}|8 IN CALL|8 riders|14\.2 km|22 min eta|4,210|1,286 km"
PATTERN="${PATTERN}|Kesariya|Arijit|Blinding Lights|Apna Bana Le|Spotify"
PATTERN="${PATTERN}|Use demo number|Autofill [0-9]|demo number"

# Known-legitimate hits: "path-fragment|token-fragment|reason".
EXCEPTIONS=(
  "screens/road/parts/members.ts|MEERA|JSDoc example of the capitalised roll-out overlay name"
  "screens/onboarding/CrewStartScreen.tsx|GHOST7|comment documenting that the demo shortcut is NOT shipped"
  "theme/theme.ts|Hritika|trailing palette provenance comment, not data"
  "sheets/AddContactSheet.tsx|Mom|TextInput placeholder hint, never rendered as data"
  "sheets/AddContactSheet.tsx|98765 43210|TextInput placeholder hint, never rendered as data"
  "screens/onboarding/AuthPhoneScreen.tsx|98765 43210|TextInput placeholder hint, never rendered as data"
  "screens/onboarding/AuthOtpScreen.tsx|919876543210|doc-comment example of the phone-mask formatter input"
  "services/authService.ts|919876543210|doc-comment example of E.164 input shape"
  "utils/phoneMask.ts|21034|doc-comment example of masked output shape"
)

fail=0
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT

# Strip full-line comments and trailing // comments (but not :// inside URLs),
# then match the ban list.
grep -rnE "$PATTERN" "$SRC" --include='*.ts' --include='*.tsx' \
  | perl -pe 's/^((?:[^:]++:){2}\s*)(?:\/\/.*|\*.*)$/$1/; s|([^:])//(?!/).*$|$1|' \
  | grep -E "$PATTERN" > "$tmp" || true

while IFS= read -r hit; do
  [ -z "$hit" ] && continue
  allowed=0
  for exc in "${EXCEPTIONS[@]}"; do
    ef="${exc%%|*}"; rest="${exc#*|}"
    tok="${rest%%|*}"
    case "$hit" in
      *"$ef"*"$tok"*) allowed=1; break;;
    esac
  done
  if [ "$allowed" -eq 0 ]; then
    echo "DEMO-DATA HIT: $hit"
    fail=1
  fi
done < "$tmp"

if [ "$fail" -eq 0 ]; then
  echo "scan-demo-data: clean (no fictional demo values in app/src production code)"
else
  echo "scan-demo-data: FAILED — remove the fictional demo values above or document them in EXCEPTIONS"
  exit 1
fi
