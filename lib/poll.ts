import { titleCount } from './badge';
import { searchPulls } from './github';
import { liveItem, treeItem } from './storage';
import type { LiveMap } from './types';

let running = false;

/** Refreshes every live folder and updates the toolbar badge with the total. */
export async function pollAll(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const [nodes, prev] = await Promise.all([treeItem.getValue(), liveItem.getValue()]);
    const next: LiveMap = Object.create(null) as LiveMap;

    for (const node of nodes) {
      if (node.type !== 'live' || !node.query) continue;
      const base = prev[node.id] ?? { count: 0, items: [], updatedAt: 0 };
      try {
        const r = await searchPulls(node.query);
        next[node.id] = { count: r.count, items: r.items, updatedAt: Date.now() };
      } catch (e) {
        // Keep the last known data and show the error next to it.
        next[node.id] = { ...base, updatedAt: Date.now(), error: e instanceof Error ? e.message : String(e) };
      }
    }

    await liveItem.setValue(next);
    await updateBadge(next);
  } finally {
    running = false;
  }
}

/** Changes only when a live folder is added, removed or its query edited. */
export const liveSignature = (nodes: { id: string; type: string; query?: string }[]) =>
  JSON.stringify(nodes.filter((n) => n.type === 'live').map((n) => [n.id, n.query]));

/** Toolbar badge: open GitHub PRs plus unread counters read from every tab title. */
export async function updateBadge(live?: LiveMap): Promise<void> {
  const data = live ?? (await liveItem.getValue());
  const prs = Object.values(data).reduce((sum, d) => sum + (d.error ? 0 : d.count), 0);
  const tabs = (await browser.tabs.query({})).filter((t) => !t.incognito);
  const total = prs + tabs.reduce((sum, t) => sum + titleCount(t.title ?? ''), 0);
  await browser.action.setBadgeText({ text: total > 0 ? String(total > 999 ? 999 : total) : '' });
  await browser.action.setBadgeBackgroundColor({ color: '#2563eb' });
}
