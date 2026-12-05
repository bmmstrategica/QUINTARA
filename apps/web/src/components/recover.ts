/**
 * After a new version of the site is deployed, a page that was already open still points at the previous version's
 * code. The next tap that needs code it has not loaded yet (opening Experiences, say) then fails. Loading the page
 * again picks up the new version, so that is done once, automatically; a second failure within a minute is shown.
 */
const STALE = /ChunkLoadError|Loading (CSS )?chunk|dynamically imported module|Importing a module script failed|error loading dynamically imported/i;
const KEY = 'quintara.reloadedAt';

export function isStaleVersion(error: unknown) {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return STALE.test(text);
}

/** Reloads the page for a stale-version error, at most once a minute. Returns true when it reloads. */
export function reloadForNewVersion(error: unknown) {
  if (typeof window === 'undefined' || !isStaleVersion(error)) return false;
  let last = 0;
  try { last = Number(window.sessionStorage.getItem(KEY)) || 0; } catch { /* storage unavailable */ }
  if (Date.now() - last < 60_000) return false;
  try { window.sessionStorage.setItem(KEY, String(Date.now())); } catch { /* storage unavailable */ }
  window.location.reload();
  return true;
}
