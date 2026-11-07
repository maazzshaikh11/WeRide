#!/usr/bin/env bash
# run-loop.sh  (from the repo root)
for i in $(seq 1 25); do
  OPEN=$(grep -cE '^\s*- \[ \]' docs/map/PROGRESS.md)
  echo "== run $i, open items: $OPEN =="
  [ "$OPEN" -eq 0 ] && break
  opencode run "Read docs/map/FINISH_PLAN.md and docs/map/PROGRESS.md. Do the next unchecked items per the rules. No questions." || sleep 30
done
