// Access audit: who can open what. Pure functions plus one walk over the Drive; results live in page memory only.
import { FOLDER } from '../api/v0.5.0/drive.mjs';

// Consumer addresses share a domain with strangers, so on these every other person counts as outside.
const CONSUMER = new Set(['gmail.com', 'googlemail.com']);
export const LEVELS = ['public', 'link', 'domain', 'external', 'shared', 'unknown', 'private'];
export const LEVEL_LABEL = {
  public: 'Public on the web',
  link: 'Anyone with the link',
  domain: 'Anyone in a domain',
  external: 'Shared outside your domain',
  shared: 'Shared inside your domain',
  unknown: 'Shared, details hidden',
  private: 'Only the owner'
};

const domainOf = email => String(email || '').split('@')[1]?.toLowerCase() || '';

export function isOutside(email, myDomain) {
  const d = domainOf(email);
  if (!d) return false;
  return CONSUMER.has(myDomain) || d !== myDomain;
}

// classify(file, me) -> { level, label, people: [{ who, role, type, outside }], owner, ownedByMe }
// me is the signed-in address. Owners are not counted as people the item is shared with.
export function classify(file, me) {
  const myDomain = domainOf(me);
  const perms = (file.permissions || []).filter(p => !p.deleted);
  const owner = file.owners?.[0] || null;
  const people = [];
  let level = 'private';
  const rank = l => LEVELS.indexOf(l);
  const raise = l => { if (rank(l) < rank(level)) level = l; };
  for (const p of perms) {
    if (p.role === 'owner') continue;
    if (p.type === 'anyone') { raise(p.allowFileDiscovery ? 'public' : 'link'); people.push({ who: p.allowFileDiscovery ? 'Anyone (searchable)' : 'Anyone with the link', role: p.role, type: p.type, outside: true }); continue; }
    if (p.type === 'domain') { raise(CONSUMER.has(myDomain) || p.domain !== myDomain ? 'domain' : 'shared'); people.push({ who: 'Anyone at ' + p.domain, role: p.role, type: p.type, outside: CONSUMER.has(myDomain) || p.domain !== myDomain }); continue; }
    // No address (a deleted account, or one Google hides): it cannot be shown to be inside, so it counts as outside.
    const hidden = !domainOf(p.emailAddress);
    const outside = hidden || isOutside(p.emailAddress, myDomain);
    raise(outside ? 'external' : 'shared');
    people.push({ who: hidden ? (p.displayName || 'Someone') + ' (address hidden)' : p.emailAddress, role: p.role, type: p.type, outside });
  }
  // Google hides the list when the person may not see it (or on shared drive items); the shared flag still says so.
  if (level === 'private' && file.shared && !perms.some(p => p.role !== 'owner')) level = 'unknown';
  return { level, label: LEVEL_LABEL[level], people, owner, ownedByMe: Boolean(file.ownedByMe ?? owner?.me) };
}

// walk(drive, { onProgress, signal, max }) -> report. Lists every item the scope can see, 1000 a page.
export async function walk(drive, { onProgress = () => {}, signal, max = 200000 } = {}) {
  const me = (await drive.about().catch(() => null))?.user?.emailAddress || '';
  const items = [];
  let pageToken;
  do {
    if (signal?.aborted) throw Object.assign(new Error('Stopped.'), { stopped: true });
    const r = await drive.list({ pageSize: 1000, pageToken });
    for (const f of r.files || []) items.push(f);
    pageToken = r.nextPageToken;
    onProgress(items.length);
  } while (pageToken && items.length < max);
  return report(items, me, Boolean(pageToken));
}

export function report(files, me, truncated = false) {
  const counts = Object.fromEntries(LEVELS.map(l => [l, 0]));
  const people = new Map();
  const items = files.map(file => {
    const access = classify(file, me);
    counts[access.level]++;
    for (const p of access.people) {
      if (p.type === 'anyone') continue;
      const entry = people.get(p.who) || { who: p.who, outside: p.outside, items: 0, writer: 0 };
      entry.items++;
      if (['writer', 'organizer', 'fileOrganizer'].includes(p.role)) entry.writer++;
      people.set(p.who, entry);
    }
    return { file, access };
  });
  const byRisk = items.filter(i => !['private', 'shared'].includes(i.access.level))
    .sort((a, b) => LEVELS.indexOf(a.access.level) - LEVELS.indexOf(b.access.level) || a.file.name.localeCompare(b.file.name, 'en-GB'));
  return {
    me, truncated, total: files.length,
    folders: files.filter(f => f.mimeType === FOLDER).length,
    notMine: items.filter(i => !i.access.ownedByMe).length,
    counts, items, byRisk,
    people: [...people.values()].sort((a, b) => Number(b.outside) - Number(a.outside) || b.items - a.items || a.who.localeCompare(b.who))
  };
}
