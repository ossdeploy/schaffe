/**
 * pnpm local:credentials:init            create the credentials layout from the tracked .env.example files
 *                                        (never overwrites; `__GENERATE__` values become random secrets)
 * pnpm local:credentials:check           verify env files exist and required keys are set (exit 1 on errors)
 * tsx scripts/credentials-cli.ts with-env <file>... -- <command...>
 *                                        run a command with env files from the credentials directory (fails if missing)
 * tsx scripts/credentials-cli.ts path <file>
 *                                        print the absolute path of a credentials file (fails if missing)
 */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as dotenvx from '@dotenvx/dotenvx';
import {
  ENV_FILES,
  GENERATE_PLACEHOLDER,
  MissingCredentialsError,
  SHARED_KEYS,
  credentialsDir,
  credentialsPath,
  exampleFor,
  repoRoot,
  requireCredentialsFile,
} from './credentials.js';

function parseFile(file: string): Record<string, string> {
  return dotenvx.parse(fs.readFileSync(file, 'utf8'));
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** 48 random alphanumeric characters (URL-safe, so usable inside connection strings too). */
function randomSecret(length = 48): string {
  let out = '';
  while (out.length < length) {
    for (const byte of crypto.randomBytes(length)) {
      // rejection sampling keeps the distribution uniform
      if (byte < 248 && out.length < length) out += ALPHABET[byte % ALPHABET.length];
    }
  }
  return out;
}

const GENERATE_LINE = new RegExp(
  `^(\\s*(?:export\\s+)?)([A-Za-z_][A-Za-z0-9_]*)(\\s*=\\s*)(["']?)${GENERATE_PLACEHOLDER}\\4\\s*$`,
);

function init(): void {
  const dir = credentialsDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  console.log(`Credentials directory: ${dir}`);

  // One value per key name per run: reuse values from files that already exist, generate the rest once.
  const values = new Map<string, string>();
  for (const entry of ENV_FILES) {
    const target = credentialsPath(entry.path);
    if (!fs.existsSync(target)) continue;
    for (const [key, value] of Object.entries(parseFile(target))) {
      if (value && value !== GENERATE_PLACEHOLDER && !values.has(key)) values.set(key, value);
    }
  }
  const valueFor = (key: string): string => {
    let value = values.get(key);
    if (!value) {
      value = randomSecret();
      values.set(key, value);
    }
    return value;
  };

  for (const entry of ENV_FILES) {
    const target = credentialsPath(entry.path);
    const example = path.join(repoRoot(), exampleFor(entry.path));
    if (fs.existsSync(target)) {
      console.log(`  exists   ${entry.path}`);
      continue;
    }
    if (!fs.existsSync(example)) {
      console.log(`  skipped  ${entry.path} (no ${exampleFor(entry.path)})`);
      continue;
    }
    const generated: string[] = [];
    const content = fs
      .readFileSync(example, 'utf8')
      .split('\n')
      .map((line) => {
        const m = GENERATE_LINE.exec(line);
        if (!m) return line;
        const [, prefix, key, eq] = m as unknown as [string, string, string, string];
        generated.push(key);
        return `${prefix}${key}${eq}${valueFor(key)}`;
      })
      .join('\n');
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
    fs.writeFileSync(target, content, { mode: 0o600 });
    fs.chmodSync(target, 0o600);
    const empty = (entry.required ?? []).filter((k) => !parseFile(target)[k]);
    console.log(
      `  created  ${entry.path}` +
        (generated.length ? `  (filled __GENERATE__: ${generated.join(', ')})` : '') +
        (empty.length ? `  → fill in: ${empty.join(', ')}` : ''),
    );
  }
  console.log('\nNever overwrites existing files. Run `pnpm local:credentials:check` to verify.');
}

function check(): boolean {
  console.log(`Credentials directory: ${credentialsDir()}\n`);
  let ok = true;
  const shared = new Map<string, { file: string; value: string }>();

  for (const entry of ENV_FILES) {
    const file = credentialsPath(entry.path);
    const leftover = path.join(repoRoot(), entry.path);
    if (fs.existsSync(leftover)) {
      console.log(`  ✗   ${entry.path}: inside the repo (${leftover}); move it to ${file}`);
      ok = false;
    }
    if (!fs.existsSync(file)) {
      if (entry.optional) {
        console.log(`  -   ${entry.path} (optional, not present)`);
      } else {
        console.log(`  ✗   ${entry.path}: missing (pnpm local:credentials:init)`);
        ok = false;
      }
      continue;
    }

    const env = parseFile(file);
    const errors = (entry.required ?? []).filter((k) => !env[k]).map((k) => `${k} is empty or missing`);
    for (const [k, v] of Object.entries(env)) {
      if (v === GENERATE_PLACEHOLDER) errors.push(`${k} still contains ${GENERATE_PLACEHOLDER}`);
    }
    for (const key of SHARED_KEYS) {
      const value = env[key];
      if (!value) continue;
      const first = shared.get(key);
      if (!first) shared.set(key, { file: entry.path, value });
      else if (first.value !== value) errors.push(`${key} differs from ${first.file}`);
    }
    const warnings: string[] = [];
    if ((fs.statSync(file).mode & 0o077) !== 0) warnings.push(`readable by others (chmod 600 ${file})`);

    const example = path.join(repoRoot(), exampleFor(entry.path));
    if (fs.existsSync(example)) {
      const missing = Object.keys(parseFile(example)).filter((k) => !(k in env));
      if (missing.length) warnings.push(`keys from ${exampleFor(entry.path)} not set: ${missing.join(', ')}`);
    }

    console.log(`  ${errors.length ? '✗' : warnings.length ? '!' : '✓'}   ${entry.path}`);
    errors.forEach((e) => console.log(`        error: ${e}`));
    warnings.forEach((w) => console.log(`        warning: ${w}`));
    if (errors.length) ok = false;
  }

  console.log(ok ? '\nOK' : '\nErrors found.');
  return ok;
}

function withEnv(args: string[]): Promise<number> {
  const sep = args.indexOf('--');
  if (sep < 1 || sep === args.length - 1) {
    throw new Error('Usage: credentials-cli.ts with-env <file>... -- <command...>');
  }
  const files = args.slice(0, sep).map(requireCredentialsFile);
  const command = args.slice(sep + 1);

  // --strict: dotenvx otherwise only warns about a missing or broken file and runs the command anyway.
  const dotenvxArgs = ['run', '--strict', '--quiet', ...files.flatMap((f) => ['-f', f]), '--', ...command];
  return new Promise((resolve) => {
    const child = spawn('dotenvx', dotenvxArgs, {
      stdio: 'inherit',
      env: { ...process.env, SCHAFFE_CREDENTIALS_DIR: credentialsDir() },
    });
    child.on('error', (err) => {
      console.error(`Could not start dotenvx: ${err.message}`);
      resolve(1);
    });
    child.on('close', (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
}

async function main(): Promise<number> {
  const [command, ...args] = process.argv.slice(2);
  switch (command) {
    case 'init':
      init();
      return 0;
    case 'check':
      return check() ? 0 : 1;
    case 'with-env':
      return withEnv(args);
    case 'path':
      if (!args[0]) throw new Error('Usage: credentials-cli.ts path <file>');
      console.log(requireCredentialsFile(args[0]));
      return 0;
    default:
      console.error('Usage: credentials-cli.ts <init|check|with-env <file>... -- <cmd...>|path <file>>');
      return 1;
  }
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(err instanceof MissingCredentialsError ? err.message : err);
    process.exit(1);
  },
);
