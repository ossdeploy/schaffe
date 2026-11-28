# STACK

- NON-NEGOTIABLE: Always use pnpm. (Do not use npm or yarn.)
- node 24, TypeScript everywhere, ESM (`"type": "module"`)
- Frontend: Vite + React 19, TanStack Router, Ant Design 6, echarts
- NON-NEGOTIABLE: Always use TanStack Query to make API calls. (Do not use SWR, plain fetch in components, or any other data fetching library.)
- Backend: Fastify 5, knex, zod; database Postgres 18 + PostgREST (schema `api` only)
- Shared types and zod schemas live in `@schaffe/shared` — reuse them instead of redefining API shapes.

# Secrets and .env

**NON-NEGOTIABLE**: Never read any secrets from .env files. Also do not use `cat`, `diff`, `less`, `more` or similar commands to read .env files. Load them into a process with the helper instead: `tsx scripts/credentials-cli.ts with-env <file> -- <command>` (or the `pnpm local:*` scripts that wrap it).

**NON-NEGOTIABLE**: Never create `.env` files inside `src/`. They live in `../credentials/` (mirrored paths); the tracked templates are the `.env.example` files. Values `__GENERATE__` are filled with random secrets by `pnpm local:credentials:init`.

# Package.json

- NON-NEGOTIABLE: Always prefer using scripts in package.json, e.g., to run psql (`pnpm local:postgres:psql`).

# Documentation

- IMPORTANT: Always read the ./docs folder for up-to-date architecture and design decisions (start with `docs/00_implementation_plan.md`).
- IMPORTANT: Always use the arc42 template for architecture documentation.
- IMPORTANT: Use Mermaid for diagrams!
- NON-NEGOTIABLE: Ask clarifying questions before modifying documentation if unsure.

# Coding

- NON-NEGOTIABLE: The code follows the description in the `./docs` folder.
- NON-NEGOTIABLE: Ask for clarification if there are discrepancies.
- Database changes only via knex migrations in `packages/db/src/migrations` (raw SQL via `knex.raw`). Every table in schema `schaffe` gets RLS, the `updated_at` trigger and the audit trigger.

# Git Workflow

- NON-NEGOTIABLE: Work on the `master` branch by default. Use another branch only when the user explicitly requests it or repository instructions require it.
- NON-NEGOTIABLE: At the end of each agent session, commit all completed changes made for that task, grouped into coherent commit batches when appropriate.
- Do not include unrelated or pre-existing worktree changes, secrets, or incidental generated artifacts in a commit. Preserve changes you did not make and report any task changes that cannot be committed.

# MCP

- IMPORTANT: use context7 MCP server to retrieve up-to-date information on libraries.
- Add OpenAPI documentation for all endpoints. Add ZOD validation for all inputs and outputs.

# Dates

Always use ISO strings for dates and datetimes.
Use YYYY-MM-DD and YYYY-MM-DDTHH:mm:ssZ also in the frontend,
unless the user explicitly needs a different format.

# OpenAPI

- NON-NEGOTIABLE: Include example values for all endpoints in the OpenAPI documentation. Ensure that all status codes and return schemas are fully documented.
