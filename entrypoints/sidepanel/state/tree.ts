import { createMemo, createSignal } from 'solid-js';
import { createStore, reconcile, unwrap } from 'solid-js/store';
import type { SearchItem } from '@/lib/search';
import { activeSpaceItem, archiveItem, boundTabsItem, liveItem, paletteItem, pinsItem, spacesItem, tabSpacesItem, treeItem, updateBoundTabs } from '@/lib/storage';
import { cleanIcon, collectLinks, duplicateNode, isHttpUrl, liftChildren, moveNode, newId, normalizeUrl, removeNode } from '@/lib/tree';
import { DEFAULT_QUERY, MAX_PINS, MAX_QUERY, MAX_SPACES, MAX_TITLE, type LiveMap, type Pin, type Space, type TreeNode, type Zone } from '@/lib/types';
import { activeSpace, activeSpaceId, inSpace, nextSpaceColor, saveSpaces, setActiveSpaceId, setSpaces, spaces, switchSpace } from './spaces';
import { activateTab, allTabs, clearableFrom, clearTabsFrom, clearTabsTimer, getTabSpaceMap, refreshTabs, scheduleTabs, setArchived, setTabSpaceMap, tabs, type OpenTab } from './tabs';
import { clip, setEditing, setLoaded, setPaletteOpen } from './ui';

export const [store, setStore] = createStore<{ nodes: TreeNode[] }>({ nodes: [] });
export const [live, setLive] = createSignal<LiveMap>({});
const [allPins, setAllPins] = createSignal<Pin[]>([]);
const [boundTabs, setBoundTabs] = createSignal<Record<string, string>>({});

export const allPinsList = () => allPins();
export const pins = createMemo(() => allPins().filter(inSpace));
export const rootsInSpace = createMemo(() => store.nodes.filter((n) => n.parentId === null && inSpace(n)));

const snapshot = () => unwrap(store.nodes);
let lastPersistedJson = '[]';

const apply = (nodes: TreeNode[], fromStorage = false) => {
  if (fromStorage) lastPersistedJson = JSON.stringify(nodes);
  setStore('nodes', reconcile(nodes, { key: 'id' }));
};

let persistTimer: ReturnType<typeof setTimeout> | undefined;
export function schedulePersist() {
  clearTimeout(persistTimer);
  const json = JSON.stringify(store.nodes);
  if (json === lastPersistedJson) return;
  persistTimer = setTimeout(() => {
    lastPersistedJson = json;
    void treeItem.setValue(JSON.parse(json) as TreeNode[]);
  }, 200);
}

// ---- lifecycle -------------------------------------------------------

