# Rules for working on Schaffe

- [README.md](README.md): setup, scripts, credentials. [docs/00_implementation_plan.md](docs/00_implementation_plan.md): data model and decisions.
  [packages/frontend/README.md](packages/frontend/README.md): routes and UI. Update them together with the code.

## Every page is deep-linkable

A reload, a bookmark or a link sent to a colleague shows the same thing again.

- What a person chose to see is in the URL: tab, filters, search text, period, chart range, opened section, **sorting and page of every table**.
  Not in the URL: open dialogs, unsaved input. Defaults stay out of the URL.
- Tables that sort, filter by column or paginate use `UrlTable` (`packages/frontend/src/components/ui/UrlTable.tsx`) instead of antd's `Table`;
  give every table but one on a page a `name`. Tables sorted by the server read the same params themselves (see `app/people/page.tsx`).
- Other view state: `useUrlChoice` / `useUrlParams` (`lib/url-state.ts`) instead of `useState`.
- Params of a route are listed and checked in `lib/search-params.ts`. A page that rebuilds its params with `validate…Search` drops
  every param the function does not know: wanted for `page` when a filter changes, not for `sort`.
