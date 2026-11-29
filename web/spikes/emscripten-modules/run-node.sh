#!/bin/bash
# Runs every host x variant x reload mode x load order in Node (inside the emsdk image).
cd "$(dirname "$0")/out"
for d in run-*/; do
  d=${d%/}
  for mode in same fresh; do
    for order in forward reverse; do
      log=$d.$mode.$order.node.log
      (cd $d && node main.js $mode $order) > $log 2>&1
      printf '%-20s %-6s %-8s %-28s %-28s %s\n' "$d" "$mode" "$order" "$(grep ISOLATION $log)" "$(grep '^RELOAD' $log)" \
        "$(grep -c 'after main: dtor' $log) dtor at exit"
    done
  done
done | tee node-summary.txt
