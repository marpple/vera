#!/bin/sh
# No subprocesses per poll except for the deliberate timeout case.
echo "$*" >> "$GH_LOG"
pwd -P > "$GH_DIR/cwd"
n=0
while IFS= read -r line; do n=$((n + 1)); done < "$GH_LOG"
f="$GH_DIR/$n"; [ -f "$f" ] || f="$GH_DIR/last"
[ -f "$f" ] || { echo "HTTP 502" >&2; exit 1; }
# Each answer is a single line without a trailing newline.
IFS= read -r answer < "$f" || :
[ "$answer" = HANG ] && exec sleep 30
printf '%s' "$answer"
