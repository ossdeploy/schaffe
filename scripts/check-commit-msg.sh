#!/bin/sh
# Refuses a commit message (stdin) whose first line is not a Conventional Commit: https://www.conventionalcommits.org
# With arguments, checks the commits of that git range instead: scripts/check-commit-msg.sh origin/master..HEAD
set -eu
check() {
  case $1 in 'Merge '* | 'Revert "'* | 'fixup! '* | 'squash! '*) return 0 ;; esac
  printf '%s\n' "$1" | grep -qE '^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([a-z0-9-]+\))?!?: [^ ].*$' && return 0
  echo "Not a Conventional Commit: \"$1\"" >&2
  echo 'Expected for example: feat(goals): achievement range per person   (see AGENTS.md, "Commits")' >&2
  return 1
}
if [ $# -gt 0 ]; then
  rc=0
  subjects=$(git log --format=%s "$@")
  while IFS= read -r line; do [ -z "$line" ] || check "$line" || rc=1; done <<EOF
$subjects
EOF
  exit $rc
fi
check "$(grep -v '^#' | sed '/./,$!d' | head -n 1)"
