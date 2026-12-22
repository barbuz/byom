// Receiving a shared file on Android. `public/manifest.json` declares a Web
// Share Target and `public/sw.js` stashes the uploaded files in the Cache API
// before redirecting to `/?share-target=1`; this module reads that stash back.
//
// The cache name and key shape are duplicated in public/sw.js, which is not
// bundled, so keep the two in sync. Keys look like
// `/muaps/__share-target/<id>/<index>/<encoded name>`, where <id> starts with the
// stash timestamp so stale entries can be swept.

export const SHARE_TARGET_CACHE = 'muaps-share-target';
export const SHARE_TARGET_PREFIX = '/muaps/__share-target/';
export const SHARE_TARGET_PARAM = 'share-target';

const MAX_AGE_MS = 60 * 60 * 1000;

export function shareTargetKey(id, index, name) {
  return `${SHARE_TARGET_PREFIX}${encodeURIComponent(id)}/${index}/${encodeURIComponent(name || 'file')}`;
}

export function parseShareTargetKey(href) {
  let url;
  try {
    url = new URL(href, 'https://muaps.invalid');
  } catch {
    return null;
  }
  if (!url.pathname.startsWith(SHARE_TARGET_PREFIX)) return null;

  const parts = url.pathname.slice(SHARE_TARGET_PREFIX.length).split('/');
  if (parts.length !== 3) return null;

  const index = Number(parts[1]);
  if (!Number.isInteger(index) || index < 0) return null;

  try {
    return {
      id: decodeURIComponent(parts[0]),
      index,
      name: decodeURIComponent(parts[2]),
    };
  } catch {
    return null;
  }
}

function stashTimestamp(id) {
  const timestamp = Number(String(id).split('-')[0]);
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function isStale(id) {
  return Date.now() - stashTimestamp(id) > MAX_AGE_MS;
}

async function listEntries(cache) {
  const keys = await cache.keys();
  const entries = [];
  for (const key of keys) {
    const parsed = parseShareTargetKey(key.url);
    if (parsed) entries.push({ key, ...parsed });
  }
  // Chronological across handoffs, then by the order the sender chose.
  entries.sort((a, b) => stashTimestamp(a.id) - stashTimestamp(b.id) || a.index - b.index);
  return entries;
}

/**
 * Read and remove the files the service worker stashed for a share. Returns
 * `{ status, files }`, where `status` is the `share-target` query value the
 * worker redirected with (`1`, `empty`, `error`) or `null` when the page was
 * opened normally. Stale entries from a failed handoff are swept on every call.
 */
export async function consumeSharedFiles({ search } = {}) {
  const query = search ?? (typeof window !== 'undefined' ? window.location.search : '');
  const status = new URLSearchParams(query).get(SHARE_TARGET_PARAM);
  const emptyResult = { status, files: [] };

  if (typeof caches === 'undefined') return emptyResult;

  let cache;
  try {
    cache = await caches.open(SHARE_TARGET_CACHE);
  } catch {
    return emptyResult;
  }

  let entries;
  try {
    entries = await listEntries(cache);
  } catch {
    return emptyResult;
  }

  const files = [];
  for (const entry of entries) {
    // Without a share handoff, only stale leftovers are cleaned up.
    if (!status && !isStale(entry.id)) continue;

    try {
      if (status) {
        const response = await cache.match(entry.key);
        if (response) {
          const blob = await response.blob();
          files.push(
            new File([blob], entry.name, {
              type: blob.type || 'application/octet-stream',
            }),
          );
        }
      }
    } catch {
      // A corrupt or already-evicted entry is skipped rather than aborting the
      // whole handoff.
    }
    await cache.delete(entry.key).catch(() => {});
  }

  return { status, files };
}

/** Remove the `?share-target=…` marker so a reload does not re-consume. */
export function clearShareTargetParam() {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (!url.searchParams.has(SHARE_TARGET_PARAM)) return;
  url.searchParams.delete(SHARE_TARGET_PARAM);
  window.history.replaceState(
    window.history.state,
    '',
    `${url.pathname}${url.search}${url.hash}`,
  );
}