/** Loads state, subscribes to external changes. Returns a disposer. */
export async function init(): Promise<() => void> {
  const [initialTree, initialLive, initialPins, initialArchived, initialSpaces, initialActive, initialTabSpaces, initialBoundTabs, curWin] =
    await Promise.all([
      treeItem.getValue(),
      liveItem.getValue(),
      pinsItem.getValue(),
      archiveItem.getValue(),
      spacesItem.getValue(),
      activeSpaceItem.getValue(),
      tabSpacesItem.getValue(),
      boundTabsItem.getValue(),
      browser.windows.getCurrent().catch(() => undefined),
    ]);
  apply(initialTree, true);
  setLive(initialLive);
  setAllPins(initialPins);
  setArchived(initialArchived);
  setSpaces(initialSpaces);
  setActiveSpaceId(initialActive);
  setTabSpaceMap(initialTabSpaces);
  setBoundTabs(initialBoundTabs);
  setLoaded(true);
  // The shortcut opens the panel first and asks for the palette a moment before it finishes loading.
  if (Date.now() - (await paletteItem.getValue()) < 4000) setPaletteOpen(true);
  void refreshTabs();

  const winId = curWin?.id;

  const followTabSpace = async (tabId: number) => {
    if (winId != null) {
      const tab = await browser.tabs.get(tabId).catch(() => undefined);
      if (!tab || tab.windowId !== winId || tab.pinned) return;
    } else if ((await browser.tabs.get(tabId).catch(() => undefined))?.pinned) {
      return;
    }
    const mapped = getTabSpaceMap()[String(tabId)];
    const sp = mapped && spaces().some((x) => x.id === mapped) ? mapped : spaces()[0]!.id;
    if (sp !== activeSpace().id) switchSpace(sp);
  };

  // Focusing a tab of another space (favorite, link, Chrome tab strip) follows it, like Arc.
  const onActivated = (info: { tabId: number; windowId: number }) => {
    if (winId != null && info.windowId !== winId) return;
    if (getTabSpaceMap()[String(info.tabId)]) {
      void followTabSpace(info.tabId);
      return;
    }
    // Brand-new tab may race the background worker writing `tabSpacesItem`.
    setTimeout(async () => {
      setTabSpaceMap(await tabSpacesItem.getValue());
      await followTabSpace(info.tabId);
    }, 150);
  };
  browser.tabs.onActivated.addListener(onActivated);

  const onUpdated = (
    _id: number,
    change: { title?: string; url?: string; groupId?: number; pinned?: boolean; audible?: boolean; mutedInfo?: unknown },
    tab: { windowId?: number },
  ) => {
    if (winId != null && tab.windowId !== winId) return;
    if (
      change.title !== undefined ||
      change.url !== undefined ||
      change.groupId !== undefined ||
      change.pinned !== undefined ||
      change.audible !== undefined ||
      change.mutedInfo !== undefined
    ) {
      scheduleTabs();
    }
  };

  const simple = [
    browser.tabs.onCreated,
    browser.tabs.onRemoved,
    browser.tabs.onMoved,
    browser.tabs.onActivated,
    browser.tabs.onAttached,
    browser.tabs.onDetached,
    browser.tabs.onReplaced,
    browser.windows.onFocusChanged,
    browser.tabGroups.onCreated,
    browser.tabGroups.onUpdated,
    browser.tabGroups.onRemoved,
  ];
  simple.forEach((ev) => ev.addListener(scheduleTabs));
  browser.tabs.onUpdated.addListener(onUpdated);

  const offs = [
    treeItem.watch((next) => {
      const nextJson = JSON.stringify(next);
      // Ignore our own write echoing back from storage, which can arrive mid-debounce after a newer local edit.
      if (nextJson === lastPersistedJson) return;
      if (nextJson !== JSON.stringify(snapshot())) apply(next, true);
    }),
    liveItem.watch((next) => setLive(next)),
    pinsItem.watch((next) => setAllPins(next)),
    archiveItem.watch((next) => setArchived(next)),
    spacesItem.watch((next) => {
      // Avoid replacing object references on echo so inline <input> inside <For> doesn't unmount and blur.
      if (JSON.stringify(next) !== JSON.stringify(spaces())) setSpaces(next);
    }),
    activeSpaceItem.watch((next) => setActiveSpaceId(next)),
    paletteItem.watch(() => setPaletteOpen(true)),
    tabSpacesItem.watch((next) => {
      setTabSpaceMap(next);
      scheduleTabs();
    }),
    boundTabsItem.watch((next) => setBoundTabs(next)),
  ];

  return () => {
    simple.forEach((ev) => ev.removeListener(scheduleTabs));
    browser.tabs.onUpdated.removeListener(onUpdated);
    browser.tabs.onActivated.removeListener(onActivated);
    clearTabsTimer();
    clearTimeout(persistTimer);
    offs.forEach((off) => off());
  };
}

// ---- tree actions ----------------------------------------------------

function add(node: Omit<TreeNode, 'id' | 'parentId'>): string {
  const id = newId();
  apply([...snapshot(), { ...node, id, parentId: null, spaceId: activeSpace().id }]);
  return id;
}

export function addFolder() {
  setEditing(add({ type: 'folder', title: 'New folder' }));
}

export function addLive() {
  setEditing(add({ type: 'live', title: 'Open PRs', query: DEFAULT_QUERY }));
}

export async function addCurrentTab() {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url || !isHttpUrl(tab.url)) return;
  const id = add({ type: 'link', title: clip(tab.title || tab.url, MAX_TITLE), url: tab.url });
  if (tab.id != null) void bindTab(tab.id, id);
}

/** Drop of an open tab onto a space's pinned area (when empty or below existing items). */
export function saveTabToSpaceRoot(url: string, title: string, tabId?: number) {
  if (!isHttpUrl(url)) return;
  const id = add({ type: 'link', title: clip(title || url, MAX_TITLE), url });
  if (tabId != null) void bindTab(tabId, id);
}

