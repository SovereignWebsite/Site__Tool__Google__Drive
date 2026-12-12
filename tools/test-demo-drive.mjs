import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FOLDER } from '../site/api/v0.4.0/drive.mjs';
import { createDemoDrive } from '../site/app/demo-drive.mjs';

test('Browse all pages, simulate a selection and open a nested CSV', async () => {
  const drive = createDemoDrive();
  const seen = [];
  let pageToken;
  do {
    const page = await drive.list({ pageSize: 5, pageToken });
    seen.push(...page.files.map(f => f.id));
    pageToken = page.nextPageToken;
  } while (pageToken && seen.length < 100);
  assert.equal(new Set(seen).size, seen.length);
  assert.ok(seen.length > 15);
  const [garden, welcome] = drive.pick();
  assert.equal((await drive.get(welcome)).name, 'Welcome.txt');
  const plans = (await drive.list({ parent: garden })).files.find(f => f.mimeType === FOLDER);
  const { files } = await drive.search('SPRING', { parent: plans.id });
  assert.equal(files.length, 1);
  const file = await drive.download(files[0].id);
  assert.equal(file.type, 'text/csv');
  assert.match(new TextDecoder().decode(file.bytes), /Peas/);
  await assert.rejects(drive.download(garden), { status: 400 });
});

test('Uploads and folders stay in a single session, with original bytes and independent metadata', async () => {
  const drive = createDemoDrive();
  const folder = await drive.createFolder('Archive');
  const data = new Uint8Array([0, 42, 255]);
  const item = await drive.upload(new File([data], 'report.bin'), { parent: folder.id });
  assert.equal(item.size, '3');
  item.name = 'Renamed';
  assert.equal((await drive.list({ parent: folder.id })).files[0].name, 'report.bin');
  assert.deepEqual(new Uint8Array((await drive.download(item.id)).bytes), data);
  await assert.rejects(drive.createFolder('Child', item.id), { status: 400 });
  await assert.rejects(createDemoDrive().get(item.id), { status: 404 });
  await drive.signOut();
  await assert.rejects(drive.get(item.id), { status: 401 });
  await assert.rejects(drive.createFolder('Other'), { status: 401 });
  assert.throws(() => drive.pick(), { status: 401 });
});
