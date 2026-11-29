#!/bin/bash
# Runs every host x variant x reload mode in Node (inside the emsdk image).
cd "$(dirname "$0")/out"
for d in run-*; do
  for mode in same fresh; do
    log=$d.$mode.node.log
    (cd $d && node main.js $mode) > $log 2>&1
    printf '%-28s %-6s %s\n' "$d" "$mode" "$(grep RESULT $log || tail -1 $log)"
  done
done
