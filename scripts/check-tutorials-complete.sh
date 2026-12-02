#!/bin/sh
# Fail unless every tracked tutorials/**/*.md file in a sap-tutorials checkout is on disk.
set -eu
path=${1:?usage: check-tutorials-complete.sh <sap-tutorials checkout>}
if [ ! -d "$path/tutorials" ]; then
  echo "sap-tutorials checkout incomplete: tutorials/ missing" >&2
  exit 1
fi
# Command substitutions (not pipelines) so a failing git or find stops the script under set -e.
tracked_list=$(git -C "$path" ls-files -- ':(glob)tutorials/**/*.md')
found_list=$(find "$path/tutorials" -name '*.md' -type f)
tracked=$(printf '%s' "$tracked_list" | awk 'END { print NR }')
found=$(printf '%s' "$found_list" | awk 'END { print NR }')
if [ "$tracked" -eq 0 ]; then
  echo "sap-tutorials checkout incomplete: git tracks no tutorials/**/*.md files" >&2
  exit 1
fi
if [ "$found" -lt "$tracked" ]; then
  echo "sap-tutorials checkout incomplete: $found of $tracked tracked tutorial .md files on disk" >&2
  exit 1
fi
