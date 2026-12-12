// Page-local files. This adapter never creates a Google client or stores file contents on disk.
import { DriveError, FOLDER } from '../api/v0.5.0/drive.mjs';

export function createDemoDrive() {
  const entries = new Map();
  let active = true;

  function checkSession() {
    if (!active) throw new DriveError('The demo has ended.', 401);
  }

  function get(id) {
    checkSession();
    const entry = entries.get(id);
    if (!entry) throw new DriveError('This sample is unavailable.', 404);
    return entry;
  }

  function add(name, parent, blob) {
    checkSession();
    if (parent && get(parent).file.mimeType !== FOLDER) throw new DriveError('Choose a folder.', 400);
    const id = 'sample-' + (entries.size + 1);
    const file = {
      id, name, parents: parent ? [parent] : [], modifiedTime: new Date().toISOString(),
      mimeType: blob ? blob.type || 'application/octet-stream' : FOLDER,
      ...(blob && { size: String(blob.size) })
    };
    if (typeof ME !== 'undefined') Object.assign(file, { owners: [owner], ownedByMe: true, shared: false, permissions: [{ id: 'p-me', type: 'user', role: 'owner', emailAddress: ME }] });
    entries.set(id, { file, blob });
    return file;
  }

  function seed(name, parent, text, type = 'text/plain') {
    const file = add(name, parent, text == null ? null : new Blob([text], { type }));
    file.modifiedTime = new Date(Date.UTC(2026, 2, entries.size, 9)).toISOString();
    return file.id;
  }

  // Fictional sharing on example domains, so the access audit has something to show. No real people.
  const ME = 'you@example.org';
  const owner = { displayName: 'You', emailAddress: ME, me: true };
  const person = (emailAddress, role = 'reader') => ({ id: 'p-' + emailAddress, type: 'user', role, emailAddress });
  function share(id, ...perms) {
    const file = entries.get(id).file;
    file.permissions = [{ id: 'p-me', type: 'user', role: 'owner', emailAddress: ME }, ...perms];
    file.shared = true;
  }

  const garden = seed('Community garden');
  const plans = seed('Planting plans', garden);
  const market = seed('Saturday market');
  const studio = seed('Workshop');
  const welcome = seed('Welcome.txt', null, 'This is a sample Drive.\n\nExplore Community garden, open Planting plans and preview Spring.csv.\nTry creating a folder or adding a small file. Reload to clear your changes.');
  seed('Spring.csv', plans, 'Bed,Plant,Sow,Harvest\n1,Peas,March,June\n2,Carrots,April,July\n3,Chard,April,August\n', 'text/csv');
  seed('Autumn.txt', plans, 'Save the south beds for garlic. Plant broad beans where the courgettes grew.');
  seed('Watering rota.txt', garden, 'Monday and Thursday\nWater the seedlings before 9 am. Check the rain barrels after each shift.');
  seed('Seed inventory.csv', garden, 'Seed,Packets\nRocket,3\nPoppy,5\nBasil,2\n', 'text/csv');
  seed('Rain gauge.json', garden, '{"unit":"mm","readings":[2,0,5,8,0,1,6]}', 'application/json');
  seed('Stall layout.txt', market, 'Place produce at the front, preserves on the left and price cards beside each crate.');
  const prices = seed('Price list.csv', market, 'Item,Price GBP\nPeas,2.50\nBasil,1.20\nHoney,5.75\n', 'text/csv');
  seed('Packing list.txt', market, 'Six crates, folding table, cloth, scales, labels and two pencils.');
  seed('Woodwork.txt', studio, 'Build two raised beds from untreated timber. Allow 90 cm between them for a wheelbarrow.');
  seed('Bird boxes.txt', studio, 'Sand the panels and mark the entrance holes before assembly.');
  seed('Tool register.csv', studio, 'Tool,Quantity\nHand saw,1\nClamp,4\nTape measure,2\n', 'text/csv');
  const newsletter = seed('Newsletter.txt', null, 'Spring open day\n\nBring a spare seedling to the exchange and take home a new variety.');
  seed('Open day schedule.txt', null, '10.00 Garden tour\n11.30 Seedling exchange\n13.00 Picnic\n15.00 Tidy up');

  // Sharing on the samples (owners on every item; only the ones below are shared).
  for (const { file } of entries.values()) { file.owners = [owner]; file.ownedByMe = true; file.shared = false; file.permissions = [{ id: 'p-me', type: 'user', role: 'owner', emailAddress: ME }]; }
  share(garden, person('coordinator@example.org', 'writer'), person('volunteers@example.org'));
  share(plans, person('grower@example.net', 'writer'));
  share(market, { id: 'p-link', type: 'anyone', role: 'reader', allowFileDiscovery: false });
  share(studio, { id: 'p-dom', type: 'domain', role: 'reader', domain: 'example.org' });
  share(newsletter, { id: 'p-web', type: 'anyone', role: 'reader', allowFileDiscovery: true });
  share(prices, person('stallholder@example.com', 'commenter'), person('grower@example.net'));
  const borrowed = entries.get(seed('Shared with you: Allotment map.txt', null, 'Plot numbers and paths, kept by the allotment society.'));
  borrowed.file.owners = [{ displayName: 'Allotment society', emailAddress: 'society@example.net', me: false }];
  borrowed.file.ownedByMe = false;
  borrowed.file.shared = true;
  borrowed.file.permissions = [];

  function list({ parent, pageSize = 100, pageToken } = {}, query = '') {
    checkSession();
    const start = Number(pageToken || 0);
    if (!Number.isSafeInteger(start) || start < 0 || !Number.isInteger(pageSize) || pageSize < 1) {
      throw new DriveError('Invalid page.', 400);
    }
    const files = Array.from(entries.values(), entry => entry.file)
      .filter(file => (!parent || file.parents.includes(parent)) && file.name.toLowerCase().includes(query))
      .sort((a, b) => Number(b.mimeType === FOLDER) - Number(a.mimeType === FOLDER) || a.name.localeCompare(b.name, 'en-GB'));
    const end = start + pageSize;
    return { files: structuredClone(files.slice(start, end)), ...(end < files.length && { nextPageToken: String(end) }) };
  }

  return {
    async list(options) { return list(options); },
    async search(text, options) { return list(options, text.toLowerCase()); },
    async about() { checkSession(); return { user: { displayName: 'You', emailAddress: ME, me: true } }; },
    async get(id) { return structuredClone(get(id).file); },
    async download(id) {
      const { file, blob } = get(id);
      if (!blob) throw new DriveError('A folder has no content to download.', 400);
      const bytes = await blob.arrayBuffer();
      checkSession();
      return { file: structuredClone(file), type: file.mimeType, bytes };
    },
    async upload(data, { name, type, parent } = {}) {
      const blob = new Blob([data], { type: type || data.type || 'application/octet-stream' });
      return structuredClone(add(name || data.name || 'untitled', parent, blob));
    },
    async createFolder(name, parent) { return structuredClone(add(name, parent, null)); },
    pick() { checkSession(); return [garden, welcome]; },
    async signOut() { active = false; entries.clear(); }
  };
}
