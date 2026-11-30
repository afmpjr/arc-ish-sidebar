import { createMemo, createSignal } from 'solid-js';
import { createStore, reconcile, unwrap } from 'solid-js/store';
import type { SearchItem } from '@/lib/search';
import { activeSpaceItem, archiveItem, liveItem, paletteItem, pinsItem, spacesItem, tabSpacesItem, treeItem } from '@/lib/storage';
import { cleanIcon, collectLinks, duplicateNode, isHttpUrl, liftChildren, moveNode, newId, normalizeUrl, removeNode } from '@/lib/tree';
import { DEFAULT_QUERY, MAX_PINS, MAX_QUERY, MAX_SPACES, MAX_TITLE, type LiveMap, type Pin, type Space, type TreeNode, type Zone } from '@/lib/types';
import { activeSpace, activeSpaceId, inSpace, nextSpaceColor, saveSpaces, setActiveSpaceId, setSpaces, spaces, switchSpace } from './spaces';
import { allTabs, clearTabsTimer, getTabSpaceMap, refreshTabs, scheduleTabs, setArchived, setTabSpaceMap } from './tabs';
import { clip, setEditing, setLoaded, setPaletteOpen } from './ui';

export const [store, setStore] = createStore<{ nodes: TreeNode[] }>({ nodes: [] });
export const [live, setLive] = createSignal<LiveMap>({});
const [allPins, setAllPins] = createSignal<Pin[]>([]);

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
  const [initialTree, initialLive, initialPins, initialArchived, initialSpaces, initialActive, initialTabSpaces, curWin] =
    await Promise.all([
      treeItem.getValue(),
      liveItem.getValue(),
      pinsItem.getValue(),
      archiveItem.getValue(),
      spacesItem.getValue(),
      activeSpaceItem.getValue(),
      tabSpacesItem.getValue(),
      browser.windows.getCurrent().catch(() => undefined),
    ]);
  apply(initialTree, true);
  setLive(initialLive);
  setAllPins(initialPins);
  setArchived(initialArchived);
  setSpaces(initialSpaces);
  setActiveSpaceId(initialActive);
  setTabSpaceMap(initialTabSpaces);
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
  add({ type: 'link', title: clip(tab.title || tab.url, MAX_TITLE), url: tab.url });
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

/** Drop of an open tab onto the tree: save it as a link at that position. */
export function saveTabAt(url: string, title: string, targetId: string, zone: Zone) {
  if (!isHttpUrl(url)) return;
  const id = newId();
  const node: TreeNode = { id, parentId: null, type: 'link', title: clip(title || url, MAX_TITLE), url };
  apply(stamp(moveNode([...snapshot(), node], id, targetId, zone), id));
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

export function addPin(url: string, title: string, beforeId?: string) {
  if (!isHttpUrl(url)) return;
  const list = pins();
  if (list.length >= MAX_PINS || list.some((p) => normalizeUrl(p.url) === normalizeUrl(url))) return;
  const pin: Pin = { id: newId(), url, title: clip(title || url, MAX_TITLE), spaceId: activeSpace().id };
  const at = beforeId ? list.findIndex((p) => p.id === beforeId) : -1;
  savePins(at < 0 ? [...list, pin] : [...list.slice(0, at), pin, ...list.slice(at)]);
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

export function pinNode(id: string) {
  const n = snapshot().find((x) => x.id === id);
  if (n?.type === 'link' && n.url) addPin(n.url, n.title);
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

/** Everything the quick search can jump to: open tabs (any space), favorites and saved links. */
export const paletteItems = (): SearchItem[] => [
  ...allTabs().map((t) => ({ kind: 'tab' as const, title: t.title, url: t.url, tabId: t.id })),
  ...allPins().map((p) => ({ kind: 'pin' as const, title: p.title, url: p.url })),
  ...snapshot()
    .filter((n) => n.type === 'link' && n.url)
    .map((n) => ({ kind: 'link' as const, title: n.title, url: n.url! })),
];
