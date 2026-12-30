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
- **See what someone sees:** "View as" on their page, for example to answer a question about a page.
- **Someone has left:** their page stays under the status "Alumni". How long the data is kept is set in the [settings](administration.md#settings).
- **Erase someone who has left:** "Request erasure" on their page. Another person from HR has to approve it, and it cannot be undone.

## View as

HR can look at Schaffe as any other person who works here. All pages then show what this person sees with the rights of an employee, and a bar on top names the person.

![Schaffe seen as another person](../screenshots/view-as.png)

- **Looking only:** nothing can be changed, and no access tokens can be created.
- **It ends** with "Stop", when you sign out, or after 30 minutes.
- **Private stays private:** private notes, private OKRs and preparation that is not shared yet are not shown.
- **It is recorded:** HR and the person concerned find every start and end in the [change log](administration.md#change-log).
