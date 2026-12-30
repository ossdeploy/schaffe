#!/usr/bin/env node
// The command line of Schaffe. One file without dependencies: it signs in through the browser and calls the same API as the web app.
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { parseArgs } from 'node:util';

const HELP = `schaffe: people, org units, talks and goals from the command line

  schaffe login <url>                     sign in with the browser, for example https://hr.your-company.com
  schaffe logout                          sign out and revoke the token
  schaffe whoami                          who is signed in, with which role

  schaffe tables                          every table and function you may use
  schaffe describe <name>                 columns of a table, parameters of a function
  schaffe list <table> [column=value]     rows; --select, --order, --limit, --offset
  schaffe get <table> <id>                one row
  schaffe create <table> <json>
  schaffe update <table> <id> <json>
  schaffe delete <table> <id>
  schaffe call <function> [<json>]        for example: schaffe call search '{"q":"Mia"}'
  schaffe upload <training-id> <file.zip> the SCORM course of a training
  schaffe http <METHOD> <path> [<json>]   any other address, for example: schaffe http GET /api/me

A filter is column=value, or column=operator.value: status=active  start_date=gte.2026-01-01  name=ilike.*mia*
Tables without an id take a filter in its place: schaffe update features key=okrs '{"enabled":true}'
- instead of <json> reads it from the standard input. Results are JSON.

Scripts and pipelines: set SCHAFFE_URL and SCHAFFE_TOKEN (create one on the page "Access tokens").`;

class CliError extends Error {}
const OPERATOR = /^(not\.)?(eq|neq|gt|gte|lt|lte|like|ilike|match|imatch|in|is|isdistinct|cs|cd|ov|fts|plfts|phfts|wfts)[.(]/;
const file = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'schaffe', 'token.json');
const say = (text) => process.stderr.write(`${text}\n`);

/** Only the origin; without https a token could be read on the way. */
function origin(value) {
  if (!URL.canParse(value)) throw new CliError(`Not an address: ${value}`);
  const url = new URL(value);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) throw new CliError('The address must start with https://');
  return url.origin;
}

function saved() {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
}

/** A token is only ever sent to the address it was made for. */
function account() {
  const { SCHAFFE_URL: url, SCHAFFE_TOKEN: token } = process.env;
  if (token) {
    if (!url) throw new CliError('Set SCHAFFE_URL together with SCHAFFE_TOKEN.');
    return { url: origin(url), token };
  }
  const found = saved();
  if (!found || (url && origin(url) !== found.url)) throw new CliError(`Not signed in${url ? ` at ${url}` : ''}. Run: schaffe login ${url ?? '<url>'}`);
  return found;
}

async function send(url, init) {
  let res;
  try {
    res = await fetch(url, { ...init, redirect: 'error' });
  } catch (e) {
    throw new CliError(`No answer from ${new URL(url).origin}: ${e.cause?.message ?? e.message}`);
  }
  const text = await res.text();
  let body;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { res, body };
}

async function api(method, path, { body, type = 'application/json', headers } = {}) {
  const { url, token } = account();
  const target = new URL(path, url);
  if (target.origin !== url || !path.startsWith('/')) throw new CliError('The path must start with /, for example /api/me');
  const { res, body: answer } = await send(target, { method, body, headers: { Authorization: `Bearer ${token}`, ...(body !== undefined && { 'Content-Type': type }), ...headers } });
  if (res.status === 401) throw new CliError(`Signed out: the token is invalid or has expired. Run: schaffe login ${url}`);
  if (!res.ok) throw new CliError([answer?.message ?? `${res.status} ${res.statusText}`, answer?.details, answer?.hint].filter(Boolean).join('\n'));
  return answer;
}

const spec = () => api('GET', '/api/rest/');
const rest = (method, name, query, body) =>
  api(method, `/api/rest/${encodeURIComponent(name)}${query?.size ? `?${query}` : ''}`, { body, headers: method === 'GET' ? {} : { Prefer: 'return=representation' } });

function filter(text) {
  const at = text.indexOf('=');
  if (at < 1) throw new CliError(`Not a filter: ${text}. Write column=value.`);
  const value = text.slice(at + 1);
  return [text.slice(0, at), OPERATOR.test(value) ? value : `eq.${value}`];
}
const row = (id) => new URLSearchParams([id.includes('=') ? filter(id) : ['id', `eq.${id}`]]);

function json(text) {
  const source = text === '-' ? readFileSync(0, 'utf8') : text;
  try {
    JSON.parse(source);
  } catch (e) {
    throw new CliError(`Not valid JSON: ${e.message}`);
  }
  return source;
}

/** Nothing found is an error: a script must not go on as if it had changed something. */
function one(rows) {
  if (!Array.isArray(rows) || rows.length === 0) throw new CliError('No such row, or you may not see or change it.');
  return rows.length === 1 ? rows[0] : rows;
}

