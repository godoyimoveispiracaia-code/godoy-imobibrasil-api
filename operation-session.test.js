import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createPairing, logoutCookie, pairing, permitted, sameOrigin} from './operation-session.js';

const now = Date.parse('2026-12-22T15:30:00.000Z');
const host = 'godoy-imobibrasil-api.onrender.com';
const reference = 'AB-123';
const {code, cookie, expiresAt} = createPairing(now);
const [cookiePair] = cookie.split(';');
const [name, token] = cookiePair.split('=');
const env = {GODOY_SESSIONS_ENABLED:'true', GODOY_SESSION_REFERENCE:reference,
  GODOY_SESSION_CODE:code, GODOY_SESSION_UNTIL:expiresAt, GODOY_SESSION_OPERATION:'update'};
const headers = {host, origin:'https://'+host, 'sec-fetch-site':'same-origin',
  'sec-fetch-mode':'same-origin','x-forwarded-proto':'https',
  cookie:'other=ok; '+cookiePair, 'content-type':'application/json'};
const req = {method:'POST',url:'/v2/properties/preview',headers};
const changed = h => ({...req, headers:{...headers,...h}});

test('pairing code binds an unpredictable host-only cookie with a 20-minute lifetime', () => {
  assert.match(name, /^__Host-/);
  for (const c of [cookie,logoutCookie]) {
    for (const flag of ['Path=/','HttpOnly','Secure','SameSite=Strict']) assert.ok(c.split('; ').includes(flag));
    assert.doesNotMatch(c,/domain=/i);
  }
  assert.ok(logoutCookie.startsWith(name+'=; Max-Age=0;'));
  assert.match(cookie, /Max-Age=1200;/);
  assert.equal(createHash('sha256').update(token).digest('hex'),code);
  assert.equal(Date.parse(expiresAt),now+1200000);
  assert.notEqual(createPairing(now).code,code);
  assert.deepEqual(pairing(req,env,now), {reference,operation:'update',code,expires:now+1200000});
  for(const bad of [undefined, '', cookiePair+'; '+cookiePair,name+'='+code, cookiePair+'1',
    cookiePair.replace(/\d+$/,String(now+60000)), createPairing(now).cookie, logoutCookie]) {
    assert.equal(pairing(changed({cookie:bad}),env,now),null);
  }
});

test('expiry is the earlier of strict UTC authorization and immutable cookie expiration', () => {
  const until = val => ({...env,GODOY_SESSION_UNTIL:val});
  const short = until('2026-12-22T15:31:00Z');
  assert.equal(pairing(req,short,now).expires,now+60000);
  assert.equal(pairing(req,short,now+60000),null);
  const late = until('2026-12-22T17:00:00Z');
  assert.equal(pairing(req,late,now).expires,now+1200000);
  assert.equal(pairing(req,late,now+1200000),null);
  assert.equal(pairing(req,env,now-1),null);
  for (const val of [undefined, '', '2027-02-30T12:00:00Z','2026-12-22','2026-12-22T15:49:00','invalid']) {
    assert.equal(pairing(req,until(val),now),null);
  }
});

test('all environment scope fields must be configured and match exactly', () => {
  for (const key of Object.keys(env)) assert.equal(pairing(req,{...env,[key]:undefined},now),null);
  for (const bad of [{GODOY_SESSIONS_ENABLED:'1'}, {GODOY_SESSION_REFERENCE:'   '},
    {GODOY_SESSION_REFERENCE:'*'}, {GODOY_SESSION_OPERATION:'delete'}, {GODOY_SESSION_OPERATION:'read,update'},
    {GODOY_SESSION_CODE:'0'.repeat(64)}, {GODOY_SESSION_CODE:'short'}]) {
    assert.equal(pairing(req,{...env,...bad},now),null);
  }
});

test('session requests must be same-origin JSON POST or GET capabilities', () => {
  for (const bad of [{host:'other'}, {origin:undefined}, {origin:'null'}, {origin:'http://'+host},
    {origin:'https://'+host+'.example.com'}, {'sec-fetch-site':'same-site'}, {'sec-fetch-site':undefined},
    {'sec-fetch-mode':'navigate'}, {'x-forwarded-proto':'http'}, {'content-type':'text/plain'},
    {'content-type':'application/json-evil'}, {'content-type':undefined}]) {
    assert.equal(pairing(changed(bad),env,now),null);
  }
  const get = {...changed({origin:undefined,'content-type':undefined}),method:'GET',url:'/v2/properties/capabilities'};
  assert.ok(pairing(get,env,now));
  assert.equal(sameOrigin({...get,url:'/v2/properties/apply'}),false);
  assert.equal(sameOrigin({...req,method:'OPTIONS'}),false);
  assert.ok(sameOrigin(changed({'content-type':'application/json; charset=utf-8'})));
});

test('each authorized scope grants only its intended actions and exact reference', () => {
  for (const operation of ['read','create','update','upload','order','status','cover']) {
    const session = pairing(req,{...env,GODOY_SESSION_OPERATION:operation},now);
    assert.ok(permitted(session,'capabilities'));
    for (const action of ['read','search','inspect','photos']) {
      assert.equal(permitted(session,action,{reference}),action!=='photos'||['read','cover','order','upload'].includes(operation));
      assert.equal(permitted(session,action,{reference:'ab-123'}),false);
      assert.equal(permitted(session,action,{}),false);
    }
    assert.equal(permitted(session,'types'),['create','read'].includes(operation));
    for (const action of ['apply','receipt']) assert.equal(permitted(session,action),operation!=='read');
    for (const action of ['delete','portals','permissions','unknown']) assert.equal(permitted(session,action),false);
    const preview = operation==='create' ? {operation,fields:{referenciaImovel:reference}} : {operation,reference};
    assert.equal(permitted(session,'preview',preview),operation!=='read');
    assert.equal(permitted(session,'preview',{...preview,reference:'wrong'}),false);
    assert.equal(permitted(session,'preview',{...preview,fields:{referenciaImovel:'wrong'}}),false);
    assert.equal(permitted(session,'preview',{...preview,operation:operation==='status'?'cover':'status'}),false);
  }
  assert.equal(permitted(null,'capabilities'),false);
  assert.equal(permitted({operation:'delete',reference},'apply'),false);
});
