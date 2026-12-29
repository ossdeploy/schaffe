# State at a point in time

Question to answer: **who worked in which department at `YYYY-MM-DDTHH:MM:SSZ`?** Needed for disputes, audits, reports for a
closed period, and to see what was known when a decision was made.

This is a query on a running system. Recovering a broken database is a different matter, see [06](06-backup-and-recovery.md).

## 1. Two kinds of time

| | Question | Source |
|---|---|---|
| **Recorded** | What did Schaffe say at that moment? | change log: `directory_as_of` |
| **Valid** | What applied on that day, as we know it today, corrections included? | `valid_from` and `valid_to` of memberships and reporting lines |

Example: Y moves on 1 March, HR enters it on 10 March. For 5 March "recorded" says the old department, "valid" says the new one.
Both answers are correct. State which one is meant.

## 2. Requirements

| Id | Requirement | Status and evidence |
|---|---|---|
| PIT-1 | For any past instant, to the second or finer, return each person employed then with job title, unit, department, division and solid-line manager | Done: `api.directory_as_of(as_of)` |
| PIT-2 | Names, units and the org structure are those of that instant, not today's | Done: people, units and edges are rebuilt from the log as well |
| PIT-3 | Changes and corrections made later do not alter the answer | Done: test "shows the state recorded at the instant" |
| PIT-4 | People and units deleted since then are included | Done by construction (the log keeps the last state before the deletion). Ends with erasure, see section 4 |
| PIT-5 | Available in the app, the API and for AI assistants | Done: page "Point in time" with CSV export, `GET /api/rest/rpc/directory_as_of?as_of=…`, tool `directory_as_of` |
| PIT-6 | Restricted to those who need it | Done: HR, plus the service account of a local MCP server. Everyone else gets 403 |
| PIT-7 | A time in the future or without a value is rejected | Done: SQLSTATE 22023, HTTP 400 |
| PIT-8 | The same for growth talks, goals, positions and attributes | Open: `list_changes` shows single changes. `schaffe.rows_as_of(table, as_of)` is the building block |

Department and division are the nearest units of that kind at or above the unit, along primary edges. A person with several
memberships has one row for each; `is_primary` marks the main one.

## 3. Limits

- An entry carries the time its transaction **began**. A change that was still running at the instant asked for can therefore
  already be included; this matters for fractions of a second only.
- Validity is decided by calendar day in the time zone of the database session (UTC in the images used here).
- There is no answer for the time before the data was entered. A bulk import carries the date of the import, not of the events.

## 4. Conflict with erasure

Erasing a person also removes them from past states. Point-in-time answers then show "Erased person" in the same unit, so head
counts stay correct. See RET-4.

## 5. Acceptance

1. `directory_as_of(now())` equals the live tables. Checked on 2026-12-28 with the demo data: 937 rows, no difference, 34 ms.
2. The demo employee is in "Robotics Engineering" two years ago and in "Software Engineering" today.
3. Change a job title. An instant before the change returns the old title, one after it the new title.

Tests for 2, 3 and PIT-6, PIT-7: `packages/backend/test/integration/directory-as-of.test.ts`.
