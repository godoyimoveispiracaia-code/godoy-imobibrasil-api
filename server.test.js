import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp, configuration } from './server.js';

// Synthetic fields and credentials, unrelated to the real API contract.
const synthetic = {
  ADMIN_API_KEY: 'synthetic-admin-key-for-testing-only-0000',
  IMOBIBRASIL_USERNAME: 'synthetic-user', IMOBIBRASIL_PASSWORD: 'synthetic-password',
  IMOBIBRASIL_USER_FIELD: 'testUser', IMOBIBRASIL_PASSWORD_FIELD: 'testPassword',
  IMOBIBRASIL_LOGIN_ENCODING: 'json', IMOBIBRASIL_TOKEN_POINTER: '/result/testToken',
  IMOBIBRASIL_STATUS_POINTER: '/result/testActive', IMOBIBRASIL_STATUS_EXPECTED_JSON: 'true',
  IMOBIBRASIL_ENABLED: 'true', IMOBIBRASIL_CONTRACT_CONFIRMED: 'true',
};
const auth = { Authorization: `Bearer ${synthetic.ADMIN_API_KEY}` };
async function launch(t, options) {
  const server = createApp(options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return (path, opts) => fetch(`http://127.0.0.1:${server.address().port}${path}`, opts);
}

test('health does not imply API readiness; admin fails closed without key', async t => {
  const request = await launch(t, { env: {}, fetcher: () => assert.fail('unexpected upstream request') });
  assert.equal((await request('/healthz')).status, 200);
  assert.equal((await request('/v1/status')).status, 503);
  assert.equal((await request('/v1/validate', { method: 'POST' })).status, 503);
});

test('unauthorized and disabled requests never contact the upstream', async t => {
  const request = await launch(t, { env: { ...synthetic, IMOBIBRASIL_ENABLED: 'false' }, fetcher: () => assert.fail('unexpected upstream request') });
  assert.equal((await request('/v1/status')).status, 401);
  assert.equal((await request('/v1/validate', { method: 'POST', headers: auth })).status, 503);
  const status = await (await request('/v1/status', { headers: auth })).json();
  assert.equal(status.enabled, false);
  assert.equal(status.automaticSync, false);
});

test('unconfirmed and incomplete contracts remain blocked', async t => {
  const request = await launch(t, { env: { ...synthetic, IMOBIBRASIL_CONTRACT_CONFIRMED: 'false' }, fetcher: () => assert.fail('unexpected upstream request') });
  assert.equal((await request('/v1/validate', { method: 'POST', headers: auth })).status, 503);
  assert.equal(configuration({ ...synthetic, IMOBIBRASIL_TOKEN_POINTER: '' }).ready, false);
  assert.equal(configuration({ ...synthetic, IMOBIBRASIL_USER_FIELD: 'origin' }).ready, false);
});

test('validation spaces requests, uses fixed hosts, returns only sanitized results', async t => {
  const calls = [];
  let clock = 1000000;
  const request = await launch(t, { env: synthetic, now: () => clock, sleep: async ms => { clock += ms; }, fetcher: async (url, opts) => {
    calls.push({ url, opts, clock });
    return Response.json(calls.length === 1 ? { result: { testToken: 'synthetic-token' } } : { result: { testActive: true }, privateData: 'do-not-expose' });
  } });
  const response = await request('/v1/validate', { method: 'POST', headers: auth });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.ok, true);
  assert.equal(calls[0].url, 'https://api1.imobibrasil.app/v1/app/account/login');
  assert.equal(calls[1].url, 'https://api1.imobibrasil.app/v1/app/account/status');
  assert.equal(calls[1].opts.method, 'GET');
  assert.equal(calls[0].opts.redirect, 'error');
  assert.ok(calls[1].clock - calls[0].clock >= 6100);
  assert.deepEqual(JSON.parse(calls[0].opts.body), { testUser: 'synthetic-user', testPassword: 'synthetic-password', manterLogin: true, origin: 'API' });
  assert.equal(calls[1].opts.headers['X-Authorization'], 'Bearer synthetic-token');
  assert.doesNotMatch(JSON.stringify(result), /synthetic|do-not-expose/);
});

test('HTTP 200 with inactive JSON is a validation failure', async t => {
  let count = 0;
  const request = await launch(t, { env: synthetic, sleep: async () => {}, fetcher: async () => Response.json(++count === 1 ? { result: { testToken: 'test-token' } } : { result: { testActive: false } }) });
  const response = await request('/v1/validate', { method: 'POST', headers: auth });
  assert.equal(response.status, 502);
  assert.equal((await response.json()).ok, false);
});

