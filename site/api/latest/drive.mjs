// Sovereign Website Drive API, v0.5.0. One ES module, no dependencies, no telemetry.
// Pinned: this file never changes once released. Import it from https://drive.google.tool.sovereignweb.site/api/v0.5.0/drive.mjs
// The importing site brings its own Google OAuth client id and registers its own origin and redirect URI in Google Cloud.
// Built on the shared Google base (api-src/base.mjs). Sign-in is Google's OAuth 2.0 token flow for web apps (a redirect, response_type=token). No Google script is loaded.
// The token is kept only for its hour, in this module's memory only: a page reload signs the person out.
export const VERSION = '0.5.0';
export const SCOPES = {
  file: 'https://www.googleapis.com/auth/drive.file',            // files this site creates or the person picks. No restricted review.
  metadata: 'https://www.googleapis.com/auth/drive.metadata.readonly', // RESTRICTED: names, folders, owners and sharing of the whole Drive; no content, no changes
  readonly: 'https://www.googleapis.com/auth/drive.readonly',    // RESTRICTED: read the whole Drive
  full: 'https://www.googleapis.com/auth/drive'                  // RESTRICTED: read and change the whole Drive
};
const API = 'https://www.googleapis.com/drive/v3/';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
export const FOLDER = 'application/vnd.google-apps.folder';
export const EXPORTS = { // default export type for Google's own formats
  'application/vnd.google-apps.document': 'application/pdf',
  'application/vnd.google-apps.spreadsheet': 'text/csv',
  'application/vnd.google-apps.presentation': 'application/pdf',
  'application/vnd.google-apps.drawing': 'image/png'
};
const quote = (s) => "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
const MIME = /^[A-Za-z0-9!#$&^_.+-]+\/[A-Za-z0-9!#$&^_.+-]+(;[\x20-\x7e]*)?$/;
const PERM = 'id,type,role,emailAddress,domain,displayName,allowFileDiscovery,deleted';
// owners, shared and permissions let a page show who has access. Google leaves permissions empty where the person cannot see them (and on shared drive items): call permissions(id) then.
const FIELDS = 'id,name,mimeType,size,modifiedTime,parents,webViewLink,trashed,ownedByMe,shared,owners(displayName,emailAddress,me),permissions(' + PERM + ')';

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


export function createDrive(opts = {}) {
  const g = createGoogle({ ...opts, name: 'drive', scope: opts.scope || SCOPES.file, errorClass: DriveError });
  const env = g.env, json = g.json, call = g.call;

  const api = {
    version: VERSION, scope: g.scope,
    // ----- sign-in (from the shared base) -----
    signIn: g.signIn, handleRedirect: g.handleRedirect, isSignedIn: g.isSignedIn, token: g.token, signOut: g.signOut,

    // ----- read -----
    // list({ parent, q, pageToken, pageSize }) -> { files, nextPageToken }. q is a Drive query; parent adds "'id' in parents".
    async list({ parent, q, pageToken, pageSize = 100 } = {}) {
      const parts = ['trashed=false']; if (parent) parts.push(quote(parent) + ' in parents'); if (q) parts.push('(' + q + ')');
      const p = new URLSearchParams({ q: parts.join(' and '), pageSize: String(pageSize), orderBy: 'folder,name', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true', fields: 'nextPageToken,files(' + FIELDS + ')' });
      if (pageToken) p.set('pageToken', pageToken);
      return json(API + 'files?' + p);
    },
    // all({ parent, q, pageSize }): every matching file, page by page (an async iterator of files). Stop early with break.
    async *all(o = {}) {
      let pageToken;
      do { const r = await api.list({ pageSize: 1000, ...o, pageToken }); for (const f of r.files || []) yield f; pageToken = r.nextPageToken; } while (pageToken);
    },
    // permissions(id) -> every permission on one item: { id, type (user, group, domain, anyone), role, emailAddress, domain, displayName, allowFileDiscovery }.
    async permissions(id) {
      const out = []; let pageToken;
      do {
        const p = new URLSearchParams({ supportsAllDrives: 'true', pageSize: '100', fields: 'nextPageToken,permissions(' + PERM + ')' }); if (pageToken) p.set('pageToken', pageToken);
        const r = await json(API + 'files/' + encodeURIComponent(id) + '/permissions?' + p); out.push(...(r.permissions || [])); pageToken = r.nextPageToken;
      } while (pageToken);
      return out;
    },
    // about() -> { user: { displayName, emailAddress, me } }: who is signed in, so a page can tell its own domain from outside ones.
    about: () => json(API + 'about?fields=' + encodeURIComponent('user(displayName,emailAddress,me)')),
    // search(text) -> files whose name or content contains the text.
    search(text, o = {}) { const t = quote(text); return api.list({ ...o, q: 'name contains ' + t + ' or fullText contains ' + t }); },
    get: (id) => json(API + 'files/' + encodeURIComponent(id) + '?supportsAllDrives=true&fields=' + FIELDS),
    // download(id) -> { bytes: ArrayBuffer, type }. Google's own formats are exported (see EXPORTS) unless you pass a type.
    async download(id, type) {
      const f = await api.get(id);
      if (f.mimeType === FOLDER) throw new DriveError('A folder has no content to download.', 400);
      if (EXPORTS[f.mimeType] || (f.mimeType.startsWith('application/vnd.google-apps.') && type)) return api.exportFile(id, type || EXPORTS[f.mimeType], f);
      const r = await call(API + 'files/' + encodeURIComponent(id) + '?alt=media&supportsAllDrives=true');
      return { bytes: await r.arrayBuffer(), type: f.mimeType, file: f };
    },
    // exportFile(id, mimeType): Docs, Sheets, Slides and Drawings to another format (pdf, docx, xlsx, csv, png and so on).
    async exportFile(id, type, file) {
      const r = await call(API + 'files/' + encodeURIComponent(id) + '/export?mimeType=' + encodeURIComponent(type));
      return { bytes: await r.arrayBuffer(), type, file: file || null };
    },
    async text(id) { const { bytes } = await api.download(id); return new TextDecoder().decode(bytes); },

    // ----- write -----
    // upload(data, { name, type, parent }): data is a Blob, File, string or ArrayBuffer. Multipart, for files up to a few MB.
    async upload(data, { name, type, parent } = {}) {
      const mime = String(type || (data instanceof Blob && data.type) || 'application/octet-stream');
      if (!MIME.test(mime)) throw new DriveError('The type must look like type/subtype (no line breaks).', 400);
      type = mime;
      const blob = data instanceof Blob ? data : new Blob([data], { type });
      const meta = { name: name || data.name || 'untitled' }; if (parent) meta.parents = [parent];
      const b = 'sw' + [...env.crypto.getRandomValues(new Uint8Array(12))].map((x) => x.toString(16).padStart(2, '0')).join('');
      const body = new Blob(['--' + b + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n', JSON.stringify(meta), '\r\n--' + b + '\r\nContent-Type: ' + (type || blob.type || 'application/octet-stream') + '\r\n\r\n', blob, '\r\n--' + b + '--']);
      return json(UPLOAD + '?uploadType=multipart&supportsAllDrives=true&fields=' + FIELDS, { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body });
    },
    createFolder(name, parent) { const m = { name, mimeType: FOLDER }; if (parent) m.parents = [parent]; return json(API + 'files?supportsAllDrives=true&fields=' + FIELDS, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(m) }); },
    async move(id, newParent) {
      const f = await json(API + 'files/' + encodeURIComponent(id) + '?supportsAllDrives=true&fields=parents');
      const p = new URLSearchParams({ addParents: newParent, removeParents: (f.parents || []).join(','), supportsAllDrives: 'true', fields: FIELDS });
      return json(API + 'files/' + encodeURIComponent(id) + '?' + p, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    },
    // trash(id) moves to the Drive bin (recoverable). It never deletes for good.
    trash: (id) => json(API + 'files/' + encodeURIComponent(id) + '?supportsAllDrives=true&fields=' + FIELDS, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) })
  };
  return api;
}
export class DriveError extends GoogleError { constructor(m, status) { super(m); this.name = 'DriveError'; this.status = status; } }
export default createDrive;
