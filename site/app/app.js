import { createDrive, FOLDER, SCOPES, EXPORTS } from '../api/v0.4.0/drive.mjs';
import { createWorkspace, driveLink, exportName, sortedFiles } from './workspace.mjs';
import { createDemoDrive } from './demo-drive.mjs';
import { createPicker } from './picker.mjs';

const cfg = window.DRIVE_CONFIG || {};
const page = document.body.dataset.page;
const $ = id => document.getElementById(id);
const click = (id, handler) => $(id).addEventListener('click', handler);
const status = (message = '', error = false) => {
  $('status').textContent = message;
  $('status').className = error ? 'status err' : 'status';
};

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, handler, name) {
  const node = el('button', text, 'quiet');
  node.type = 'button';
  node.addEventListener('click', handler);
  if (name) node.setAttribute('aria-label', text + ' ' + name);
  return node;
}

function formatSize(value) {
  if (value == null) return '';
  let n = Number(value), i = 0;
  while (n >= 1024 && i < 4) { n /= 1024; i++; }
  return n.toFixed(i ? 1 : 0) + ' ' + ['B', 'KB', 'MB', 'GB', 'TB'][i];
}

function kind(type) {
  if (type === FOLDER) return 'Folder';
  if (type?.startsWith('application/vnd.google-apps.')) return 'Google ' + type.split('.').pop();
  return type || 'File';
}

