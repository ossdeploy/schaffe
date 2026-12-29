#!/bin/sh
# Stop hook of Claude Code (.claude/settings.json): speaks up once when an agent wants to finish with uncommitted changes.
grep -q '"stop_hook_active": *true' && exit 0 # it was reminded already
cd "$(dirname "$0")/.." || exit 0
changes=$(git status --short)
[ -n "$changes" ] || exit 0
{
  echo 'There are uncommitted changes. AGENTS.md, "Commits": a finished task is committed, with its tests and docs, before you stop.'
  echo 'Commit what belongs to your finished task. Leave unfinished work and changes of others, and name them to the user.'
  printf '%s\n' "$changes" | head -n 20
} >&2
exit 2
