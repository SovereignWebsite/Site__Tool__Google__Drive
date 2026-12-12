// Access audit: classification rules and a walk over the demo Drive. Run: node --test tools/test-audit.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { classify, walk, report, isOutside } from '../site/app/audit.mjs';
import { createDemoDrive } from '../site/app/demo-drive.mjs';

const own = { id: 'o', type: 'user', role: 'owner', emailAddress: 'me@a.example' };
const file = (perms, extra = {}) => ({ id: 'f', name: 'F', permissions: [own, ...perms], owners: [{ emailAddress: 'me@a.example', me: true }], ...extra });

test('classify ranks the widest access first', () => {
  const me = 'me@a.example';
  assert.equal(classify(file([]), me).level, 'private');
  assert.equal(classify(file([{ type: 'user', role: 'reader', emailAddress: 'x@a.example' }]), me).level, 'shared');
  assert.equal(classify(file([{ type: 'user', role: 'reader', emailAddress: 'x@b.example' }]), me).level, 'external');
  assert.equal(classify(file([{ type: 'domain', role: 'reader', domain: 'a.example' }]), me).level, 'shared');
  assert.equal(classify(file([{ type: 'domain', role: 'reader', domain: 'b.example' }]), me).level, 'domain');
  assert.equal(classify(file([{ type: 'anyone', role: 'reader', allowFileDiscovery: false }, { type: 'user', role: 'reader', emailAddress: 'x@b.example' }]), me).level, 'link');
  assert.equal(classify(file([{ type: 'anyone', role: 'reader', allowFileDiscovery: true }]), me).level, 'public');
  assert.equal(classify(file([{ type: 'user', role: 'reader', emailAddress: 'x@b.example', deleted: true }]), me).level, 'private');
  assert.equal(classify({ id: 'f', name: 'F', shared: true, permissions: [] }, me).level, 'unknown');
  assert.equal(classify(file([]), me).ownedByMe, true);
});

test('a person or group with no address counts as outside, never as inside the domain', () => {
  const me = 'me@a.example';
  const a = classify(file([{ type: 'user', role: 'writer', displayName: 'Former Colleague' }]), me);
  assert.equal(a.level, 'external');
  assert.deepEqual(a.people.map((p) => [p.who, p.outside]), [['Former Colleague (address hidden)', true]]);
  assert.equal(classify(file([{ type: 'group', role: 'reader' }]), me).people[0].who, 'Someone (address hidden)');
});

test('on a consumer address every other person is outside', () => {
  assert.equal(isOutside('friend@gmail.com', 'gmail.com'), true);
  assert.equal(isOutside('x@a.example', 'a.example'), false);
  assert.equal(classify(file([{ type: 'user', role: 'reader', emailAddress: 'friend@gmail.com' }], { owners: [{ me: true }] }), 'me@gmail.com').level, 'external');
});

test('report counts levels and lists people by exposure', () => {
  const r = report([
    file([{ type: 'user', role: 'writer', emailAddress: 'x@b.example' }]),
    file([{ type: 'user', role: 'reader', emailAddress: 'x@b.example' }, { type: 'anyone', role: 'reader' }]),
    file([])
  ], 'me@a.example');
  assert.equal(r.total, 3);
  assert.equal(r.counts.private, 1);
  assert.equal(r.counts.link, 1);
  assert.equal(r.counts.external, 1);
  assert.deepEqual(r.byRisk.map(i => i.access.level), ['link', 'external']);
  assert.deepEqual(r.people, [{ who: 'x@b.example', outside: true, items: 2, writer: 1 }]);
});

test('walk covers the demo Drive and can be stopped', async () => {
  const drive = createDemoDrive();
  const seen = [];
  const r = await walk(drive, { onProgress: n => seen.push(n) });
  assert.equal(r.me, 'you@example.org');
  assert.equal(r.total, 19);
  assert.deepEqual(seen, [19]);
  assert.equal(r.counts.public, 1);
  assert.equal(r.counts.link, 1);
  assert.equal(r.counts.external, 2);
  assert.equal(r.counts.unknown, 1);
  assert.equal(r.notMine, 1);
  assert.equal(r.people[0].who, 'grower@example.net');
  const ac = new AbortController(); ac.abort();
  await assert.rejects(() => walk(createDemoDrive(), { signal: ac.signal }), e => e.stopped);
});
