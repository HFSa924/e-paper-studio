import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handleGateway, upstreamPolicy } from '../gateway-worker.js';

const site = 'https://hfsa924.github.io';
const request = (path, origin = site) => new Request('https://worker.example' + path, {
  headers: { Origin: origin }
});
const via = url => '/?url=' + encodeURIComponent(url);
const planes = 'https://api.adsb.lol/v2/point/22.2/113.5/55';
const sampleCache = () => {
  const cache = new Map();
  return {
    match: async request => cache.get(request.url)?.clone(),
    put: async (request, response) => cache.set(request.url, response),
  };
};

test('restrict provider path, params, scope, and origin', async () => {
  assert.equal(upstreamPolicy(new URL(planes)).id, 'adsblol');
  for (const url of [
    'https://example.com/',
    'https://api.adsb.lol/v2/point/99/113.5/55',
    'https://api.adsb.lol/v2/point/22/113.5/271',
    planes + '?query=1',
    'https://user:password@api.adsb.lol/v2/point/22/113/20',
    'https://www.hko.gov.hk/wxinfo/radars/%2Fsecret.png',
    'https://opensky-network.org/api/states/all',
    'https://opensky-network.org/api/states/all?lamin=1&lamax=89&lomin=1&lomax=2'
  ]) assert.equal(upstreamPolicy(new URL(url)), null, url);
  const forbidden = await handleGateway(request(via('https://example.com/')), {}, {}, () => assert.fail());
  assert.equal(forbidden.status, 403);
  assert.equal((await forbidden.json()).error, 'UPSTREAM_DENIED');
  assert.equal((await handleGateway(request('/health', 'https://other.example'))).status, 403);
  assert.equal((await (await handleGateway(request('/health'))).json()).version, '0.3.0');
});

test('legacy and provider routes share normalized public responses and cache hits', async () => {
  const cache = sampleCache();
  let calls = 0;
  const upstream = async url => {
    ++calls;
    assert.equal(url, planes);
    return Response.json({ ac: [] });
  };
  const one = await handleGateway(request(via(planes)), {}, {}, upstream, cache);
  const two = await handleGateway(request('/v1/adsblol/22.2/113.5/55'), {}, {}, upstream, cache);
  assert.equal(one.headers.get('X-Gateway-Cache'), 'MISS');
  assert.equal(two.headers.get('X-Gateway-Cache'), 'HIT');
  assert.equal(calls, 1);
  assert.deepEqual(await two.json(), { ac: [] });
  assert.equal(two.headers.get('Access-Control-Allow-Origin'), site);
});

test('429 uses Retry-After and independent provider cooldown; invalid bodies and redirects fail closed', async () => {
  const cache = sampleCache();
  const limit = await handleGateway(request(via(planes)), {}, {},
    async () => new Response('slow down', { status: 429, headers: { 'Retry-After': '21' } }), cache);
  assert.equal(limit.status, 429);
  assert.equal(limit.headers.get('Retry-After'), '21');
  const paused = await handleGateway(request(via(planes)), {}, {}, () => assert.fail(), cache);
  assert.equal(paused.status, 429);
  assert.equal(paused.headers.get('X-Gateway-Cache'), 'BACKOFF');
  const jump = await handleGateway(request(via(planes)), {}, {},
    async () => Response.redirect('https://example.com/'));
  assert.equal((await jump.json()).error, 'REDIRECT_DENIED');
  const html = await handleGateway(request(via(planes)), {}, {}, async () => new Response('<html>'));
  assert.equal((await html.json()).error, 'UNEXPECTED_RESPONSE');
  const tooLarge = await handleGateway(request(via(planes)), {}, {},
    async () => new Response('abc', { headers: { 'Content-Length': '3150000' } }));
  assert.equal((await tooLarge.json()).error, 'INVALID_SIZE');
});

test('OpenSky token stays on its provider and authenticated results skip the shared cache', async () => {
  const cache = sampleCache();
  const path = '/v1/opensky?lamin=22&lamax=23&lomin=113&lomax=114';
  const env = { OPENSKY_CLIENT_ID: 'fixture-client', OPENSKY_CLIENT_SECRET: 'fixture-secret' };
  const token = 'mock-authorization-token_0123456789';
  let tokens = 0, probes = 0;
  const upstream = async (url, init) => {
    const target = new URL(url);
    if (target.hostname === 'auth.opensky-network.org') {
      tokens++;
      assert.equal(init.method, 'POST');
      assert.equal(init.body.get('client_secret'), 'fixture-secret');
      return Response.json({ access_token: token, expires_in: 300 });
    }
    probes++;
    assert.equal(target.hostname, 'opensky-network.org');
    assert.equal(init.headers.Authorization, 'Bearer ' + token);
    return Response.json({ time: 1795980000, states: [] });
  };
  for (let i = 0; i < 2; i++) {
    const result = await handleGateway(request(path), env, {}, upstream, cache);
    assert.equal(result.status, 200);
    assert.equal(result.headers.get('X-Gateway-Cache'), 'MISS');
    assert.equal(result.headers.get('Authorization'), null);
  }
  assert.deepEqual([tokens, probes], [1, 2]);
});
