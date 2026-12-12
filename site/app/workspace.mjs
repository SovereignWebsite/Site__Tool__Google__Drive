import { FOLDER, EXPORTS } from '../api/v0.5.0/drive.mjs';

export const MAX_UPLOAD = 5 * 1024 * 1024;
const PAGE_SIZE = 15;
const collator = new Intl.Collator('en-GB', { numeric: true, sensitivity: 'base' });

export function sortedFiles(files, order) {
  return [...files].sort((a, b) => {
    const group = Number(b.mimeType === FOLDER) - Number(a.mimeType === FOLDER);
    if (group) return group;
    if (order === 'modified' && a.modifiedTime !== b.modifiedTime) {
      return (b.modifiedTime || '').localeCompare(a.modifiedTime || '');
    }
    if (order === 'size' && Number(a.size || 0) !== Number(b.size || 0)) {
      return Number(b.size || 0) - Number(a.size || 0);
    }
    return collator.compare(a.name, b.name);
  });
}

export function driveLink(link) {
  try {
    const url = new URL(link);
    if (['https://drive.google.com', 'https://docs.google.com'].includes(url.origin)
        && url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch { /* No link for this item. */ }
  return null;
}

export function exportName(file) {
  const ext = { 'image/png': '.png', 'text/csv': '.csv', 'application/pdf': '.pdf' }[EXPORTS[file.mimeType]];
  return file.name + (ext || '');
}

// A request changes the view only after it succeeds. Picked ids, searches and
// results live in this instance, never in browser storage or in the URL.
export function createWorkspace(drive) {
  const picked = new Set();
  let view = { root: 'all', path: [], query: '', files: [], next: null, missing: 0 };
  let closed = false;
  let pending = false;

  async function run(action) {
    if (closed || pending) throw new Error('This view is closed or busy.');
    pending = true;
    try { return await action(); }
    finally { pending = false; }
  }

  async function load(target, more = false) {
    const { root, path, query } = target;
    const parent = path.at(-1)?.id;
    const pageToken = more ? view.next : undefined;
    let result;
    let missing = more ? view.missing : 0;
    if (root === 'picked' && !parent) {
      const start = pageToken || 0;
      const batch = [...picked].slice(start, start + PAGE_SIZE);
      const files = await Promise.all(batch.map(async id => {
        try { return await drive.get(id); }
        catch (error) {
          if ([403, 404].includes(error.status)) return null;
          throw error;
        }
      }));
      missing += files.filter(f => !f || f.trashed).length;
      // Filter the selected items locally. A Drive search could include
      // unrelated results. The picked view has just a few ids per session.
      const end = start + batch.length;
      result = { files: files.filter(f => f && !f.trashed && f.name.toLowerCase().includes(query.toLowerCase())),
        nextPageToken: end < picked.size ? end : null };
    } else {
      const options = { parent, pageToken, pageSize: PAGE_SIZE };
      result = await (query ? drive.search(query, options) : drive.list(options));
    }
    if (closed) return;
    const unique = new Map((more ? view.files : []).map(f => [f.id, f]));
    for (const item of result.files || []) unique.set(item.id, item);
    view = { root, path, query, files: [...unique.values()], next: result.nextPageToken || null, missing };
  }

  function write(action) {
    return run(async () => {
      const file = await action(view.path.at(-1)?.id);
      if (closed) return;
      if (!view.path.length) picked.add(file.id);
      // Display the acknowledged write immediately, even if Drive has not
      // indexed it yet. Never ask a user to retry a successful upload.
      view = { ...view, files: [file, ...view.files.filter(f => f.id !== file.id)] };
      if (view.query) {
        view = { ...view, files: [file], query: '', next: null, missing: 0 };
        try {
          await load(view);
          if (!closed && !view.files.some(f => f.id === file.id)) view.files.push(file);
        } catch (error) {
          if (error.status === 401) throw error;
          return { file, refreshFailed: true };
        }
      }
      return { file };
    });
  }

  return {
    get view() { return view; },
    get busy() { return pending; },
    get closed() { return closed; },
    refresh: () => run(() => load(view)),
    more: () => run(() => view.next && load(view, true)),
    root: root => run(() => load({ root, path: [], query: '' })),
    search: query => run(() => load({ ...view, query: query.trim() })),
    open: folder => run(() => {
      if (folder.mimeType !== FOLDER) throw new Error('Choose a folder.');
      return load({ ...view, path: [...view.path, { ...folder, from: view.query }], query: '' });
    }),
    back: depth => run(() => load({ ...view, path: view.path.slice(0, depth), query: view.path[depth]?.from || '' })),
    pick: picker => run(async () => {
      const ids = await picker();
      if (closed || !ids.length) return false;
      for (const id of ids) if (id) picked.add(id);
      await load({ root: 'picked', path: [], query: '' });
      return true;
    }),
    mkdir: name => write(parent => {
      if (!name.trim()) throw new Error('Give the folder a name.');
      return drive.createFolder(name.trim(), parent);
    }),
    upload: file => write(parent => {
      if (!file || file.size > MAX_UPLOAD) throw new Error('Choose a file up to 5 MB.');
      return drive.upload(file, { name: file.name, parent });
    }),
    download: file => run(async () => {
      const data = await drive.download(file.id);
      if (!closed) return data;
    }),
    close() {
      if (closed) return;
      closed = true;
      picked.clear();
      view = { root: 'all', path: [], query: '', files: [], next: null, missing: 0 };
      return drive.signOut();
    }
  };
}