export function updateNode(id: string, patch: { title?: string; query?: string }) {
  apply(
    snapshot().map((n) => {
      if (n.id !== id) return n;
      const next = { ...n };
      if (patch.title) next.title = clip(patch.title, MAX_TITLE);
      if (patch.query && n.type === 'live') next.query = clip(patch.query, MAX_QUERY);
      return next;
    }),
  );
}

export function toggleCollapsed(id: string) {
  apply(snapshot().map((n) => (n.id === id ? { ...n, collapsed: !n.collapsed } : n)));
}

export const deleteNode = (id: string) => apply(removeNode(snapshot(), id));

/** A node that lands at the root belongs to the space being viewed. */
const stamp = (nodes: TreeNode[], id: string) =>
  nodes.map((n) => (n.id === id && n.parentId === null ? { ...n, spaceId: activeSpace().id } : n));

export const move = (id: string, targetId: string, zone: Zone) =>
  apply(stamp(moveNode(snapshot(), id, targetId, zone), id));

export const hasChildren = (id: string) => snapshot().some((n) => n.parentId === id);

export function setNodeIcon(id: string, icon: string) {
  apply(
    snapshot().map((n) => {
      if (n.id !== id) return n;
      const { icon: _old, ...rest } = n;
      const cleaned = cleanIcon(icon);
      return cleaned ? { ...rest, icon: cleaned } : rest; // '' resets to the default
    }),
  );
}

export const addNestedFolder = (parentId: string) => {
  const id = newId();
  apply(snapshot().map((n) => (n.id === parentId ? { ...n, collapsed: false } : n)).concat({ id, parentId, type: 'folder', title: 'New folder' }));
  setEditing(id);
};

export const duplicateNodeById = (id: string) => apply(duplicateNode(snapshot(), id));

/** Drop of an open tab onto the tree: save it as a link at that position (using its current URL as default). */
export function saveTabAt(url: string, title: string, targetId: string, zone: Zone, tabId?: number) {
  if (!isHttpUrl(url)) return;
  const id = newId();
  const node: TreeNode = { id, parentId: null, type: 'link', title: clip(title || url, MAX_TITLE), url };
  apply(stamp(moveNode([...snapshot(), node], id, targetId, zone), id));
  if (tabId != null) void bindTab(tabId, id);
}

export async function copyAllLinks(id: string) {
  const links = collectLinks(snapshot(), id, live());
  await navigator.clipboard.writeText(links.join('\n'));
}

export function moveNodeToSpace(id: string, spaceId: string) {
  const all = snapshot();
  const node = all.find((n) => n.id === id);
  if (!node) return;
  const moved: TreeNode = { ...node, parentId: null, spaceId };
  apply([...all.filter((n) => n.id !== id), moved]);
}

// ---- pinned tiles ----------------------------------------------------

function savePins(next: Pin[]) {
  const all = [...allPins().filter((p) => !inSpace(p)), ...next];
  setAllPins(all);
  void pinsItem.setValue(all);
}

export function addPin(url: string, title: string, beforeId?: string, tabId?: number) {
  if (!isHttpUrl(url)) return;
  const list = pins();
  if (list.length >= MAX_PINS || list.some((p) => normalizeUrl(p.url) === normalizeUrl(url))) return;
  const pin: Pin = { id: newId(), url, title: clip(title || url, MAX_TITLE), spaceId: activeSpace().id };
  const at = beforeId ? list.findIndex((p) => p.id === beforeId) : -1;
  savePins(at < 0 ? [...list, pin] : [...list.slice(0, at), pin, ...list.slice(at)]);
  if (tabId != null) void bindTab(tabId, pin.id);
}

export const removePin = (id: string) => savePins(pins().filter((p) => p.id !== id));

export function movePin(id: string, targetId: string, side: 'before' | 'after') {
  if (id === targetId) return;
  const list = pins();
  const moving = list.find((p) => p.id === id);
  if (!moving) return;
  const rest = list.filter((p) => p.id !== id);
  const at = rest.findIndex((p) => p.id === targetId);
  if (at < 0) return;
  savePins([...rest.slice(0, side === 'before' ? at : at + 1), moving, ...rest.slice(side === 'before' ? at : at + 1)]);
}

export const moveToEnd = (id: string) => {
  const moving = pins().find((p) => p.id === id);
  if (moving) savePins([...pins().filter((p) => p.id !== id), moving]);
};

export const nextPinId = (id: string) => {
  const list = pins();
  return list[list.findIndex((p) => p.id === id) + 1]?.id;
};

