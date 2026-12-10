#!/bin/sh
# Replaces the InnBoard bundle with a downloaded update once the app has quit (ADR-040).
# Usage: swap-update.sh <pid> <bundle> <zip> <reopen: 1|0>. The old bundle is restored on any failure.
pid=$1
bundle=$2
zip=$3
reopen=$4
parent=$(dirname "$bundle")
stage="$parent/.innboard-new.$$"
old="$parent/.innboard-old.$$"

while kill -0 "$pid" 2>/dev/null; do sleep 0.2; done

fail() { rm -rf "$stage" "$zip"; exit 1; }

mkdir "$stage" || fail
ditto -x -k "$zip" "$stage" || fail
new=$(ls -d "$stage"/*.app 2>/dev/null | head -n 1)
[ -d "$new" ] || fail
mv "$bundle" "$old" || fail
if ! mv "$new" "$bundle"; then
  mv "$old" "$bundle"
  fail
fi
rm -rf "$old" "$stage" "$zip"
[ "$reopen" = 1 ] && open "$bundle"
exit 0
