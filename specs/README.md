# Compliance specifications

What Schaffe must do so that an employer in the EU, Germany in particular, can use it lawfully, and how far it does.
These specifications are written by engineers as a basis for the review by a lawyer and the data protection officer.
**They are not legal advice and not a certification.** State of the law and of the code: 2026-12-28.

| File | Content |
|---|---|
| [01-data-protection.md](01-data-protection.md) | GDPR: roles, purposes, data categories, rights of the people concerned |
| [02-audit-log.md](02-audit-log.md) | Who changed what and when |
| [03-point-in-time.md](03-point-in-time.md) | Who worked where at `YYYY-MM-DDTHH:MM:SSZ` |
| [04-retention-and-erasure.md](04-retention-and-erasure.md) | Retention periods, erasure |
| [05-access-and-security.md](05-access-and-security.md) | Access rights, technical measures (Art. 32 GDPR) |
| [06-backup-and-recovery.md](06-backup-and-recovery.md) | Backup, restore, recovery of the database |
| [07-employment-law.md](07-employment-law.md) | Works council, equal treatment, pay transparency, AI, accessibility |

Each requirement has an id and a status:

- **Done**: in the code; the evidence is named.
- **Partial**: works with the limits named.
- **Open**: not built.
- **Operator**: an organisational duty of the employer or of whoever runs the installation. Software cannot meet it.

"Must" is binding, "should" is a recommendation.

## To do

Done in the night of 2026-12-27: point-in-time query (PIT-1 to PIT-7), specifications.

Open, most urgent first. Items 1 to 4 should be settled before real employee data is loaded.

| # | Item | Requirement |
|---|---|---|
| 1 | Hide leaving reasons, security clearance, employment level and the directory change log from ordinary employees | ACC-3 |
| 2 | Erase or pseudonymise a person, the change log included | RET-3, RET-4 |
| 3 | Hide growth talk preparation in the change log until it is shared | ACC-4 |
| 4 | Continuous database archiving, so that a failure loses minutes instead of everything since the last backup | BAK-3 |
| 5 | Export of all data about one person | DSR-1, DSR-4 |
| 6 | Retention periods as a setting, with a scheduled deletion run | RET-1, RET-2 |
| 7 | Log of who read or exported sensitive data | AUD-7 |
| 8 | Protect the change log against the database owner | AUD-5 |
| 9 | Restriction of processing for one person | DSR-5 |
| 10 | Salary range on positions | EMP-5 |
| 11 | Accessibility audit | EMP-8 |

Decisions for the employer: the retention periods in [04](04-retention-and-erasure.md), who may see which attribute, and
the agreement with the works council (EMP-1).
