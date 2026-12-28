# Retention and erasure

Personal data must be deleted when its purpose ends (Art. 5(1)(e), Art. 17 GDPR), unless a law requires keeping it (Art. 17(3)).

## 1. Periods

Proposal for Germany. Each period must be confirmed by the employer. Periods for tax and trade law start at the end of the calendar year.

| Data | Proposal | Reason |
|---|---|---|
| Payroll account | 6 years | § 41(1) EStG. Not stored in Schaffe |
| Accounting vouchers | 8 years | § 147 AO, § 257 HGB, shortened from 10 years in 2025. Not stored in Schaffe |
| Master data, memberships, reporting lines of people who left | 3 years after the end of the year they left | regular limitation period, §§ 195, 199 BGB |
| Growth talks, notes, mood, personal OKRs, goals | at the latest when the person leaves, unless there is a dispute | purpose ends |
| Data of rejected applicants | about 6 months after the rejection | § 15(4) AGG, § 61b ArbGG. Schaffe stores no applicants |
| Sessions | on expiry | done automatically, every 15 minutes |
| Change log | as long as the data it describes | purpose ends |
| Server log | 30 days or less | security purpose |
| Backups | 30 to 90 days | an erasure is complete only when the last older backup is gone |

## 2. Requirements

| Id | Requirement | Status |
|---|---|---|
| RET-1 | Periods can be set per kind of data | Open |
| RET-2 | A scheduled run deletes what is due and records how much, without personal data | Open |
| RET-3 | HR can erase one person completely after a check by a second person | Open: `DELETE /api/rest/people` removes the person and dependent rows, but not the traces in the change log |
| RET-4 | Erasure covers the change log | Open. Checked on 2026-12-28: after deleting a demo employee, the log still had 9 entries with the e-mail address, the deletion itself among them |
| RET-5 | A legal hold stops the deletion for one person | Open |
| RET-6 | After a restore, erasures made since the backup are repeated | Open: needs a list of erased ids outside the backup |

## 3. Design for RET-3 and RET-4

The log must be append-only (AUD-4) and must forget people. Both work together if erasure is the one permitted exception:

1. A database function `erase_person(id)`, for HR only, is the only way around the append-only trigger.
2. It replaces personal fields in `old_data` and `new_data` of all entries about the person, and e-mail address and id where the person was the
   actor, with a random pseudonym. Table, time, operation and unit stay, so head counts and point-in-time figures remain correct.
3. Texts of talks, notes and goals are removed entirely.
4. One new entry records the time, the acting HR user and the pseudonym, not the name.

Until this exists, deletion requests must be handled by the operator directly in the database, and documented.
