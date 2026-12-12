import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoDrive } from '../site/app/demo-drive.mjs';
import { createWorkspace, driveLink, exportName, sortedFiles, MAX_UPLOAD } from '../site/app/workspace.mjs';
import { FOLDER } from '../site/api/v0.4.0/drive.mjs';

test('Load more, search, return to a scoped selection and remember parent search', async () => {
  const drive = createDemoDrive();
  const browser = createWorkspace(drive);
  await browser.refresh();
  assert.equal(browser.view.files.length, 15);
  assert.ok(browser.view.next);
  await browser.more();
  assert.equal(browser.view.files.length, 18);
  assert.equal(browser.view.next, null);
  await browser.pick(drive.pick);
  assert.equal(browser.view.root, 'picked');
  assert.equal(browser.view.files.length, 2);
  await browser.search('  GARDEN  ');
  assert.equal(browser.view.files.length, 1);
  await browser.open(browser.view.files[0]);
  assert.equal(browser.view.query, '');
  await browser.search('seed');
  assert.deepEqual(browser.view.files.map(f => f.name), ['Seed inventory.csv']);
  await browser.back(0);
  assert.equal(browser.view.query, 'GARDEN');
  assert.equal(browser.view.root, 'picked');
  assert.equal(browser.view.files.length, 1);
  await browser.root('all');
  assert.equal(browser.view.query, '');
});

test('Folder destination, validation, refresh after writes and download round trip', async () => {
  const browser = createWorkspace(createDemoDrive());
  await browser.root('picked');
  await assert.rejects(browser.mkdir(' '), /name/);
  await assert.rejects(browser.upload(), /5 MB/);
  await assert.rejects(browser.upload({ size: MAX_UPLOAD + 1 }), /5 MB/);
  const { file: folder } = await browser.mkdir('  Samples  ');
  assert.equal(folder.name, 'Samples');
  await browser.refresh();
  assert.equal(browser.view.files[0].id, folder.id);
  await browser.open(folder);
  await browser.search('missing');
  const data = new File(['plain text'], 'data.txt', { type: 'text/plain' });
  const { file } = await browser.upload(data);
  assert.deepEqual(file.parents, [folder.id]);
  assert.equal(browser.view.query, '');
  await browser.refresh();
  assert.equal(browser.view.files.length, 1);
  assert.equal(new TextDecoder().decode((await browser.download(file)).bytes), 'plain text');
  await browser.back(0);
  assert.deepEqual(browser.view.files.map(f => f.id), [folder.id]);
});

test('OAuth expiry is not mistaken for a removed or trashed picked item', async () => {
  const browser = createWorkspace({
    get: async id => {
      if (id === 'gone') throw { status: 404 };
      if (id === 'expired') throw { status: 401 };
      return { id, name: id, trashed: id === 'trashed' };
    }
  });
  await browser.pick(() => ['ok', 'ok', 'gone', 'trashed']);
  assert.equal(browser.view.files.length, 1);
  assert.equal(browser.view.missing, 2);
  await assert.rejects(browser.pick(() => ['expired']), { status: 401 });
  assert.equal(browser.view.files.length, 1);
  assert.equal(browser.busy, false);
});

test('Keep pagination with the exact folder and query and merge results by id', async () => {
  const options = [];
  const browser = createWorkspace({
    list: async () => ({ files: [] }),
    search: async (q, args) => {
      options.push({ q, ...args });
      return { files: [{ id: 'a', name: args.pageToken ? 'new' : 'old' }], nextPageToken: args.pageToken ? null : 'opaque' };
    }
  });
  await browser.open({ id: 'here', mimeType: FOLDER });
  await browser.search("a'b");
  await browser.more();
  assert.deepEqual(options[1], { parent: 'here', q: "a'b", pageToken: 'opaque', pageSize: 15 });
  assert.deepEqual(browser.view.files, [{ id: 'a', name: 'new' }]);
});

test('A failed navigation does not move the upload target. Do not resubmit a successful write', async () => {
  let uploads = 0;
  const browser = createWorkspace({
    search: async () => ({ files: [] }),
    list: async () => { throw new Error('offline'); },
    upload: async (_, options) => {
      assert.equal(options.parent, undefined);
      uploads++;
      return { id: 'file', name: 'first' };
    }
  });
  await assert.rejects(browser.open({ id: 'other', mimeType: FOLDER }), /offline/);
  assert.equal(browser.view.path.length, 0);
  await browser.search('match');
  assert.equal((await browser.upload(new File([], 'first'))).refreshFailed, true);
  assert.equal(uploads, 1);
  assert.equal(browser.view.files[0].name, 'first');
});

test('Disconnect prevents duplicate writes, stale listing, download or upload', async () => {
  for (const operation of ['refresh', 'download', 'upload']) {
    const gate = Promise.withResolvers();
    let signOuts = 0;
    const browser = createWorkspace({
      list: () => gate.promise, download: () => gate.promise, upload: () => gate.promise,
      signOut: () => { signOuts++; }
    });
    const pending = browser[operation](new File([], 'stale.txt'));
    await assert.rejects(browser.upload(new File([], 'duplicate.txt')), /busy/);
    browser.close();
    browser.close();
    gate.resolve({ files: [{ id: 'stale' }] });
    assert.equal(await pending, undefined);
    assert.equal(signOuts, 1);
    assert.deepEqual(browser.view.files, []);
    await assert.rejects(browser.refresh(), /closed/);
  }
});

test('Only Google document links, safe export suffixes and consistent sorting', () => {
  for (const link of ['javascript:alert(1)', 'https://docs.google.com.fake/', 'blob:https://drive.google.com/x',
    'https://bad@docs.google.com/', 'http://drive.google.com/']) assert.equal(driveLink(link), null);
  assert.equal(driveLink('https://docs.google.com/doc'), 'https://docs.google.com/doc');
  assert.equal(exportName({ name: 'Sheet', mimeType: 'application/vnd.google-apps.spreadsheet' }), 'Sheet.csv');
  const items = [{ name: 'A12', size: '20' }, { name: 'A2', size: '3', modifiedTime: '2026-01-01' }, { name: 'Z', mimeType: FOLDER }];
  assert.deepEqual(sortedFiles(items, 'name').map(f => f.name), ['Z', 'A2', 'A12']);
  assert.equal(sortedFiles(items, 'size')[1].name, 'A12');
  assert.equal(sortedFiles(items, 'modified')[1].name, 'A2');
  assert.equal(items[0].name, 'A12');
});