async function login(address) {
  const url = origin(address);
  const post = (path, body) => send(`${url}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const { res, body: start } = await post('/api/oauth/device', { client_name: `Schaffe CLI on ${hostname()}`.slice(0, 100) });
  if (!res.ok || !start?.device_code) throw new CliError(`${url} does not offer this sign-in (${res.status}). Is it Schaffe 0.10 or newer?`);
  say(`Open ${start.verification_uri_complete}\nand allow the code ${start.user_code}`);
  const end = Date.now() + start.expires_in * 1000;
  while (Date.now() < end) {
    await new Promise((resolve) => setTimeout(resolve, start.interval * 1000));
    const { res: done, body } = await post('/api/oauth/token', { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: start.device_code });
    if (done.ok) {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      writeFileSync(file, JSON.stringify({ url, token: body.access_token }), { mode: 0o600 });
      chmodSync(file, 0o600); // the mode above only counts for a new file
      say(`Signed in. The token is in ${file} and works for ${Math.round(body.expires_in / 86_400)} days.`);
      return undefined;
    }
    if (body?.error === 'access_denied') throw new CliError('Denied in the browser.');
    if (body?.error !== 'authorization_pending') break;
  }
  throw new CliError('The code has expired. Run the command again.');
}

/** name: [number of arguments at least, at most, what it does] */
const COMMANDS = {
  login: [0, 1, (url) => login(url ?? process.env.SCHAFFE_URL ?? saved()?.url ?? '')],
  logout: [0, 0, async () => {
    if (process.env.SCHAFFE_TOKEN) throw new CliError('SCHAFFE_TOKEN is set: revoke it on the page "Access tokens".');
    try {
      await api('DELETE', '/api/access-tokens/current');
      say('Signed out.');
    } catch (e) {
      say(`The token was not revoked: ${e.message}`);
    }
    rmSync(file, { force: true });
  }],
  whoami: [0, 0, async () => ({ url: account().url, ...(await api('GET', '/api/me')) })],
  tables: [0, 0, async () => {
    const { paths } = await spec();
    const entries = Object.entries(paths).filter(([path]) => path !== '/').map(([path, methods]) => [path.replace(/^\/(rpc\/)?/, ''), Object.values(methods)[0].summary ?? '', path.startsWith('/rpc/')]);
    const names = (functions) => Object.fromEntries(entries.filter((e) => e[2] === functions).map(([name, summary]) => [name, summary]).sort());
    return { tables: names(false), functions: names(true) };
  }],
  describe: [1, 1, async (name) => {
    const { paths, definitions } = await spec();
    const found = definitions[name] ?? paths[`/rpc/${name}`]?.post.parameters.find((p) => p.in === 'body')?.schema;
    if (!found) throw new CliError(`No table or function "${name}". See: schaffe tables`);
    return found;
  }],
  list: [1, Infinity, (table, ...args) => {
    const options = args.pop();
    return rest('GET', table, new URLSearchParams([...args.map(filter), ...Object.entries(options)]));
  }],
  get: [2, 2, async (table, id) => one(await rest('GET', table, row(id)))],
  create: [2, 2, async (table, body) => one(await rest('POST', table, null, json(body)))],
  update: [3, 3, async (table, id, body) => one(await rest('PATCH', table, row(id), json(body)))],
  delete: [2, 2, async (table, id) => one(await rest('DELETE', table, row(id)))],
  call: [1, 2, (name, body = '{}') => api('POST', `/api/rest/rpc/${encodeURIComponent(name)}`, { body: json(body) })],
  upload: [2, 2, async (id, path) => {
    if (!existsSync(path)) throw new CliError(`No such file: ${path}`);
    await api('PUT', `/api/trainings/${encodeURIComponent(id)}/package?name=${encodeURIComponent(basename(path))}`, { body: readFileSync(path), type: 'application/zip' });
    say('Uploaded.');
  }],
  http: [2, 3, (method, path, body) => api(method.toUpperCase(), path, { body: body === undefined ? undefined : json(body) })],
};

async function main() {
  const option = { type: 'string' };
  let parsed;
  try {
    parsed = parseArgs({ allowPositionals: true, options: { select: option, order: option, limit: option, offset: option, help: { type: 'boolean', short: 'h' } } });
  } catch (e) {
    throw new CliError(e.message);
  }
  const { help, ...options } = parsed.values;
  const [name, ...args] = parsed.positionals;
  if (help || !name || name === 'help') return console.log(HELP);
  if (!Object.hasOwn(COMMANDS, name)) throw new CliError(`Unknown command "${name}". See: schaffe help`);
  const [min, max, run] = COMMANDS[name];
  if (args.length < min || args.length > max) throw new CliError(`Wrong number of arguments for "${name}". See: schaffe help`);
  if (name !== 'list' && Object.keys(options).length > 0) throw new CliError('--select, --order, --limit and --offset belong to "list".');
  const result = await run(...args, ...(name === 'list' ? [options] : []));
  if (result !== undefined && result !== null) console.log(JSON.stringify(result, null, 2));
}

main().catch((e) => {
  if (!(e instanceof CliError)) throw e;
  say(e.message);
  process.exitCode = 1;
});
