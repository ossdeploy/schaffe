# Rules for working on Schaffe

- [README.md](README.md): setup, scripts, credentials. [docs/00_implementation_plan.md](docs/00_implementation_plan.md): data model and decisions.
  [packages/frontend/README.md](packages/frontend/README.md): routes and UI. Update them together with the code.
- [docs/features/](docs/features/README.md): one page per feature for its users, in plain words: what it is for, who may do what, the usual steps. When a feature changes,
  change its page and renew its pictures in the same commit: `ONLY=goals,goals-team pnpm screenshots`. New pictures are listed in `packages/frontend/scripts/screenshots.mjs`. The script also copies all of them to
  `deploy/ossdeploy/screenshots/`; commit both folders.
  A page in the navigation without a feature page fails `pnpm test:scripts`.

## Every page is deep-linkable

A reload, a bookmark or a link sent to a colleague shows the same thing again.

- What a person chose to see is in the URL: tab, filters, search text, period, chart range, opened section, **sorting and page of every table**.
  Not in the URL: open dialogs, unsaved input. Defaults stay out of the URL.
- Tables that sort, filter by column or paginate use `UrlTable` (`packages/frontend/src/components/ui/UrlTable.tsx`) instead of antd's `Table`;
  give every table but one on a page a `name`. Tables sorted by the server read the same params themselves (see `app/people/page.tsx`).
- Other view state: `useUrlChoice` / `useUrlParams` (`lib/url-state.ts`) instead of `useState`.
- Params of a route are listed and checked in `lib/search-params.ts`. A page that rebuilds its params with `validate…Search` drops
  every param the function does not know: wanted for `page` when a filter changes, not for `sort`.

## Texts in two languages

- Every text people see goes through `tr('English text')` or, with markup inside, `trParts()` (`packages/frontend/src/lib/i18n.ts`). The German text goes into `lib/i18n.de.ts`; a test finds missing ones.
- Use whole sentences with placeholders, not parts put together: `tr('{n} days', { n })`. Singular and plural are two texts.

## Tests

The integration tests write to the database and clean up after themselves. `pnpm --filter @schaffe/backend test` uses the stack of `pnpm mock`, so its change log fills up.
While somebody works with that demo, use one of your own: `export SCHAFFE_STACK=schaffe-checks SCHAFFE_PORTS=679`, then `pnpm mock:db` and the tests **in the same shell**,
and at the end `pnpm with-mock pnpm local:compose:down -v`.

## Commits

- **One task, one commit**, as soon as its checks pass and before the next task starts. Split a large task into steps that each work.
- Look at `git status` first. Changes that are not from this task stay out of the commit; name them to the user.
- Code, tests, docs and screenshots of a task belong in the same commit.
- Never commit with failing checks (`pnpm lint`, `pnpm typecheck`, the tests of what you changed) and never commit secrets.
- Commit on `master`. Do not push and do not tag unless the user asks for it: a tag publishes an image.
- Messages are [Conventional Commits](https://www.conventionalcommits.org): `feat(goals): achievement range per person`, `fix(trainings): …`, `docs: …`.
  Types: `feat` `fix` `docs` `style` `refactor` `perf` `test` `build` `ci` `chore` `revert`; `!` before the colon marks a change that breaks something.
- Stage the files of the task and commit with `pnpm commit "feat(goals): …" ["more text"]`. It raises the version (`feat`: middle number, `fix`: last one,
  other types: none) and writes `CHANGELOG.md` in the same commit. The first line is what users read there, so say what is new for them.
- A higher version is not a release. `deploy/` names the last published version; `pnpm release:prepare` moves it, only when the user asks for a release.

The hooks in `.githooks/` check the message and scan for secrets, CI checks the messages again, and Claude Code is reminded when it stops with uncommitted changes.