function save(data) {
  const url = URL.createObjectURL(new Blob([data.bytes], { type: 'application/octet-stream' }));
  const link = el('a');
  link.href = url;
  link.download = exportName(data.file);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function browse(drive, demo) {
  const workspace = createWorkspace(drive);
  const picker = !demo && cfg.apiKey && cfg.appId ? createPicker(drive, cfg) : null;
  let previewUrl;
  let returnFocus;
  let destinationId;
  let leaving = false;
  $('needs').hidden = true;
  $('work').hidden = false;
  $('mode').textContent = demo ? 'Local demo' : 'Connected to Google Drive';
  $('notice').textContent = demo
    ? 'Try Community garden, then Planting plans. Changes stay in this tab until you reload. No Google sign-in or cloud uploads.'
    : 'You see files you picked or created here. Picking a folder can leave some files inside it hidden. Leaving this page signs you out.';
  $('pick').hidden = !demo && !picker;
  $('picker-note').hidden = !$('pick').hidden;
  $('write-note').textContent = demo
    ? 'Choose a sample file from your device. Downloads save a copy on your device.'
    : 'Files go directly to Google. Other people with access to this folder may see what you add.';
  if (demo) {
    $('pick').textContent = 'Try sample selection';
    $('disconnect').textContent = 'End demo';
    $('upload').textContent = 'Add local copy';
  }

  function closePreview() {
    $('preview').hidden = true;
    $('ptitle').textContent = '';
    $('pbody').replaceChildren();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
    returnFocus = null;
  }

  function exit(expired = false) {
    if (workspace.closed) return;
    picker?.stop();
    workspace.close()?.catch(() => {});
    closePreview();
    $('upfile').value = $('newname').value = $('query').value = '';
    $('work').replaceChildren();
    $('work').hidden = true;
    $('needs').hidden = false;
    status(expired ? 'Your session has ended. Connect again.' : demo ? 'Demo closed.' : 'Disconnected in this tab.', expired);
  }

  // Disable concurrent actions and discard late responses after disconnect.
  // A failed request leaves the last good view and destination intact.
  async function perform(message, request, finish) {
    if (workspace.closed || leaving || $('controls').disabled) return;
    $('controls').disabled = true;
    status(message);
    try {
      const value = await request();
      if (!workspace.closed && !leaving) {
        $('controls').disabled = false;
        status();
        finish(value);
      }
    } catch (error) {
      if (workspace.closed || leaving) return;
      if (error.status === 401) exit(true);
      else if (error.status === 403) status('Google refused this action. Check your access to the file or folder.', true);
      else if (error.status === 404) status('That item is unavailable. Refresh or pick it again.', true);
      else status(error.message || 'The request failed. Try again.', true);
    } finally {
      if (!workspace.closed) $('controls').disabled = false;
    }
  }

  function preview(data, trigger) {
    closePreview();
    returnFocus = trigger;
    const type = data.type.split(';')[0].toLowerCase();
    if (data.bytes.byteLength > 10 * 1024 * 1024) {
      status('This file is over 10 MB. Download it instead.');
      return;
    }
    const box = $('pbody');
    if (type.startsWith('text/') || type === 'application/json') {
      box.append(el('pre', new TextDecoder().decode(data.bytes.slice(0, 200000))));
      if (data.bytes.byteLength > 200000) box.append(el('p', 'Showing the first 200 KB. Download for the full file.'));
    } else if (/^image\/(png|jpeg|gif|webp)$/.test(type) || type === 'application/pdf') {
      previewUrl = URL.createObjectURL(new Blob([data.bytes], { type }));
      const media = el(type === 'application/pdf' ? 'iframe' : 'img');
      media.src = previewUrl;
      if (type === 'application/pdf') media.title = data.file.name;
      else media.alt = data.file.name;
      box.append(media);
    } else box.append(el('p', 'No preview for this file type. Use Download.'));
    $('ptitle').textContent = data.file.name;
    $('preview').hidden = false;
    $('ptitle').focus();
    $('preview').scrollIntoView({ block: 'nearest' });
  }

  const navigate = action => perform('Loading files…', action, render);
  function fileRow(file) {
    const row = el('tr');
    const name = el('td'), actions = el('td');
    const folder = file.mimeType === FOLDER;
    if (folder) {
      const open = button(file.name, () => navigate(() => workspace.open(file)));
      open.className = 'quiet folder';
      name.append(open);
    } else {
      name.textContent = file.name;
      if (!file.mimeType?.startsWith('application/vnd.google-apps.') || EXPORTS[file.mimeType]) {
        const read = () => workspace.download(file);
        if (Number(file.size || 0) <= 10 * 1024 * 1024) {
          const show = button('Preview', () => perform('Loading preview…', read, data => preview(data, show)), file.name);
          actions.append(show);
        }
        actions.append(button('Download', () => perform('Downloading…', read, data => {
          save(data);
          status('Download started for ' + exportName(data.file) + '.');
        }), file.name));
      }
    }
    name.append(el('small', kind(file.mimeType)));
    const url = !demo && driveLink(file.webViewLink);
    if (url) {
      const link = el('a', 'Open in Google');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.setAttribute('aria-label', 'Open in Google, ' + file.name + ' (new tab)');
      actions.append(link);
    }
    const date = file.modifiedTime ? new Date(file.modifiedTime).toLocaleDateString('en-GB') : '';
    row.append(name, el('td', formatSize(file.size)), el('td', date), actions);
    return row;
  }

  function render() {
    closePreview();
    const { path, root, query, files, next, missing } = workspace.view;
    const local = root === 'picked' && !path.length;
    if (destinationId !== path.at(-1)?.id) {
      $('upfile').value = $('newname').value = '';
      destinationId = path.at(-1)?.id;
    }
    const label = root === 'all' ? 'All accessible' : 'My selection';
    for (const key of ['picked', 'all']) $(key).setAttribute('aria-pressed', String(root === key));
    $('crumbs').replaceChildren(button(label, () => navigate(() => workspace.back(0))));
    path.forEach((folder, i) => $('crumbs').append(el('span', '/'), button(folder.name, () => navigate(() => workspace.back(i + 1)))));
    $('destination').textContent = path.at(-1)?.name || (demo ? 'the sample Drive' : 'the top of My Drive');
    $('query').value = query;
    $('query').placeholder = local || demo ? 'Search names' : 'Search names and contents';
    $('clear').hidden = !query;
    $('items').replaceChildren(...sortedFiles(files, $('sort').value).map(fileRow));
    $('list').hidden = !files.length;
    $('more').hidden = !next;
    let info = files.length + (files.length === 1 ? ' item' : ' items') + (next ? ' loaded. More available.' : '.');
    if (!files.length && !next) info = query ? 'No matches. Clear the search to see everything here.'
      : local ? 'Items you pick or create at the top level this session appear here.'
      : 'No accessible items here. Add a folder or upload a file below.';
    if (missing) info += ' ' + missing + (missing === 1 ? ' selected item unavailable.' : ' selected items unavailable.');
    $('summary').textContent = (query ? 'Results for “' + query + '”. ' : '') + info;
  }

  function added(result) {
    $(result.file.mimeType === FOLDER ? 'newname' : 'upfile').value = '';
    render();
    status('Added ' + result.file.name + ' to ' + $('destination').textContent + '.' +
      (result.refreshFailed ? ' Refresh to see the other files.' : ''));
  }

  click('disconnect', () => exit());
  click('close', () => { const trigger = returnFocus; closePreview(); trigger?.focus(); });
  click('refresh', () => navigate(workspace.refresh));
  click('more', () => navigate(workspace.more));
  for (const key of ['picked', 'all']) click(key, () => navigate(() => workspace.root(key)));
  click('pick', () => perform('Opening selection…', () => workspace.pick(demo ? drive.pick : picker.pick), selected => {
    if (selected) render();
    if (selected && demo) status('Selected Community garden and Welcome.txt.');
  }));
  click('search', () => navigate(() => workspace.search($('query').value)));
  click('clear', () => navigate(() => workspace.search('')));
  $('query').addEventListener('keydown', event => { if (event.key === 'Enter') $('search').click(); });
  $('sort').addEventListener('change', render);
  click('mkdir', () => perform('Creating folder…', () => workspace.mkdir($('newname').value), added));
  click('upload', () => perform(demo ? 'Adding file…' : 'Uploading…', () => workspace.upload($('upfile').files[0]), added));
  window.addEventListener('pagehide', () => {
    if (workspace.closed) return;
    leaving = true;
    // A browser may keep the old page alive in its back/forward cache.
    picker?.stop();
    closePreview();
    $('work').hidden = true;
    status();
  });
  render();
  navigate(workspace.refresh);
}

async function start() {
  const fragment = new URLSearchParams(location.hash.slice(1));
  const callback = fragment.has('access_token') || fragment.has('error');
  if (callback && (page !== 'browse' || location.search)) {
    history.replaceState(null, '', location.pathname);
    throw new Error('Unexpected callback.');
  }
  if (page === 'browse' && !callback && new URLSearchParams(location.search).has('demo')) {
    browse(createDemoDrive(), true);
    return;
  }
  const ready = Boolean(cfg.clientId) && cfg.scope === SCOPES.file;
  if (page === 'connect') {
    $('scope').textContent = SCOPES.file;
    $('notready').hidden = ready;
    $('connect').disabled = !ready;
  }
  if (!ready && !callback) {
    if (page === 'browse') $('needs').hidden = false;
    return;
  }
  const drive = createDrive({
    clientId: cfg.clientId, scope: SCOPES.file, redirectUri: location.origin + '/app/browse/',
    exposeToken: Boolean(page === 'browse' && cfg.apiKey && cfg.appId)
  });
  if (page === 'connect') {
    click('connect', () => {
      try { status('Opening Google sign-in…'); drive.signIn(); }
      catch { status('Could not begin sign-in. Allow session storage and try again.', true); }
    });
  } else {
    await drive.handleRedirect();
    if (callback && fragment.get('scope')?.trim() !== SCOPES.file) {
      // handleRedirect has already kept the token: revoke it before refusing (DR1-L1).
      await drive.signOut();
      throw new Error('Missing Drive scope.');
    }
    if (ready && await drive.isSignedIn()) browse(drive, false);
    else $('needs').hidden = false;
  }
}

window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
start().catch(() => {
  if (page === 'browse') {
    history.replaceState(null, '', location.pathname);
    $('needs').hidden = false;
  }
  status('Could not start the session. Check sign-in permissions and try again.', true);
});
