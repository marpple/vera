#!/bin/sh
# Keep the recorder executable stable across runs; only the log is per hub.
printf '%s|%s\n' "$1" "$2" >> "${FAKE_NOTIFY_RECORD:?}"
