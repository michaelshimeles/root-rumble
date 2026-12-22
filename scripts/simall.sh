#!/bin/sh
# Every level in parallel: sh scripts/simall.sh [extra sim args]
mkdir -p .artifacts/simall
for i in sprinkler rollingpin windmill pond breakfast salad whack sunbeam soup beanstalk; do npx tsx scripts/sim.ts $i "$@" > .artifacts/simall/$i.txt 2>&1 & done; wait
cat .artifacts/simall/*.txt | grep -v 'hot spots'
