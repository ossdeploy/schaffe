# Org units

`/org-units` shows how the company is built: divisions, departments, teams, and across them guilds and projects.

![Graph of the org units](../screenshots/org-units-graph.png)

The number in a dot is the number of people, those of the units below included. A solid line leads to the primary parent, a dashed line to a further one. The same structure is
available as a table and as a tree.

![Table of the org units](../screenshots/org-units-list.png)

"Show the structure of this day" goes back to an earlier day. As HR you can also look ahead at planned changes.

## The page of a unit

![Page of an org unit](../screenshots/org-unit.png)

It shows why the unit exists, who leads it, the open positions, the people with or without the units below, headcount over time, and on a map where people work.

## Who may do what

Everyone sees all units. HR adds and removes them and writes their purpose. Name, code, lead and parents of an existing unit can only be changed through the API so far.

## Steps for HR

- **Add a unit:** "New org unit", with a name, a code, what it belongs to and from when it exists. Until that day only HR sees it.
- **Remove a unit:** "Remove" on its page, with the last day. This is refused while the unit still has sub-units, members or positions to fill.
- **Say what it is for:** "Edit" at "Purpose".
