#!/bin/sh
# A blocking registry lookup. Use an existing executable rather than writing
# an executable into a temporary directory immediately before spawning it.
[ "$1" = "-C" ] && [ "$3" = "rev-parse" ] && [ "$4" = "--git-common-dir" ] || exit 2
: > "$2/git-asked" || exit 3
sleep 2
exit 1