test('401 stops further logins without automatic retries', async t => {
  let count = 0;
  const request = await launch(t, { env: synthetic, fetcher: async () => { count++; return new Response('sensitive error body', { status: 401 }); } });
  assert.equal((await request('/v1/validate', { method: 'POST', headers: auth })).status, 502);
  assert.equal((await request('/v1/validate', { method: 'POST', headers: auth })).status, 503);
  assert.equal(count, 1);
});

test('429 preserves Retry-After and suppresses retries', async t => {
  let count = 0;
  const request = await launch(t, { env: synthetic, now: () => 1000, sleep: async () => {}, fetcher: async () => { count++; return new Response('', { status: 429, headers: { 'Retry-After': '120' } }); } });
  assert.equal((await request('/v1/validate', { method: 'POST', headers: auth })).status, 502);
  assert.equal((await request('/v1/validate', { method: 'POST', headers: auth })).status, 429);
  assert.equal(count, 1);
});

test('manual validation supports one unambiguous token without exposing its structural path', async t => {
  let count = 0;
  const env = { ...synthetic, IMOBIBRASIL_TOKEN_POINTER: 'auto' };
  assert.equal(configuration(env).ready, true);
  const request = await launch(t, { env, sleep: async () => {}, fetcher: async (url, options) => {
    count++;
    if (count === 1) return Response.json({ opaque_container: { token: 'private-token' } });
    assert.equal(options.headers['X-Authorization'], 'Bearer private-token');
    return Response.json({ result: { testActive: true } });
  } });
  const response = await request('/v1/validate', { method: 'POST', headers: auth });
  assert.equal(response.status, 200);
  assert.doesNotMatch(await response.text(), /private-token|opaque_container/);
});

test('ambiguous automatic tokens block manual account requests', async t => {
  let count = 0;
  const request = await launch(t, { env: { ...synthetic, IMOBIBRASIL_TOKEN_POINTER: 'auto' }, fetcher: async () => {
    count++;
    return Response.json({ token: 'fake-one', data: { token: 'fake-two' } });
  } });
  assert.equal((await request('/v1/validate', { method: 'POST', headers: auth })).status, 502);
  assert.equal(count, 1);
});

test('v2 property route requires existing admin secret and remains disabled by default',async t=>{
 const request=await launch(t,{env:synthetic,fetcher:()=>assert.fail('unexpected upstream')});
 assert.equal((await request('/v2/properties/capabilities')).status,401);
 const response=await request('/v2/properties/capabilities',{headers:auth});
 assert.equal(response.status,200);assert.equal((await response.json()).writesEnabled,false);
 const preview=await request('/v2/properties/preview',{method:'POST',headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify({})});
 assert.equal(preview.status,503);
});
test('scoped read session, denied cross-origin access and protected API assets',async t=>{
 const env={...synthetic,IMOBIBRASIL_ENABLED:'false',GODOY_SESSIONS_ENABLED:'true',GODOY_PROPERTIES_ENABLED:'true'};
 const clock=Date.now();
 let requests=0;
 const request=await launch(t,{env,now:()=>clock,fetcher:async()=>{requests++;throw Error('unexpected');}});
 env.GODOY_SESSIONS_ENABLED='false';
 assert.equal((await request('/painel')).status,404);
 env.GODOY_SESSIONS_ENABLED='true';
 const panel=await request('/painel');
 assert.equal(panel.status,200);assert.match(panel.headers.get('content-security-policy'),/form-action 'none'/);
 assert.doesNotMatch(await panel.text(),new RegExp(env.ADMIN_API_KEY));
 assert.equal((await request('/server.js')).status,404);
 assert.equal((await request('/v2/session/request',{method:'POST'})).status,403);
 // Simulate the same-origin headers a browser supplies to the trusted host.
 const {createPairing,pairing,permitted}=await import('./operation-session.js');
 const invite=createPairing(clock);
 Object.assign(env,{GODOY_SESSION_OPERATION:'read',GODOY_SESSION_REFERENCE:'DEMO',GODOY_SESSION_CODE:invite.code,GODOY_SESSION_UNTIL:invite.expiresAt});
 const req={method:'GET',url:'/v2/properties/capabilities',headers:{host:'godoy-imobibrasil-api.onrender.com','sec-fetch-site':'same-origin',cookie:invite.cookie.split(';')[0]}};
 const session=pairing(req,env,clock);
 assert.ok(permitted(session,'search',{reference:'DEMO'}));
 assert.ok(!permitted(session,'apply',{}));
 assert.equal((await request('/v2/properties/receipt',{method:'POST',headers:{cookie:req.headers.cookie}})).status,401);
 assert.equal(requests,0);
});
