#!/bin/sh
# Fail unless every tracked tutorials/**/*.md file in a sap-tutorials checkout is on disk.
set -eu
path=${1:?usage: check-tutorials-complete.sh <sap-tutorials checkout>}
if [ ! -d "$path/tutorials" ]; then
  echo "sap-tutorials checkout incomplete: tutorials/ missing" >&2
  exit 1
fi
# A command substitution, not a pipeline, so a failing git stops the script under set -e.
# core.quotePath=false prints non-ASCII paths verbatim instead of octal-quoted.
tracked_list=$(git -c core.quotePath=false -C "$path" ls-files -- ':(glob)tutorials/**/*.md')
if [ -z "$tracked_list" ]; then
  echo "sap-tutorials checkout incomplete: git tracks no tutorials/**/*.md files" >&2
  exit 1
fi
tracked=0
missing=0
first_missing=
while IFS= read -r file; do
  tracked=$((tracked + 1))
  if [ ! -f "$path/$file" ]; then
    missing=$((missing + 1))
    [ -n "$first_missing" ] || first_missing=$file
  fi
done <<EOF
$tracked_list
EOF
if [ "$missing" -gt 0 ]; then
  echo "sap-tutorials checkout incomplete: $missing of $tracked tracked tutorial .md files missing on disk (first: $first_missing)" >&2
  exit 1
fi
