#!/usr/bin/env bash
# run-loop.sh  (repo root). Stops after Phase A so you can test on the phone.
set -o pipefail
for i in $(seq 1 25); do
  A=$(grep -cE '^\s*- \[ \]\s*[*`]*A[0-9]' docs/map/PROGRESS.md)
  TOTAL=$(grep -cE '^\s*- \[ \]' docs/map/PROGRESS.md)
  echo "== run $i | phase A open: $A | total open: $TOTAL =="
  if [ "$A" -eq 0 ]; then echo "Phase A done. Check PROGRESS.md."; break; fi
  opencode run --auto "Read docs/map/FINISH_PLAN.md and docs/map/PROGRESS.md. Do the next unchecked items per the rules. No questions." \
    2>&1 | tee -a docs/map/loop.log || sleep 30
done
