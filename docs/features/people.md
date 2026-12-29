# People

`/people` lists everyone in the company: employees, contractors, interns and working students, also those who start soon.

![List of people with filters](../screenshots/people.png)

**Find someone:** search by name, or filter by org unit, location, type or status.
The list can be exported as CSV with the filters you set.

## The page of a person

![Page of a person with reporting lines and direct reports](../screenshots/person.png)

- **Organisation:** managers, reports and memberships in org units, today's and past ones.
- **Job:** what the job entails, and the posting the person was hired with.
- **Timeline:** start, moves, new managers and what is planned.
- **Growth & OKRs, Employment, History:** talks and OKRs, dates of the employment, and every recorded change.

![Timeline of a person](../screenshots/person-timeline.png)

## Who may do what

| | sees | changes |
| --- | --- | --- |
| Everyone | all people; of an absence only "Out of office" | nothing |
| The person and the line managers above them | also absences, planned changes, last day and retirement date | nothing |
| HR admin | everything | everything, some of it only through the API |

## Steps for HR

- **Add someone:** "New person" on the list. Name, first day, org unit and line manager are saved together.
- **Describe a job:** "Edit" on the tab "Job".
- **A move, a new line manager, an absence or a last day:** there is no form for this yet. HR records it through the API (`/api/rest`), and the app shows it.
- **Someone has left:** their page stays under the status "Alumni". How long the data is kept is set in the [settings](administration.md#settings).
- **Erase someone who has left:** "Request erasure" on their page. Another person from HR has to approve it, and it cannot be undone.
