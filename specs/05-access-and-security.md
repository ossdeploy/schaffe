# Access rights and security (Art. 25, 32 GDPR)

## 1. Roles

| Role | Sees | Changes |
|---|---|---|
| Employee | directory, open positions, own talks, OKRs, goals and trainings, what is shared with them | own talks and OKRs; acknowledges own goals |
| Manager or unit lead | also talks, OKRs and goals of their reports (goals: direct reports only, line manager only), coverage of the levels below, trainings of everybody below them without scores, drafts of positions in their units | OKRs, goals of direct reports, talk series, drafts of positions |
| HR | everything except private notes and private OKRs | directory, positions, trainings and their assignment (not the results), schedules of talks, achievement range of goals; not the contents of talks |
| Admin | as HR, until they take the role HR from themselves | as HR, and who has which role |
| Service (local MCP server) | directory, metadata of talks, public OKRs, open positions, point-in-time state | nothing |

## 2. Requirements

| Id | Requirement | Status and evidence |
|---|---|---|
| ACC-1 | Rights are enforced in the database, not only in the user interface | Done: row level security on every table in `schaffe`; the API runs under the role of the user |
| ACC-2 | Owners and contributors of the organization start as HR and can take that role from themselves; the platform's own administrators get no access (changed on 2026-12-31, before: no HR data by default) | Done: `roles.ts`; giving up the role and taking it back is logged, the start as HR is not. Operators of the database can still read the data |
| ACC-3 | Employees see only the data of colleagues they need for their work | **Open.** Every employee can read through the API: leaving dates and reasons, all attributes (seniority, employment level, security clearance), people who left, and the change log of the directory. Exceptions since 2026-12-29, also in the change log (`20261002000001_planned_changes.ts`): planned changes (future records, end of a running record, last day), absences and their reason, retirement date and leaving reason are visible only to the person, the line managers above them, direct and transitive, and HR. Colleagues only see "Out of office" while somebody is absent, whatever the reason |
| ACC-4 | Preparation for a talk is visible to its author only until 3 days before the talk | **Partial**: the talk itself hides it, but HR can read it in the change log. Checked on 2026-12-28 with the demo data: 10 upcoming talks |
| ACC-5 | Rights end with the employment | Partial: sign-in ends when the account is removed at the identity provider; a running session lasts up to 7 days. Role grants must be removed by hand |
| ACC-6 | Rights are reviewed regularly, at least once a year | Operator: page "Access" lists all grants |
| ACC-7 | HR can see the application as another person without gaining rights or acting in their name | Done: `impersonation.test.ts`. Read only, 30 minutes, rights of an employee, both people in the change log. Private notes, private OKRs and unshared preparation stay hidden. The person is not notified, they find it in the change log |
| SEC-1 | Sign-in through the identity provider of the company, with a second factor | Done: OpenID Connect with PKCE. The second factor is the provider's |
| SEC-2 | Encryption in transit | Done for browsers: HTTPS in the OSS Deploy package, with HSTS. With `deploy/compose.yml` the operator adds the proxy |
| SEC-3 | Encryption at rest | Operator: disks. OSS Deploy encrypts backup archives before upload |
| SEC-4 | Sessions: short-lived, protected cookie, no reusable token in the database | Done: 8 hours idle, 7 days at most, HttpOnly, SameSite, only a hash is stored. The ID token of the provider is stored as well, for sign-out |
| SEC-12 | Access tokens act only with the rights of their owner, and can be revoked | Done: `access-tokens.test.ts`. Only a hash is stored; at most 365 days; AI assistants can only read. Limit: groups removed at the identity provider count from the owner's next sign-in, or when an operator deletes the token |
| SEC-13 | Nobody connects a program by accident or by a foreign link | Partial: the page names the program, the code and the target, and warns. The name is not verified, so a person can still be talked into it |
| SEC-5 | Protection against forged requests and foreign scripts | Done: `plugins/security.ts`, Content-Security-Policy |
| SEC-11 | Uploaded training courses cannot act as the user | Done: they run on a host name of their own, without access to session or API; tests in `trainings.test.ts`. Limit: results come from the browser and can be forged by the person concerned |
| SEC-6 | No secrets in the repository or in logs | Done: credentials directory outside the repository; the log hides tokens and cookies |
| SEC-7 | Containers run without root and with a read-only file system | Done: `deploy/` |
| SEC-8 | The demo sign-in is never active in production | Done: `oidc` is the default of the backend, only `pnpm mock` sets `AUTH_MODE=mock` |
| SEC-9 | Known vulnerabilities are found and fixed | Open: no dependency or image scan in CI |
| SEC-10 | Public endpoints reveal no internal data | Done: only sign-in (also of the command line and of AI assistants), health, API description and job board feeds need no sign-in. The feeds contain open positions that HR selected |

## 3. Proposal for ACC-3

Employees keep name, work contact, job title, unit, manager, location and the fact that somebody is active. HR, the person and their manager also see
dates, leaving reason and attributes. Attribute definitions get a visibility (`everyone`, `manager`, `hr`). The change log of the directory
becomes visible to HR, and to each person for their own entries.
