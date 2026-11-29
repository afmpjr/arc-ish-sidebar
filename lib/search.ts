export interface SearchItem {
  kind: 'tab' | 'pin' | 'link';
  title: string;
  url: string;
  tabId?: number;
}

const sameUrl = (u: string) => u.replace(/#.*$/, '').replace(/\/$/, '');

function score(item: SearchItem, tokens: string[]): number {
  const title = item.title.toLowerCase();
  const url = item.url.toLowerCase();
  let total = 0;
  for (const t of tokens) {
    const at = title.indexOf(t);
    if (at === 0) total += 4;
    else if (at > 0 && /[\s\-_/.:]/.test(title[at - 1]!)) total += 3; // word start
    else if (at > 0) total += 2;
    else if (url.includes(t)) total += 1;
    else return -1; // every token must match somewhere
  }
  return total;
}

/** Quick-switcher search: all tokens must match title or url; best matches first, open tabs win ties. */
export function search(items: SearchItem[], query: string, limit = 8): SearchItem[] {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  const seen = new Set<string>();
  return items
    .map((item, i) => ({ item, i, s: tokens.length ? score(item, tokens) : 0 }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => b.s - a.s || Number(b.item.kind === 'tab') - Number(a.item.kind === 'tab') || a.i - b.i)
    .map((x) => x.item)
    .filter((item) => {
      const key = sameUrl(item.url);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit);
}
