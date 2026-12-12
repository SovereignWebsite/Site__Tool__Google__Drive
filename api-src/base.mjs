// Shared base for the Sovereign Website Google tools (Drive, Chat). Inlined into each published module by tools/api-build.mjs,
// so every module stays one file with one SRI hash. Sign-in is Google's OAuth 2.0 token flow for web apps (a redirect, response_type=token).
// No Google script is loaded. The token is kept only for its hour, in this module's memory only.
class GoogleError extends Error { constructor(m, status) { super(m); this.name = 'GoogleError'; this.status = status; } }
const b64 = (u8) => btoa(String.fromCharCode(...u8));

// Token store: this module's memory only, never IndexedDB, localStorage, sessionStorage, a cookie or a log; a page reload signs the user out.
// (0.3.0 kept AES-GCM ciphertext in IndexedDB; the cell's rule is tokens in memory only, Dinis Cruz 12 Dec 2026.) clear() also deletes any store 0.3.0 left.
function vault(env, dbName) {
  let mem = null;
  const purge = () => { try { env.indexedDB?.deleteDatabase(dbName); } catch {} };
  purge();
  return {
    async put(token, expiresInSec) { mem = { token, exp: Date.now() + Math.min(Number(expiresInSec) || 3600, 3600) * 1000 }; },
    async get() { return mem && mem.exp > Date.now() + 30000 ? mem.token : null; },
    async clear() { mem = null; purge(); }
  };
}


// createGoogle({ clientId, redirectUri, scope, env, name, errorClass, exposeToken })
//   name         the module's own name ("drive", "chat"): its token store and sign-in state are namespaced by it, so two modules on one origin never share a token
//   exposeToken  false by default. token() then throws. Set it only for Google's own widgets (the Picker). The in-memory token does not protect against script on
//                your own origin: any script there can call token(). Your page's CSP and the absence of XSS and third-party script are the real control.
function createGoogle(opts = {}) {
  const env = { fetch: (...a) => globalThis.fetch(...a), indexedDB: globalThis.indexedDB, crypto: globalThis.crypto, location: globalThis.location, history: globalThis.history, sessionStorage: globalThis.sessionStorage, ...(opts.env || {}) };
  const Err = opts.errorClass || GoogleError;
  const scope = [].concat(opts.scope).join(' ');
  const name = String(opts.name || 'google').replace(/[^a-z0-9_-]/gi, ''), tv = vault(env, 'sw-' + name), stateKey = 'sw-' + name + '-state';
  const need = async () => { const t = await tv.get(); if (!t) throw new Err('Not signed in, or the sign-in has ended.', 401); return t; };
  const g = {
    scope,
    signIn() {
      if (!opts.clientId) throw new Err('No clientId: pass your own Google OAuth client id.', 0);
      const state = b64(env.crypto.getRandomValues(new Uint8Array(16))).replace(/[^A-Za-z0-9]/g, '');
      env.sessionStorage.setItem(stateKey, state);
      const redirect = opts.redirectUri || env.location.origin + env.location.pathname;
      const q = new URLSearchParams({ client_id: opts.clientId, redirect_uri: redirect, response_type: 'token', scope, state }); // no include_granted_scopes: a token never carries more than was asked
      env.location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + q);
    },
    async handleRedirect() {
      const h = new URLSearchParams((env.location.hash || '').replace(/^#/, ''));
      if (!h.has('access_token') && !h.has('error')) return { signedIn: !!(await tv.get()), fresh: false };
      const want = env.sessionStorage.getItem(stateKey); env.sessionStorage.removeItem(stateKey);
      env.history.replaceState(null, '', env.location.pathname + env.location.search);
      if (h.has('error')) throw new Err('Google said: ' + h.get('error'), 0);
      if (!want || h.get('state') !== want) throw new Err('The sign-in did not match the request that started it. Try again.', 0);
      // Refuse a token wider than asked (Google returns the granted scopes in the fragment).
      const asked = new Set(scope.split(' ')), got = (h.get('scope') || '').split(/\s+/).filter(Boolean);
      if (got.some((x) => !asked.has(x))) { // refused, and revoked so it does not stay valid at Google for its hour (0.5.0)
        try { await env.fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: h.get('access_token') }).toString() }); } catch {}
        throw new Err('Google returned a token with more access than was asked for. It was refused and revoked.', 0);
      }
      await tv.put(h.get('access_token'), h.get('expires_in'));
      return { signedIn: true, fresh: true };
    },
    isSignedIn: async () => !!(await tv.get()),
    token: async () => { if (!opts.exposeToken) throw new Err('token() is off: pass exposeToken: true only for Google widgets such as the Picker.', 0); return tv.get(); },
    async signOut() { const t = await tv.get(); await tv.clear(); if (t) { try { await env.fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: t }).toString() }); } catch {} } },
    // call(url, init): an authorised fetch. Throws an error with .status and Google's own message.
    async call(url, init = {}) {
      const t = await need();
      const r = await env.fetch(url, { ...init, headers: { Authorization: 'Bearer ' + t, ...(init.headers || {}) } });
      if (r.ok) return r;
      let m = String(r.status); try { m = (await r.json()).error.message || m; } catch {}
      if (r.status === 401) await tv.clear();
      throw new Err(m, r.status);
    },
    json: async (url, init) => (await g.call(url, init)).json(),
    env
  };
  return g;
}