async function rebindTarget(fromId: string, toId: string) {
  const next = await updateBoundTabs((map) => {
    let changed = false;
    for (const [tabId, targetId] of Object.entries(map)) {
      if (targetId === fromId) {
        map[tabId] = toId;
        changed = true;
      }
    }
    if (!changed) return false;
  });
  setBoundTabs(next);
}

/** Promotes a saved Tree link into Favorites (moves it so it doesn't duplicate across both lists). */
export function pinNode(id: string, beforeId?: string) {
  const n = snapshot().find((x) => x.id === id);
  if (n?.type !== 'link' || !n.url) return;
  const boundId = openTabForNode(id)?.id;
  const list = pins();
  const existing = list.find((p) => normalizeUrl(p.url) === normalizeUrl(n.url!));
  if (existing) {
    apply(removeNode(snapshot(), id));
    if (boundId != null) void bindTab(boundId, existing.id);
    return;
  }
  if (list.length >= MAX_PINS) return;
  const pin: Pin = { id: newId(), url: n.url, title: n.title, spaceId: activeSpace().id };
  if (n.icon) pin.icon = n.icon;
  const at = beforeId ? list.findIndex((p) => p.id === beforeId) : -1;
  savePins(at < 0 ? [...list, pin] : [...list.slice(0, at), pin, ...list.slice(at)]);
  apply(removeNode(snapshot(), id));
  if (boundId != null) void bindTab(boundId, pin.id);
  else void rebindTarget(id, pin.id);
}

/** Moves a Favorite into the Tree (at a specific target or root of the active space), preserving any bound tab. */
export function movePinToTree(pinId: string, targetId?: string, zone?: Zone) {
  const pin = allPins().find((p) => p.id === pinId);
  if (!pin) return;
  const boundId = openTabForPin(pinId)?.id;
  const id = newId();
  const node: TreeNode = { id, parentId: null, type: 'link', title: pin.title, url: pin.url, spaceId: activeSpace().id };
  if (pin.icon) node.icon = pin.icon;
  if (targetId && zone) apply(stamp(moveNode([...snapshot(), node], id, targetId, zone), id));
  else apply([...snapshot(), node]);
  removePin(pinId);
  if (boundId != null) void bindTab(boundId, id);
  else void rebindTarget(pinId, id);
}

export function editPin(id: string, patch: { title?: string; url?: string; icon?: string | null }) {
  const next = allPins().map((p) => {
    if (p.id !== id) return p;
    const out = { ...p };
    if (patch.title?.trim()) out.title = clip(patch.title, MAX_TITLE);
    if (patch.url !== undefined && isHttpUrl(patch.url.trim())) out.url = patch.url.trim();
    if (patch.icon === null) delete out.icon;
    else if (patch.icon !== undefined) out.icon = cleanIcon(patch.icon) ?? out.icon;
    return out;
  });
  setAllPins(next);
  void pinsItem.setValue(next);
}

export function movePinToSpace(id: string, spaceId: string) {
  const next = allPins().map((p) => (p.id === id ? { ...p, spaceId } : p));
  setAllPins(next);
  void pinsItem.setValue(next);
}

// ---- cross-domain space operations -----------------------------------

export function folderToSpace(id: string) {
  const folder = snapshot().find((n) => n.id === id);
  if (!folder || spaces().length >= MAX_SPACES) return;
  const space: Space = { id: newId(), name: clip(folder.title, 40) || 'Space', color: nextSpaceColor() };
  if (folder.icon) space.icon = folder.icon;
  apply(liftChildren(snapshot(), id, space.id));
  saveSpaces([...spaces(), space]);
  switchSpace(space.id);
}

/** Deletes a space with everything in it. The last space cannot be deleted. */
export function deleteSpace(id: string) {
  if (spaces().length < 2) return;
  const first = spaces()[0]!.id;
  const owns = (x: { spaceId?: string }) => (x.spaceId ?? first) === id;
  let nodes = snapshot();
  for (const root of nodes.filter((n) => n.parentId === null && owns(n))) nodes = removeNode(nodes, root.id);
  apply(nodes);
  const rest = spaces().filter((x) => x.id !== id);
  const keptPins = allPins().filter((p) => !owns(p));
  saveSpaces(rest);
  setAllPins(keptPins);
  void pinsItem.setValue(keptPins);
  if (activeSpaceId() === id) switchSpace(rest[0]!.id);
}

