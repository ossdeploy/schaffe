# Backup and recovery (Art. 32(1)(b), (c) GDPR)

Goal: after a failure or a mistake, the data is available again quickly and completely. To ask what the directory looked like at some
moment, no restore is needed: see [03](03-point-in-time.md).

## 1. Targets

Proposal, to be confirmed by the operator: at most **15 minutes** of data lost, back in service within **4 hours**.

## 2. Requirements

| Id | Requirement | Status and evidence |
|---|---|---|
| BAK-1 | Complete, encrypted backup, the change log included | Done for OSS Deploy: `ossdeploy-backup` dumps the database without sessions; the platform encrypts and stores it. `deploy/compose.yml` has no backup: the operator must add one |
| BAK-2 | A broken backup is noticed, a failed restore changes nothing | Done: the dump is checked for completeness; the restore runs in one transaction |
| BAK-3 | The database can be recovered to any point in time within the last 14 days | Open: only full dumps exist, so everything since the last one is lost. Needs continuous archiving of the write-ahead log, which CloudNativePG supports, and a storage location provided by the platform |
| BAK-4 | Backups are kept apart from the installation, in the EU | Operator |
| BAK-5 | A restore is practised at least once a year, with the date and result written down | Operator |
| BAK-6 | Backups expire, see [04](04-retention-and-erasure.md) | Operator |
| BAK-7 | A single wrong change can be undone without a restore | Partial: the change log has the old values; HR enters them again by hand |

## 3. Restore test

1. Note the number of people and the result of `directory_as_of` for a fixed instant.
2. Restore the backup into an empty installation.
3. Both must be the same. Sign in as HR and as an employee and check that the rights still apply.
4. Repeat erasures made since the backup (RET-6).
