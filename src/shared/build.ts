/**
 * The build stamp: short commit hash (plus "+local changes" if the working copy differed)
 * and the time the build or dev server started. Every app shows it in a corner
 * (docs/REPO.md §2 rule 7), so "which version are you looking at?" has a one-glance answer.
 */
declare const __BUILD__: string;
export const BUILD: string = typeof __BUILD__ === 'string' ? __BUILD__ : 'unknown version';

/** Adds a small fixed label with the build stamp to the page (bottom-left). */
export function showBuildStamp(doc: Document = document): void {
  const el = doc.createElement('div');
  el.textContent = BUILD;
  el.setAttribute('aria-label', `Build ${BUILD}`);
  el.style.cssText =
    'position:fixed;left:6px;bottom:4px;z-index:9999;font:11px/1.2 ui-monospace,monospace;' +
    'color:#86a2a8;opacity:.75;pointer-events:none;user-select:all';
  doc.body.appendChild(el);
}
