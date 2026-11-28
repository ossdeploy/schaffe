/**
 * Local state that must never be committed or end up in a Docker build context (env files) lives
 * NEXT TO the repo, so it is outside `git` and outside every `docker build .` context.
 *
 *   <parent>/src           ← this repo
 *   <parent>/credentials   ← KOLLEGE_CREDENTIALS_DIR (mirrors the repo paths, e.g. packages/backend/.env.local)
 */
import fs from 'node:fs';
import path from 'node:path';
import * as dotenvx from '@dotenvx/dotenvx';

/** Repo root: the nearest directory with pnpm-workspace.yaml, starting at the current working directory. */
export function repoRoot(): string {
  let dir = process.cwd();
  while (!fs.existsSync(path.join(dir, 'pnpm-workspace.yaml'))) {
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error(`No pnpm-workspace.yaml found above ${process.cwd()}`);
    dir = parent;
  }
  return dir;
}

export function credentialsDir(): string {
  const value = process.env.KOLLEGE_CREDENTIALS_DIR;
  return path.resolve(repoRoot(), value && value.trim() !== '' ? value : '../credentials');
}

/** Absolute path of a credentials file, given its path relative to the repo root (e.g. `packages/backend/.env.local`). */
export function credentialsPath(...parts: string[]): string {
  return path.join(credentialsDir(), ...parts);
}

export class MissingCredentialsError extends Error {}

export function missingFileMessage(relPath: string): string {
  return [
    `Missing credentials file: ${credentialsPath(relPath)}`,
    `  Create it with:  pnpm local:credentials:init   (copies ${exampleFor(relPath)} as a starting point)`,
    `  Or point KOLLEGE_CREDENTIALS_DIR at your credentials directory (currently ${credentialsDir()}).`,
  ].join('\n');
}

/** Path of a credentials file, throwing a clear error if it does not exist. */
export function requireCredentialsFile(relPath: string): string {
  const file = credentialsPath(relPath);
  if (!fs.existsSync(file)) throw new MissingCredentialsError(missingFileMessage(relPath));
  return file;
}

/** Parsed env file from the credentials directory; throws a clear error if it does not exist. */
export function readCredentialsEnv(relPath: string): Record<string, string> {
  return dotenvx.parse(fs.readFileSync(requireCredentialsFile(relPath), 'utf8'));
}

// ─── Manifest of env files ─────────────────────────────────────────────

export type EnvFile = {
  /** Path relative to the repo root (and to the credentials directory). */
  path: string;
  /** Missing file is only a warning (feature not used on every machine). */
  optional?: boolean;
  /** Keys that must be non-empty. Keep in sync with the env validation of the package. */
  required?: string[];
};

/** Placeholder in `.env.example` files: `credentials:init` replaces it with a random secret. */
export const GENERATE_PLACEHOLDER = '__GENERATE__';

/** Keys that must have the same value in every env file that defines them. */
export const SHARED_KEYS = ['PGRST_JWT_SECRET'];

export const ENV_FILES: EnvFile[] = [
  // docker compose (postgres + postgrest) and @kollege/db (migrations, mock seed)
  { path: '.env.local', required: ['DATABASE_URL', 'KOLLEGE_AUTHENTICATOR_PASSWORD', 'PGRST_JWT_SECRET', 'POSTGREST_URL'] },
  {
    path: 'packages/backend/.env.local',
    required: ['DATABASE_URL', 'POSTGREST_URL', 'PGRST_JWT_SECRET', 'SESSION_SECRET', 'PUBLIC_BASE_URL', 'AUTH_MODE'],
  },
  { path: 'packages/mcp/.env.local', required: ['POSTGREST_URL', 'PGRST_JWT_SECRET'] },
];

/** The tracked example next to where the env file "would" live: `.env.local` → `.env.example`. */
export function exampleFor(relPath: string): string {
  return path.join(path.dirname(relPath), '.env.example');
}
