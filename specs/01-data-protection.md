# Data protection (GDPR)

## 1. Roles

| Role | Who |
|---|---|
| Controller (Art. 4(7)) | the employer that uses Schaffe |
| Processor (Art. 28) | whoever hosts the installation for the employer, e.g. OSS Deploy. None if the employer runs it itself |
| Recipients | job boards, for published positions only; AI assistants connected through MCP |

## 2. Purposes and legal bases

Processing needs a basis in Art. 6(1) GDPR. For Germany § 26 BDSG is the traditional one, but since the CJEU judgment
C-34/21 it is disputed how far § 26(1) BDSG still applies. The register should therefore name the GDPR basis. A works agreement does
not replace it: it must itself meet Art. 5, 6 and 9 GDPR (CJEU C-65/23).

| Purpose | Data | Proposed basis, to be confirmed |
|---|---|---|
| Directory, org chart, reporting lines | name, work contact, job title, unit, manager, location | Art. 6(1)(b) or (f) |
| Personnel administration | start and end date, leaving reason, worker type, attributes | Art. 6(1)(b), (c) |
| Growth talks | preparation, notes, summary, action items | Art. 6(1)(b) or (f) |
| OKRs | objectives, key results and confidence of people and units | Art. 6(1)(b) or (f) |
| Goals tied to the bonus | goals, weight, achievement, acknowledgement, lowest and highest achievement | Art. 6(1)(b) |
| Trainings | which training until when, completed when, attempts and scores | Art. 6(1)(c) where a law requires the instruction (e.g. § 12 ArbSchG), otherwise (b) or (f) |
| Open positions | hiring manager, contact e-mail, person who filled it | Art. 6(1)(b) or (f) |
| Evidence and security | change log, sessions, server log | Art. 6(1)(c) or (f) |

## 3. Requirements

| Id | Requirement | Status |
|---|---|---|
| DP-1 | The controller must keep a register of processing activities (Art. 30). Section 2 is the input for it | Operator |
| DP-2 | Hosting by a third party needs a processing agreement (Art. 28) that names all subprocessors | Operator |
| DP-3 | A data protection impact assessment (Art. 35) must be considered before go-live; growth talks and performance goals about employees are a strong reason for one | Operator |
| DP-4 | Only data needed for the purpose is stored and shown (Art. 5(1)(c), Art. 25) | Partial: the database decides per row for growth talks, goals and positions. The directory shows too much, see ACC-3 |
| DP-5 | Special categories (Art. 9), e.g. health, religion or union membership, must not be stored | Operator: free text and self-defined attributes cannot prevent it. Pregnancy and illness are health data: record such absences as `out_of_office`, which has no reason |
| DP-6 | Employees must be informed before their data is processed (Art. 13, 14). That includes the change log and the visibility of each area | Operator |
| DP-7 | The software sends no personal data to third parties on its own | Done: no telemetry; the browser loads nothing from other hosts (Content-Security-Policy, `plugins/frontend.ts`). Exception by HR's choice: the job board feeds with title, description and contact e-mail. The hiring manager is not in them |
| DP-8 | Transfers outside the EU need a basis (Art. 44 ff.) | Operator: depends on the host and on the AI assistant connected through MCP |
| DP-9 | A breach must be reported to the authority within 72 hours where required (Art. 33) | Operator: change log and server log help to find the extent. Reads are missing, see AUD-7 |

## 4. Rights of the people concerned

Requests must be answered within one month (Art. 12(3)).

| Id | Right | Status |
|---|---|---|
| DSR-1 | Access (Art. 15): a copy of all data about the person | Partial: profile, history, goals and talks can be viewed and queried one by one; no combined export. Private notes of a host are readable by the host only and must be asked for there |
| DSR-2 | Rectification (Art. 16) | Done through HR (`/api/rest/people` and others). The change log keeps the wrong value, which is its purpose |
| DSR-3 | Erasure (Art. 17) | Done for people who have left, see [04](04-retention-and-erasure.md) |
| DSR-4 | Portability (Art. 20): machine-readable copy of data the person provided | Partial: JSON through the API; no combined export |
| DSR-5 | Restriction (Art. 18): keep the data, but stop using it | Open |
| DSR-6 | Objection (Art. 21) | Operator |
| DSR-7 | No decision with legal effect by automation alone (Art. 22) | Done: Schaffe makes no such decisions and computes no scores of people |
