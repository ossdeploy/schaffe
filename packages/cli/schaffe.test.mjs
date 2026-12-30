import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const home = mkdtempSync(join(tmpdir(), 'schaffe-cli-'));
const file = join(home, 'schaffe', 'token.json');
const seen = [];
let polls = 0;
let server;
let url;

before(async () => {
  server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    seen.push({ method: req.method, url: decodeURIComponent(req.url), auth: req.headers.authorization, body });
    const answer = (status, value) => res.writeHead(status, { 'content-type': 'application/json' }).end(value === undefined ? '' : JSON.stringify(value));
    if (req.url === '/api/oauth/device') return answer(200, { device_code: 'secret', user_code: 'BCDF-GHJK', verification_uri_complete: `${url}/connect?code=BCDF-GHJK`, expires_in: 5, interval: 0.01 });
    if (req.url === '/api/oauth/token') return ++polls < 3 ? answer(400, { error: 'authorization_pending' }) : answer(200, { access_token: 'schaffe_t', expires_in: 86_400 });
    if (req.headers.authorization !== 'Bearer schaffe_t') return answer(401, { message: 'no' });
    if (req.url === '/api/access-tokens/current') return answer(204);
    if (req.url.startsWith('/api/rest/moved')) return res.writeHead(302, { location: 'http://127.0.0.1:1/' }).end();
    if (req.url.includes('eq.missing')) return answer(200, []);
    if (req.url.includes('/forbidden')) return answer(403, { message: 'permission denied', hint: 'HR only' });
    return answer(200, [{ id: '1' }]);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  rmSync(home, { recursive: true });
});

function run(args, { env = {}, input = '' } = {}) {
  return new Promise((resolve) => {
    const clean = { ...process.env, SCHAFFE_URL: '', SCHAFFE_TOKEN: '' };
    const child = spawn(process.execPath, [join(import.meta.dirname, 'schaffe.mjs'), ...args], { env: { ...clean, XDG_CONFIG_HOME: home, ...env } });
    let [out, err] = ['', ''];
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('close', (code) => resolve({ code, out, err }));
    child.stdin.end(input);
  });
}

test('signs in through the browser and keeps the token readable only by the user', async () => {
  const before = await run(['whoami']);
  assert.equal(before.code, 1);
  assert.match(before.err, /schaffe login/);
  const { code, err, out } = await run(['login', `${url}/people?x=1`]);
  assert.equal(code, 0, err);
  assert.match(err, /BCDF-GHJK/);
  assert.ok(!`${out}${err}`.includes('schaffe_t'), 'the token is not printed');
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { url, token: 'schaffe_t' });
  assert.equal(statSync(file).mode & 0o777, 0o600);
});

test('sends filters, rows and functions to the right place', async () => {
  const last = async (...args) => {
    const result = await run(args, { input: '{"from":"stdin"}' });
    assert.equal(result.code, 0, result.err);
    const { method, url: path, body } = seen.at(-1);
    return `${method} ${path} ${body}`.trim();
  };
  assert.equal(await last('list', 'people', 'status=active', 'start_date=gte.2026-01-01', '--limit', '5'), 'GET /api/rest/people?status=eq.active&start_date=gte.2026-01-01&limit=5');
  assert.equal(await last('list', 'people', 'email=a.b=c'), 'GET /api/rest/people?email=eq.a.b=c');
  assert.equal(await last('get', 'people', '7'), 'GET /api/rest/people?id=eq.7');
  assert.equal(await last('create', 'okrs', '-'), 'POST /api/rest/okrs {"from":"stdin"}');
  assert.equal(await last('update', 'features', 'key=okrs', '{"enabled":true}'), 'PATCH /api/rest/features?key=eq.okrs {"enabled":true}');
  assert.equal(await last('delete', 'okrs', '7'), 'DELETE /api/rest/okrs?id=eq.7');
  assert.equal(await last('call', 'search', '{"q":"Mia"}'), 'POST /api/rest/rpc/search {"q":"Mia"}');
  assert.equal(await last('http', 'get', '/api/me'), 'GET /api/me');
});

test('fails with a reason instead of doing something else', async () => {
  const fails = async (args, reason, env) => {
    const count = seen.length;
    const { code, err, out } = await run(args, { env });
    assert.equal(code, 1, args.join(' '));
    assert.match(err, reason);
    assert.equal(out, '');
    return seen.length - count;
  };
  await fails(['update', 'okrs', 'missing', '{}'], /No such row/);
  await fails(['list', 'forbidden'], /permission denied\nHR only/);
  // nothing is sent at all
  assert.equal(await fails(['delete', 'okrs'], /number of arguments/), 0);
  assert.equal(await fails(['update', 'okrs', '1', '{oops'], /Not valid JSON/), 0);
  assert.equal(await fails(['toString'], /Unknown command/), 0);
  assert.equal(await fails(['login', 'http://schaffe.ossdeploy.com'], /https/), 0);
});

test('the token goes to no other address', async () => {
  const count = seen.length;
  assert.match((await run(['http', 'GET', '//evil.ossdeploy.com/x'])).err, /must start with/);
  assert.match((await run(['whoami'], { env: { SCHAFFE_URL: 'https://other.ossdeploy.com' } })).err, /Not signed in/);
  assert.match((await run(['whoami'], { env: { SCHAFFE_TOKEN: 'x' } })).err, /SCHAFFE_URL/);
  assert.equal(seen.length, count);
  assert.equal((await run(['list', 'moved'])).code, 1, 'redirects are not followed');
});

test('signing out revokes the token and deletes it', async () => {
  assert.equal((await run(['logout'])).code, 0);
  assert.equal(seen.at(-1).url, '/api/access-tokens/current');
  assert.ok(!existsSync(file));
});
