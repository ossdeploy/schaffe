# Audit log

Purpose: prove who changed which data, when, from what to what. Example: who moved employee Y to another department.
Basis: accountability (Art. 5(2) GDPR) and integrity (Art. 32 GDPR).

## 1. Record

Table `audit.change_log`, one row per changed row, written by a database trigger in the same transaction as the change.

| Field | Meaning |
|---|---|
| `occurred_at` | start of the transaction, with time zone, to the microsecond |
| `txid` | changes of one transaction belong together |
| `actor_sub`, `actor_email` | person id or account of the user, from the signed token. Otherwise `service:<name>` or `db:<user>` |
| `table_name`, `row_id`, `operation` | what was changed: `INSERT`, `UPDATE`, `DELETE` |
| `old_data`, `new_data`, `changed_fields` | the complete row before and after |
| `subject_person_id`, `subject_org_unit_id` | the person or unit concerned |

## 2. Requirements

| Id | Requirement | Status and evidence |
|---|---|---|
| AUD-1 | Every insert, update and delete of HR data must be logged, whichever way it is made (app, API, direct SQL) | Done: trigger on every table in `schaffe` and on the role grants |
| AUD-2 | A change and its log entry succeed or fail together | Done: same transaction |
| AUD-3 | The entry names the person who acted; users cannot forge it | Done for the app and the API: taken from the token the backend signs. Direct database sessions are covered by AUD-5 |
| AUD-4 | Entries cannot be changed or deleted through the app or the API | Done: no rights, and a trigger rejects `UPDATE`, `DELETE` and `TRUNCATE`. Only exception: erasure, see RET-4 |
| AUD-5 | Manipulation by administrators of the database must be prevented or at least noticed | Open: the owner of the database, which is also the account of the backend, can switch the trigger off, and direct database sessions can set the time of an entry (used by the demo data). Proposal: separate owner for `audit`, and a daily hash of the new entries stored outside the installation |
| AUD-6 | Changes of access rights are logged | Partial: role grants made in Schaffe are. Group changes are logged by the identity provider |
| AUD-7 | Reading and exporting sensitive data should be logged | Open: the server log has the addresses of requests, without the user, and is no audit log |
| AUD-8 | Private notes never appear in plain text | Done: the log stores `{"redacted": true}` |
| AUD-9 | The log follows the visibility of the data itself | Partial: yes for OKRs, goals, positions, private notes. No for the directory (ACC-3) and for unshared talk preparation (ACC-4) |
| AUD-10 | The log is not used to monitor the behaviour or performance of employees | Operator: settle it in the works agreement (EMP-1) |
| AUD-11 | Log entries are deleted when their retention period ends | Done: personal content is removed together with the data it describes, see RET-2 and RET-4; the entries stay without it |
| AUD-12 | The clock of the server is synchronised | Operator |

## 3. Queries

"Who moved employee Y?": page of the person → change history, or Change log. By API:

```
GET /api/rest/change_log?subject_person_id=eq.<id>&table_name=eq.memberships&order=occurred_at.desc
```

By AI assistant: tool `list_changes`.

## 4. Acceptance

1. HR changes the unit of a person. The log has one entry each for the ended and the new membership, with the HR user as actor.
2. `update audit.change_log …` fails with SQLSTATE 42501, also for the owner while the trigger is active.
3. A rolled back change leaves no entry.
