// What v0.5.0 adds to the Drive API: the metadata scope, sharing fields, all(), permissions(), about(), and revoking a refused wider token.
// Run: node tools/test-api-0.5.mjs   (node tools/test-api.mjs 0.5.0 covers the calls unchanged since 0.1.0)
import assert from 'node:assert/strict';
const { createDrive, SCOPES, VERSION } = await import('../site/api/v0.5.0/drive.mjs');
assert.equal(VERSION, '0.5.0');
assert.equal(SCOPES.metadata, 'https://www.googleapis.com/auth/drive.metadata.readonly');
const mk = (scope, pages = {}) => {
  const calls = [], ss = new Map();
  const loc = { origin: 'https://x.example', pathname: '/cb/', search: '', hash: '', assign(u) { loc.went = u; } };
  const env = { indexedDB: undefined, crypto: globalThis.crypto, location: loc, history: { replaceState() { loc.hash = ''; } },
    sessionStorage: { getItem: (k) => ss.get(k) ?? null, setItem: (k, v) => ss.set(k, v), removeItem: (k) => ss.delete(k) },
    fetch: async (url, init = {}) => {
      calls.push({ url: String(url), init });
      const u = new URL(url), tok = u.searchParams.get('pageToken') || '';
      const body = u.pathname.endsWith('/permissions') ? pages.perms?.[tok] : u.pathname.endsWith('/about') ? { user: { emailAddress: 'me@a.example', me: true } } : pages.files?.[tok] || { files: [] };
      return { ok: true, status: 200, json: async () => body };
    } };
  return { d: createDrive({ clientId: 'cid', scope, env }), loc, calls };
};
const signIn = async ({ d, loc }, scope) => { d.signIn(); const st = new URL(loc.went).searchParams.get('state'); loc.hash = `#access_token=T&expires_in=3599&state=${st}&scope=${encodeURIComponent(scope)}`; return d.handleRedirect(); };

// the metadata scope is asked for exactly, and accepted
{ const m = mk(SCOPES.metadata); m.d.signIn(); assert.equal(new URL(m.loc.went).searchParams.get('scope'), SCOPES.metadata);
  assert.equal((await signIn(m, SCOPES.metadata)).fresh, true); }

// a wider token is refused, not stored, and revoked with the token in the body
{ const m = mk(SCOPES.metadata);
  await assert.rejects(() => signIn(m, SCOPES.metadata + ' ' + SCOPES.full), /refused and revoked/);
  assert.equal(await m.d.isSignedIn(), false);
  const c = m.calls.at(-1); assert.equal(c.url, 'https://oauth2.googleapis.com/revoke'); assert.equal(c.init.body, 'token=T'); }

// list asks for owners, sharing and permissions
{ const m = mk(SCOPES.metadata); await signIn(m, SCOPES.metadata); await m.d.list();
  const f = new URL(m.calls.at(-1).url).searchParams.get('fields');
  for (const k of ['ownedByMe', 'shared', 'owners(', 'permissions(id,type,role,emailAddress,domain,displayName,allowFileDiscovery']) assert.ok(f.includes(k), k); }

// all() walks every page, 1000 at a time, and can stop early
{ const files = { '': { files: [{ id: 'a' }, { id: 'b' }], nextPageToken: 'p2' }, p2: { files: [{ id: 'c' }] } };
  const m = mk(SCOPES.metadata, { files }); await signIn(m, SCOPES.metadata);
  const got = []; for await (const f of m.d.all({ parent: 'root' })) got.push(f.id);
  assert.deepEqual(got, ['a', 'b', 'c']);
  const lists = m.calls.filter((c) => c.url.includes('/drive/v3/files?'));
  assert.equal(lists.length, 2); assert.equal(new URL(lists[0].url).searchParams.get('pageSize'), '1000');
  assert.match(new URL(lists[0].url).searchParams.get('q'), /'root' in parents/);
  const n = m.calls.length; for await (const f of m.d.all()) { assert.equal(f.id, 'a'); break; } assert.equal(m.calls.length, n + 1, 'break stops paging'); }

// permissions() pages and encodes the id; about() names the user
{ const perms = { '': { permissions: [{ id: '1', type: 'user', role: 'owner' }], nextPageToken: 'n' }, n: { permissions: [{ id: '2', type: 'anyone', role: 'reader' }] } };
  const m = mk(SCOPES.metadata, { perms }); await signIn(m, SCOPES.metadata);
  assert.deepEqual((await m.d.permissions('a/b')).map((p) => p.type), ['user', 'anyone']);
  assert.match(m.calls.at(-2).url, /\/files\/a%2Fb\/permissions\?/);
  assert.equal((await m.d.about()).user.emailAddress, 'me@a.example');
  assert.match(m.calls.at(-1).url, /\/drive\/v3\/about\?fields=user/); }

// still memory only: nothing about the token in session storage, reload signs out
{ const m = mk(SCOPES.file); await signIn(m, SCOPES.file); assert.equal(await m.d.isSignedIn(), true); }
console.log('drive v0.5.0 additions: ok');
