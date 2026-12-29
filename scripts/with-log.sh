#!/bin/bash
# Runs a shell command line and also writes its output to a new file per start in ../logs/<name>/ (next to the repo):
#   scripts/with-log.sh dev 'pnpm local:setup && pnpm -r dev'
# shortcut: old files are never deleted, add a cleanup when they take too much space.
set -o pipefail
dir="$(dirname "$0")/../../logs/$1"
mkdir -p "$dir" || exit 1
# -i: Ctrl+C stops the command, tee stays until its last line is written
sh -c "$2" 2>&1 | tee -i "$dir/$(date +%Y-%m-%d_%H-%M-%S).log"
