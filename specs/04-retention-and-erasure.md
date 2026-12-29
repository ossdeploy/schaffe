# Retention and erasure

Personal data must be deleted when its purpose ends (Art. 5(1)(e), Art. 17 GDPR), unless a law requires keeping it (Art. 17(3)).

## 1. Periods

Proposal for Germany. Each period must be confirmed by the employer. Periods for tax and trade law start at the end of the calendar year.

| Data | Proposal | Reason |
|---|---|---|
| Payroll account | 6 years | § 41(1) EStG. Not stored in Schaffe |
| Accounting vouchers | 8 years | § 147 AO, § 257 HGB, shortened from 10 years in 2025. Not stored in Schaffe |
| Master data, memberships, reporting lines of people who left | 3 years after the end of the year they left | regular limitation period, §§ 195, 199 BGB |
| Growth talks, notes, personal OKRs, goals | at the latest when the person leaves, unless there is a dispute | purpose ends |
| Trainings: attempts and results | with the master data. They are deleted with the person; there is no period of their own | evidence towards authorities and insurers |
| Data of rejected applicants | about 6 months after the rejection | § 15(4) AGG, § 61b ArbGG. Schaffe stores no applicants |
| Sessions | on expiry | done automatically, every 15 minutes |
| Change log | as long as the data it describes | purpose ends |
| Server log | 30 days or less | security purpose |
| Backups | 30 to 90 days | an erasure is complete only when the last older backup is gone |

## 2. Requirements

| Id | Requirement | Status |
|---|---|---|
| RET-1 | Periods can be set per kind of data | Done: Settings, tab "Retention" (HR), separately for master data, growth talks and notes, personal OKRs, goals. **No period is set at first, and nothing is deleted until HR sets one**. Periods of sessions, server log and backups are settings of the installation |
| RET-2 | A scheduled run deletes what is due and records how much, without personal data | Done: the backend checks every 15 minutes; `retention_runs` has the number of people and records per day and kind. A changed period takes effect after one day |
| RET-3 | HR can erase one person completely after a check by a second person | Done: requested on the page of the person, approved in Settings, tab "Retention", by another HR user; only after the last day. `DELETE /api/rest/people` still exists for wrong entries, needs no second person and leaves the traces in the change log; `rpc/request_erasure` accepts the id of a deleted person too |
| RET-4 | Erasure covers the change log | Done: test "erases a person after a second check, everywhere". Limit: names in free text about others, e.g. in the talk notes of a colleague, are not found |
| RET-5 | A legal hold stops the deletion for one person | Open. Until then, do not set a period while there is a dispute with somebody it would reach |
| RET-6 | After a restore, erasures made since the backup are repeated | Open: needs a list of erased ids outside the backup |

## 3. How erasure works (RET-3, RET-4)

The log must be append-only (AUD-4) and must forget people. Both work together if erasure is the one permitted exception:

Migration `20261101000001_retention_and_erasure.ts`; test `packages/backend/test/integration/retention.test.ts`.

1. A database function `erase_person(id)`, for HR only, and the scheduled run are the only ways around the append-only trigger.
2. It replaces personal fields in `old_data` and `new_data` of all entries about the person, and e-mail address and id where the person was the
   actor, with a random pseudonym. Table, time, operation and unit stay, so head counts and point-in-time figures remain correct.
3. Texts of talks, notes and goals are removed entirely.
4. One new entry records the time, the acting HR user and the pseudonym, not the name.
5. The person stays in the directory as "Erased person" under the pseudonym, with worker type, first and last day, units and reporting
   lines. Without this row, head counts would change and the growth talks of colleagues whose host the person was would be deleted.
   In a small unit these dates can still point to a person: whether that is acceptable is for the data protection officer to decide.
