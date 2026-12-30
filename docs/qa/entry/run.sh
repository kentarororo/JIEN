#!/usr/bin/env bash
set -e
RESULTS=$(mktemp)
echo "$RESULTS"
for i in 1 2; do
  order='base candidate'
  if ((i%2==0)); then order='candidate base'; fi
  for width in 390 1366; do
    for variant in $order; do
      WIDTH=$width VARIANT=$variant PAIR=$i RESULTS=$RESULTS node_modules/.bin/playwright test -c docs/qa/entry/config.ts
    done
  done
done
