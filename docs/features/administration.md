# Administration

## Change log

`/admin/changes` lists every recorded change: who changed what, and when. You see the entries about data you may see. The same history stands on the page of a person, a unit or a position.

![Change log](../screenshots/changes.png)

## Point in time

`/admin/point-in-time` (HR) shows who worked where at an exact moment, **as it was recorded then**. Corrections made later are not included. The list can be exported as CSV.

![People at a point in time](../screenshots/point-in-time.png)

## Settings

`/admin/settings` (HR) switches features on and off for the whole company. A feature that is off is hidden, its data is kept. Only the [career page](open-positions.md#the-career-page) is
off at first, because it is public.

![Settings with the features](../screenshots/settings.png)

**Retention** says how many months after someone has left their data is deleted automatically. Nothing is deleted until you set a number. Deletion starts one day after you save and
cannot be undone. Requests to erase one person are approved here too, by someone else than the person who asked.

![Retention periods](../screenshots/settings-retention.png)

## Access

`/admin/access` (admins) grants the roles employee and HR admin, in addition to the groups of your identity provider. Admins (on OSS Deploy: owners and
contributors of the organization) start as HR admin and see all HR data. They can take that role from themselves here, and get it back; the change log records both.

`/admin/rbac` (admins) describes what each role may do and how far that reaches.

## Version

The version is at the bottom of the sidebar. A click shows what has changed.
