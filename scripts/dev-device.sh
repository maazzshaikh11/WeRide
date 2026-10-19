#!/usr/bin/env bash
#
# One-command real-device dev setup for WeRide.
#
# WHY: on a physical Android phone the app talks to `http://localhost:3000`
# (see app/.env), which is the *phone* — not your Mac. `adb reverse` forwards
# the phone's localhost ports back to this machine over USB. These rules are
# cleared every time the USB connection drops / the device is re-plugged, so
# re-run this script after each reconnect.
#
# Usage:  ./scripts/dev-device.sh
# Then, in two other terminals:
#   cd app && npm start                 # Metro (bundle server) on :8081
#   cd modules/routing-eta/server && node index.js   # backend on :3000
#
set -euo pipefail

ADB="${ANDROID_HOME:-$HOME/Library/Android/sdk}/platform-tools/adb"
[ -x "$ADB" ] || ADB="$(command -v adb || true)"

if [ -z "${ADB:-}" ] || [ ! -x "$ADB" ]; then
  echo "adb not found. Set ANDROID_HOME or put adb on PATH." >&2
  exit 1
fi

if ! "$ADB" get-state >/dev/null 2>&1; then
  echo "No device detected. Connect the phone over USB and enable USB debugging." >&2
  exit 1
fi

"$ADB" reverse tcp:8081 tcp:8081   # Metro (JS bundle)
"$ADB" reverse tcp:3000 tcp:3000   # Node backend (routing REST + socket.io)

echo "adb reverse set (phone localhost -> Mac):"
"$ADB" reverse --list
echo
echo "Next, in two other terminals:"
echo "  1) cd app && npm start"
echo "  2) cd modules/routing-eta/server && node index.js"
echo
echo "(Server reads Firebase creds from modules/routing-eta/server/.env; app reads localhost:3000 from app/.env.)"
