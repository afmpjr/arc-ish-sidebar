import { createMemo, createSignal } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { originOf, titleCount } from '@/lib/badge';
import { archiveItem, updateTabSpaces } from '@/lib/storage';
import { isHttpUrl, newId, normalizeUrl } from '@/lib/tree';
import { MAX_ARCHIVE, MAX_TITLE, type Archived } from '@/lib/types';
import { activeSpace, spaces } from './spaces';
import { clip } from './ui';

export interface OpenTab {
  id: number;
  title: string;
  url: string;
  active: boolean;
  spaceId: string;
  /** Chrome tab group id, -1 when ungrouped. */
  groupId: number;
  /** Pinned in Chrome's tab strip. */
  pinned: boolean;
  muted: boolean;
  audible: boolean;
}

export interface TabGroup {
  id: number;
  title: string;
  color: string;
  collapsed: boolean;
}

export const [groups, setGroups] = createSignal<Record<number, TabGroup>>({});
// Store keyed by id so rows keep their DOM nodes across refreshes (a re-render mid-drag cancels it).
const [tabStore, setTabStore] = createStore<{ list: OpenTab[] }>({ list: [] });
let tabSpaceMap: Record<string, string> = {};
let tabsTimer: ReturnType<typeof setTimeout> | undefined;

export const getTabSpaceMap = () => tabSpaceMap;
export const setTabSpaceMap = (next: Record<string, string>) => {
  tabSpaceMap = next;
};

export const allTabs = () => tabStore.list;
/** Tabs of the space being viewed. */
export const tabs = createMemo(() => tabStore.list.filter((t) => !t.pinned && t.spaceId === activeSpace().id));
/** Chrome-pinned tabs belong to every space (like Arc favorites). */
export const pinnedTabs = createMemo(() => tabStore.list.filter((t) => t.pinned));

export const activeUrl = createMemo(() => {
  const t = allTabs().find((x) => x.active);
  return t ? normalizeUrl(t.url) : '';
});

/** Precomputed unread counts per origin so tile badges render in O(1). */
const countsByOrigin = createMemo(() => {
  const map = new Map<string, number>();
  for (const t of allTabs()) {
    const o = originOf(t.url);
    const c = titleCount(t.title);
    if (o && c > 0) map.set(o, (map.get(o) ?? 0) + c);
  }
  return map;
});

/** Unread count for a site: sum over its open tabs (by origin). */
export const countForUrl = (url: string) => {
  const o = originOf(url);
  return o ? (countsByOrigin().get(o) ?? 0) : 0;
};

/** The active tab's url when it is an http(s) page. */
export const currentHttpUrl = () => allTabs().find((t) => t.active && isHttpUrl(t.url))?.url;

export async function refreshTabs() {
  const own = `chrome-extension://${browser.runtime.id}/`;
  const all = await browser.tabs.query({ currentWindow: true });
  const known = new Set(spaces().map((x) => x.id));
  const homeId = spaces()[0]!.id;
  const spaceOf = (id: number) => {
    const sp = tabSpaceMap[String(id)];
    return sp && known.has(sp) ? sp : homeId; // unknown tabs (opened before install) live in the first space
  };
  setTabStore(
    'list',
    reconcile(
      all
        .filter((t) => t.id != null && !(t.url ?? '').startsWith(own))
        .map((t) => ({
          id: t.id!,
          title: t.title || t.url || 'New tab',
          url: t.url ?? '',
          active: !!t.active,
          spaceId: spaceOf(t.id!),
          groupId: t.groupId ?? -1,
          pinned: !!t.pinned,
          muted: !!t.mutedInfo?.muted,
          audible: !!t.audible,
        })),
      { key: 'id' },
    ),
  );
  try {
    const gs = await browser.tabGroups.query({ windowId: browser.windows.WINDOW_ID_CURRENT });
    setGroups(Object.fromEntries(gs.map((g) => [g.id, { id: g.id, title: g.title ?? '', color: g.color, collapsed: g.collapsed }])));
  } catch {
    setGroups({});
  }
}

// Tab events come in bursts (loading, title, favicon): coalesce into one query.
export const scheduleTabs = () => {
  clearTimeout(tabsTimer);
  tabsTimer = setTimeout(() => void refreshTabs(), 50);
};

export const clearTabsTimer = () => clearTimeout(tabsTimer);

export async function openUrl(url: string) {
  if (!isHttpUrl(url)) return;
  const target = normalizeUrl(url);
  const open = await browser.tabs.query({ currentWindow: true });
  const hit = open.find((t) => t.url && normalizeUrl(t.url) === target);
  if (hit?.id != null) await browser.tabs.update(hit.id, { active: true });
  else await browser.tabs.create({ url });
}

