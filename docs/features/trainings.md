# Trainings

`/trainings` shows which courses you have to complete, and until when. "Start" opens the course in Schaffe.

![My trainings](../screenshots/trainings.png)

If you stop in the middle, you usually continue where you were. The result is stored as soon as the course reports it.

## For managers and HR

![Which trainings are done, due soon or past due](../screenshots/trainings-team.png)

Managers see for everyone below them what is done, due soon or past due, HR sees it for the whole company.

## Courses and assignments (HR)

![Courses and assignments](../screenshots/trainings-courses.png)

- **Upload:** "Upload SCORM course" takes a zip file exported from an authoring tool, SCORM 1.2 or 2004, with one lesson and up to 100 MB. The title is filled in from the file.
- **Assign:** choose the org unit and the due date. People who join later get the same number of days.
- **Repeat:** assign the course again. An earlier result does not count for a new assignment.
- **Delete:** only possible while nobody has started the course, because results are kept as evidence.

## Who may do what

| | sees | changes |
| --- | --- | --- |
| Employee | own trainings, attempts and scores | takes the course |
| Line managers above | who has done what, without scores | nothing |
| HR admin | everything | courses and assignments, never results |

Know the limits: SCORM courses report their result from the browser, so someone with the technical knowledge can fake it.
