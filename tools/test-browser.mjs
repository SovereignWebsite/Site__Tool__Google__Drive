// Drive the real page controller with tiny local DOM and Google doubles.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { setImmediate as tick } from 'node:timers/promises';
import { SCOPES } from '../site/api/v0.5.0/drive.mjs';

class Element {
  children = [];
  listeners = {};
  dataset = {};
  value = '';
  textContent = '';
  constructor(tag) { this.tag = tag; }
  setAttribute(key, value) { this[key] = value; }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  async click() { await this.listeners.click(); await tick(); }
  focus() {}
  scrollIntoView() {}
}

const config = { clientId: 'example-client', scope: SCOPES.file };
const storage = new Map();
const calls = [];
const ss = {
  getItem: k => storage.get(k),
  setItem: (k, v) => storage.set(k, v),
  removeItem: k => storage.delete(k)
};
let sequence = 0;
async function mount(page, { search = '', hash = '', cfg = config } = {}) {
  const html = readFileSync(new URL('../site/app/' + page + '/index.html', import.meta.url), 'utf8');
  const elements = new Map();
  for (const [, tag, id, tail] of html.matchAll(/<(\w+) [^>]*?id="([^"]+)"([^>]*)>/g)) {
    assert.ok(!elements.has(id));
    const node = new Element(tag);
    node.hidden = tail.includes('hidden');
    elements.set(id, node);
  }
  const get = id => { assert.ok(elements.has(id), 'Missing element ' + id); return elements.get(id); };
  const body = new Element('body');
  body.dataset.page = page;
  const location = {
    origin: 'https://drive.example', pathname: '/app/' + page + '/', search, hash,
    assign(url) { this.went = url; }
  };
  Object.assign(globalThis, {
    window: { DRIVE_CONFIG: cfg, addEventListener() {} },
    document: { body, createElement: tag => new Element(tag), getElementById: get },
    location, history: { replaceState() { location.hash = ''; } }, sessionStorage: ss,
    fetch: async (url, options) => {
      calls.push({ url, options });
      if (new URL(url).pathname === '/drive/v3/about') return Response.json({ user: { emailAddress: 'me@drive.example', me: true } });
      if (new URL(url).pathname === '/drive/v3/files/abc') {
        return Response.json({ id: 'abc', name: 'Picked.txt', mimeType: 'text/plain' });
      }
      return Response.json({ files: [{ id: 'sample', name: '<b>Safe text</b>', mimeType: 'text/plain' }] });
    }
  });
  await import('../site/app/app.js?test=' + sequence++);
  await tick();
  return get;
}

test('Demo works with a configured site and makes zero Google calls', async () => {
  storage.clear();
  calls.length = 0;
  const get = await mount('browse', { search: '?demo' });
  const rows = () => get('items').children;
  assert.equal(get('work').hidden, false);
  assert.equal(rows().length, 15);
  await get('more').click();
  assert.equal(rows().length, 19);
  await get('pick').click();
  assert.equal(rows().length, 2);
  await rows()[0].children[0].children[0].click();
  assert.equal(get('destination').textContent, 'Community garden');
  get('newname').value = 'Reports';
  await get('mkdir').click();
  assert.match(get('status').textContent, /Added Reports/);
  get('upfile').files = [new File(['<script>alert(1)</script>'], 'sample.html', { type: 'text/html' })];
  await get('upload').click();
  get('query').value = 'sample.html';
  await get('search').click();
  assert.equal(rows().length, 1);
  await rows()[0].children[4].children[0].click();
  assert.equal(get('pbody').children[0].tag, 'pre');
  assert.equal(get('pbody').children[0].textContent, '<script>alert(1)</script>');
  await get('close').click();
  assert.equal(get('preview').hidden, true);
  await get('disconnect').click();
  assert.equal(get('work').children.length, 0);
  assert.equal(get('needs').hidden, false);
  assert.equal(calls.length, 0);
  assert.equal(storage.size, 0);
});

test('Only the file scope can start sign-in. A valid redirect lists files, then disconnect revokes', async () => {
  storage.clear();
  calls.length = 0;
  for (const cfg of [{}, { ...config, scope: SCOPES.full }]) {
    const get = await mount('connect', { cfg });
    assert.equal(get('connect').disabled, true);
    assert.equal(get('notready').hidden, false);
  }
  const connect = await mount('connect');
  await connect('connect').click();
  const url = new URL(location.went);
  assert.equal(url.searchParams.get('scope'), SCOPES.file);
  assert.equal(url.searchParams.get('redirect_uri'), 'https://drive.example/app/browse/');
  const hash = '#access_token=example&state=' + url.searchParams.get('state') + '&scope=' + encodeURIComponent(SCOPES.file);
  const get = await mount('browse', { hash });
  assert.equal(location.hash, '');
  assert.equal(storage.size, 0);
  assert.deepEqual(calls.map(c => new URL(c.url).pathname).sort(), ['/drive/v3/about', '/drive/v3/files']);
  assert.ok(calls.every(c => new URL(c.url).hostname === 'www.googleapis.com'));
  assert.equal(get('pick').hidden, true);
  assert.equal(get('items').children[0].children[0].textContent, '<b>Safe text</b>');
  await get('disconnect').click();
  assert.equal(calls.at(-1).url, 'https://oauth2.googleapis.com/revoke');
  assert.equal(get('work').hidden, true);
});

