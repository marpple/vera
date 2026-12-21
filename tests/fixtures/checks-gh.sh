#!/bin/sh
echo "$*" >> "$GH_LOG"
pwd -P > "$GH_DIR/cwd"
n=$(wc -l < "$GH_LOG" | tr -d ' ')
f="$GH_DIR/$n"; [ -f "$f" ] || f="$GH_DIR/last"
[ -f "$f" ] || { echo "HTTP 502" >&2; exit 1; }
[ "$(cat "$f")" = HANG ] && exec sleep 30
cat "$f"