async function bindTab(tabId: number, targetId: string) {
  const next = await updateBoundTabs((map) => {
    map[String(tabId)] = targetId;
  });
  setBoundTabs(next);
}

/** Opens/focuses a saved shortcut (Tree link or Favorite). Always reopens at its default saved URL when closed. */
async function openSavedTarget(targetId: string, defaultUrl: string, bound: OpenTab | undefined) {
  if (bound) {
    await activateTab(bound.id);
    return;
  }
  if (!isHttpUrl(defaultUrl)) return;
  const created = await browser.tabs.create({ url: defaultUrl });
  if (created.id != null) await bindTab(created.id, targetId);
}

export const openTreeLink = (node: TreeNode) =>
  node.url ? openSavedTarget(node.id, node.url, openTabForNode(node.id)) : Promise.resolve();

export const openFavoritePin = (pin: Pin) => openSavedTarget(pin.id, pin.url, openTabForPin(pin.id));

/** Maps open unpinned, ungrouped tabs in the active space to matching Favorites or saved Tree links (Arc behavior). */
const tabClaims = createMemo(() => {
  const byPinId = new Map<string, OpenTab>();
  const byNodeId = new Map<string, OpenTab>();
  const claimedTabIds = new Set<number>();
  const candidates = tabs().filter((t) => t.groupId < 0);
  if (!candidates.length) return { byPinId, byNodeId, claimedTabIds };

  const bindings = boundTabs();
  const activePins = pins();
  const byId = new Map(store.nodes.map((n) => [n.id, n]));
  const rootOf = (node: TreeNode): TreeNode => {
    let cur = node;
    for (let g = 0; cur.parentId && g <= store.nodes.length; g++) {
      const parent = byId.get(cur.parentId);
      if (!parent) break;
      cur = parent;
    }
    return cur;
  };
  const activeLinks = store.nodes.filter((n) => n.type === 'link' && !!n.url && inSpace(rootOf(n)));

  // 1. Explicit tab bindings stay attached even after navigating away from the default URL.
  for (const t of candidates) {
    const targetId = bindings[String(t.id)];
    if (!targetId) continue;
    if (activePins.some((p) => p.id === targetId) && !byPinId.has(targetId)) {
      byPinId.set(targetId, t);
      claimedTabIds.add(t.id);
    } else if (activeLinks.some((n) => n.id === targetId) && !byNodeId.has(targetId)) {
      byNodeId.set(targetId, t);
      claimedTabIds.add(t.id);
    }
  }

  // 2. Fallback URL match (e.g. tabs restored across browser restart or opened externally at the default URL).
  const claimByUrl = (url: string): OpenTab | undefined => {
    const target = normalizeUrl(url);
    const hit = candidates.find((t) => !claimedTabIds.has(t.id) && normalizeUrl(t.url) === target);
    if (hit) claimedTabIds.add(hit.id);
    return hit;
  };

  for (const pin of activePins) {
    if (byPinId.has(pin.id)) continue;
    const tab = claimByUrl(pin.url);
    if (tab) byPinId.set(pin.id, tab);
  }

  for (const node of activeLinks) {
    if (byNodeId.has(node.id)) continue;
    const tab = claimByUrl(node.url!);
    if (tab) byNodeId.set(node.id, tab);
  }

  return { byPinId, byNodeId, claimedTabIds };
});

export const openTabForNode = (nodeId: string) => tabClaims().byNodeId.get(nodeId);
export const openTabForPin = (pinId: string) => tabClaims().byPinId.get(pinId);

/** Open tabs below "New Tab" (excludes tabs already bound to a Favorite or saved Tree shortcut). */
export const looseTabs = createMemo(() => {
  const claimed = tabClaims().claimedTabIds;
  return tabs().filter((t) => !claimed.has(t.id));
});

export const clearable = () => clearableFrom(looseTabs());
export const clearTabs = () => clearTabsFrom(looseTabs());

/** Everything the quick search can jump to: open tabs (any space), favorites and saved links. */
export const paletteItems = (): SearchItem[] => [
  ...allTabs().map((t) => ({ kind: 'tab' as const, title: t.title, url: t.url, tabId: t.id })),
  ...allPins().map((p) => ({ kind: 'pin' as const, title: p.title, url: p.url })),
  ...snapshot()
    .filter((n) => n.type === 'link' && n.url)
    .map((n) => ({ kind: 'link' as const, title: n.title, url: n.url! })),
];