test('A forged callback clears the fragment without listing files or falling through to demo', async () => {
  storage.clear();
  calls.length = 0;
  const get = await mount('browse', { search: '?demo', hash: '#access_token=test&state=invalid' });
  assert.equal(location.hash, '');
  assert.equal(get('needs').hidden, false);
  assert.equal(get('work').hidden, true);
  assert.equal(calls.length, 0);
});

test('A callback without the Drive scope revokes the token it got and lists nothing (DR1-L1)', async () => {
  storage.clear();
  calls.length = 0;
  const connect = await mount('connect');
  await connect('connect').click();
  const state = new URL(location.went).searchParams.get('state');
  const get = await mount('browse', { hash: '#access_token=narrow&state=' + state });
  assert.equal(location.hash, '');
  assert.equal(get('needs').hidden, false);
  assert.equal(get('work').hidden, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://oauth2.googleapis.com/revoke');
  assert.equal(new URLSearchParams(calls[0].options.body).get('token'), 'narrow');
});

test('Picker loads only on request, grants one id and clears its widget on exit', async () => {
  storage.clear();
  calls.length = 0;
  let disposed = 0;
  let callback;
  const cfg = { ...config, apiKey: 'example', appId: '123' };
  const connect = await mount('connect', { cfg });
  await connect('connect').click();
  const state = new URL(location.went).searchParams.get('state');
  const get = await mount('browse', { cfg, hash: '#access_token=example&state=' + state + '&scope=' + encodeURIComponent(SCOPES.file) });
  assert.equal(get('pick').hidden, false);
  assert.equal(calls.length, 2);
  globalThis.google = { picker: {
    DocsView: class {
      setIncludeFolders(enabled) { assert.equal(enabled, true); return this; }
      setSelectFolderEnabled(enabled) { assert.equal(enabled, true); return this; }
    },
    PickerBuilder: class {
      addView() { return this; }
      setOAuthToken(value) { assert.equal(value, 'example'); return this; }
      setDeveloperKey(value) { assert.equal(value, cfg.apiKey); return this; }
      setAppId(value) { assert.equal(value, cfg.appId); return this; }
      setCallback(fn) { callback = fn; return this; }
      build() { return { setVisible() {}, dispose() { disposed++; } }; }
    },
    Action: { PICKED: 'picked', CANCEL: 'cancel' }
  } };
  const first = get('pick').click();
  await tick();
  callback({ action: 'picked', docs: [{ id: 'abc' }] });
  await first;
  assert.equal(disposed, 1);
  assert.equal(new URL(calls.at(-1).url).pathname, '/drive/v3/files/abc');
  assert.equal(get('items').children[0].children[0].textContent, 'Picked.txt');
  assert.equal(get('picked')['aria-pressed'], 'true');
  const second = get('pick').click();
  await tick();
  await get('disconnect').click();
  await second;
  assert.equal(disposed, 2);
  assert.equal(get('work').hidden, true);
  delete globalThis.google;
});

test('Whole-Drive read-only mode: asks for metadata only, opens My Drive, no writes or content, audit lists who has access', async () => {
  storage.clear();
  calls.length = 0;
  const cfg = { ...config, scope: SCOPES.metadata, apiKey: 'k', appId: '1' };
  const connect = await mount('connect', { cfg });
  assert.equal(connect('scope').textContent, SCOPES.metadata);
  await connect('connect').click();
  const url = new URL(location.went);
  assert.equal(url.searchParams.get('scope'), SCOPES.metadata);
  const get = await mount('browse', { cfg, hash: '#access_token=example&state=' + url.searchParams.get('state') + '&scope=' + encodeURIComponent(SCOPES.metadata) });
  await tick();
  assert.equal(get('add').hidden, true);
  assert.equal(get('pick').hidden, true);
  assert.equal(get('picked').hidden, true);
  const list = calls.find(c => new URL(c.url).pathname === '/drive/v3/files');
  assert.match(new URL(list.url).searchParams.get('q'), /'root' in parents/);
  assert.equal(get('items').children[0].children[4].children.length, 0, 'no Preview or Download');
  await get('audit-run').click();
  await tick();
  assert.equal(get('audit').hidden, false);
  assert.match(get('audit-progress').textContent, /Done: 1 items checked for me@drive.example/);
  assert.equal(get('audit-result').hidden, false);
  await get('disconnect').click();
  assert.equal(calls.at(-1).url, 'https://oauth2.googleapis.com/revoke');
});

test('A metadata token on a drive.file site is refused and revoked', async () => {
  storage.clear();
  calls.length = 0;
  const connect = await mount('connect');
  await connect('connect').click();
  const state = new URL(location.went).searchParams.get('state');
  const get = await mount('browse', { hash: '#access_token=wide&state=' + state + '&scope=' + encodeURIComponent(SCOPES.metadata) });
  assert.equal(get('work').hidden, true);
  assert.equal(calls.at(-1).url, 'https://oauth2.googleapis.com/revoke');
});
