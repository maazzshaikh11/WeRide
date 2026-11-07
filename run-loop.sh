#!/usr/bin/env bash
# Usage: PHASE=B MODEL=provider/model VARIANT=high caffeinate -i ./run-loop.sh
set -o pipefail
[ -z "$MODEL" ] && { echo "Set MODEL=provider/model first"; exit 1; }
PHASE=${PHASE:-A}
VARIANT_ARGS=""; [ -n "$VARIANT" ] && VARIANT_ARGS="--variant $VARIANT"
STALL=0; PREV=-1
for i in $(seq 1 25); do
  OPEN=$(grep -cE '^\s*- \[ \]\s*[*`]*'"$PHASE"'[0-9]' docs/map/PROGRESS.md)
  echo "== run $i | model $MODEL | phase $PHASE open: $OPEN =="
  [ "$OPEN" -eq 0 ] && { echo "Phase $PHASE done."; break; }
  if [ "$OPEN" -eq "$PREV" ]; then STALL=$((STALL+1)); else STALL=0; fi
  [ "$STALL" -ge 3 ] && { echo "No progress in 3 runs. Stopping."; break; }
  PREV=$OPEN
  opencode run --auto -m "$MODEL" $VARIANT_ARGS "Read docs/map/FINISH_PLAN.md and docs/map/PROGRESS.md. Do the next unchecked Phase $PHASE items per the rules. If an item is blocked by a missing credential or an incompatible dependency, record the blocker in the report, tick it as BLOCKED, and move on. No questions." \
    2>&1 | tee -a docs/map/loop.log || sleep 30
  (cd app && npx tsc --noEmit) || { echo "tsc failed: tree is broken. Stopping."; break; }
done