export const newTab = () => browser.tabs.create({});
export const activateTab = (id: number) => browser.tabs.update(id, { active: true });
export const closeTab = (id: number) => browser.tabs.remove(id);
export const unpinTab = (id: number) => browser.tabs.update(id, { pinned: false });
export const pinTab = (id: number, pinned: boolean) => void browser.tabs.update(id, { pinned });
export const toggleMute = (id: number, muted: boolean) => void browser.tabs.update(id, { muted });
export const duplicateTab = (id: number) => void browser.tabs.duplicate(id);

/** Reorders a Chrome-pinned tab relative to another pinned tab in the strip. */
export async function movePinnedTab(tabId: number, targetTabId: number, side: 'before' | 'after') {
  if (tabId === targetTabId) return;
  const list = pinnedTabs();
  const fromIdx = list.findIndex((t) => t.id === tabId);
  const toIdx = list.findIndex((t) => t.id === targetTabId);
  if (fromIdx < 0 || toIdx < 0) return;
  const targetTab = await browser.tabs.get(targetTabId).catch(() => undefined);
  if (!targetTab) return;
  let index = targetTab.index;
  if (side === 'after' && fromIdx > toIdx) index += 1;
  if (side === 'before' && fromIdx < toIdx) index = Math.max(0, index - 1);
  await browser.tabs.move(tabId, { index }).catch(() => {});
  scheduleTabs();
}

export const toggleGroup = (id: number) => {
  const g = groups()[id];
  if (g) void browser.tabGroups.update(id, { collapsed: !g.collapsed });
};
export const ungroupTab = (id: number) => void browser.tabs.ungroup(id).catch(() => {});
export const ungroupGroup = (groupId: number) => {
  const ids = tabStore.list.filter((t) => t.groupId === groupId).map((t) => t.id);
  if (ids.length) void browser.tabs.ungroup(ids as [number, ...number[]]).catch(() => {});
};
/** Pinned tabs cannot join groups; the call just fails quietly then. */
export const addTabToGroup = (tabId: number, groupId: number) =>
  void browser.tabs.group({ tabIds: tabId, groupId }).catch(() => {});

export async function moveTabToSpace(tabId: number, spaceId: string) {
  tabSpaceMap = await updateTabSpaces((map) => {
    map[String(tabId)] = spaceId;
  });
  scheduleTabs();
}

// ---- archive ---------------------------------------------------------

export const [archived, setArchived] = createSignal<Archived[]>([]);

async function pushArchive(items: { title: string; url: string }[]) {
  const fresh: Archived[] = items
    .filter((i) => isHttpUrl(i.url))
    .filter((i, at, all) => all.findIndex((o) => o.url === i.url) === at) // one entry per url
    .map((i) => ({ id: newId(), title: clip(i.title || i.url, MAX_TITLE), url: i.url, at: Date.now() }));
  const urls = new Set(fresh.map((f) => f.url));
  const next = [...fresh, ...archived().filter((a) => !urls.has(a.url))].slice(0, MAX_ARCHIVE);
  setArchived(next);
  await archiveItem.setValue(next);
}

/** Puts tabs away (closed, but listed in the Archive to reopen). */
export async function archiveTabs(ids: number[]) {
  const picked = tabStore.list.filter((t) => ids.includes(t.id));
  if (!picked.length) return;
  // Tabs of private windows are closed but never written to the archive.
  const priv = new Set((await browser.tabs.query({})).filter((t) => t.incognito).map((t) => t.id));
  await pushArchive(picked.filter((t) => !priv.has(t.id)).map((t) => ({ title: t.title, url: t.url })));
  await browser.tabs.remove(picked.map((t) => t.id));
}

/** Tabs after this one in the list, same rules as Clear (loose, unpinned). */
export const tabsBelow = (id: number, list: OpenTab[] = tabs()) => {
  const at = list.findIndex((t) => t.id === id);
  return at < 0 ? [] : list.slice(at + 1).filter((t) => t.groupId < 0);
};

/** Tabs Clear would archive: loose tabs, except the one being viewed. */
export const clearableFrom = (list: OpenTab[]) => list.filter((t) => t.groupId < 0 && !t.active);
export const clearTabsFrom = (list: OpenTab[]) => archiveTabs(clearableFrom(list).map((t) => t.id));

export async function reopenArchived(id: string) {
  const item = archived().find((a) => a.id === id);
  if (!item) return;
  const next = archived().filter((a) => a.id !== id);
  setArchived(next);
  await archiveItem.setValue(next);
  if (isHttpUrl(item.url)) await browser.tabs.create({ url: item.url });
}

export async function clearArchive() {
  setArchived([]);
  await archiveItem.setValue([]);
}
