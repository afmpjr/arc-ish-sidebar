/** Saved layout: page url -> space ids of the tabs that had it, in tab strip order. */
export type UrlSpaces = Record<string, string[]>;

export const MAX_URLS = 1500;

/** Same page regardless of #fragment. */
export const urlKey = (url: string) => url.replace(/#.*$/, '');

/** Builds the saved layout from the tabs (in strip order) and their current space. */
export function snapshotUrlSpaces(tabs: { url: string; spaceId: string }[]): UrlSpaces {
  const out: UrlSpaces = {};
  let n = 0;
  for (const t of tabs) {
    const key = urlKey(t.url);
    if (!key || key.startsWith('chrome-extension://')) continue;
    if (!(key in out)) {
      if (++n > MAX_URLS) break;
      out[key] = [];
    }
    out[key]!.push(t.spaceId);
  }
  return out;
}

/** After a restart: gives each tab the space its page had last session (first match by order). */
export function restoreSpaces(
  tabs: { id: number; url: string }[],
  saved: UrlSpaces,
  known: Set<string>,
): Record<string, string> {
  const queues = new Map<string, string[]>(Object.entries(saved).map(([k, v]) => [k, [...v]]));
  const out: Record<string, string> = {};
  for (const t of tabs) {
    const sp = queues.get(urlKey(t.url))?.shift();
    if (sp && known.has(sp)) out[String(t.id)] = sp;
  }
  return out;
}
