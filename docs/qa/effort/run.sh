#!/usr/bin/env bash
# Run from the repository root with both isolated servers listening.
set -eu
export RESULTS="$(mktemp)"
echo "Results: $RESULTS"
for PAIR in 1 2 3 4; do
  order='main rehearsal'
  if (( PAIR % 2 == 0 )); then order='rehearsal main'; fi
  for VARIANT in $order; do
    export PAIR VARIANT
    node_modules/.bin/playwright test -c docs/qa/effort/config.ts
  done
done
