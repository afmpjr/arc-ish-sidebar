import { MAX_ICON, MAX_PINS, MAX_QUERY, MAX_SPACES, MAX_TITLE, SPACE_COLORS, type LiveMap, type Pin, type Space, type TreeNode, type Zone } from './types';

export const newId = () => crypto.randomUUID();

/** An emoji-ish icon string from untrusted data: short, non-empty, no markup characters. */
export const cleanIcon = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() && v.length <= MAX_ICON && !/[<>&"'`]/.test(v) ? v.trim() : undefined;

export const childrenOf = (nodes: TreeNode[], parentId: string | null) =>
  nodes.filter((n) => n.parentId === parentId);

export function isHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export function normalizeUrl(value: string): string {
  try {
    const u = new URL(value);
    u.hash = '';
    return u.href;
  } catch {
    return value;
  }
}

/** True when `id` is `ancestorId` itself or lives inside its subtree. */
export function isDescendant(nodes: TreeNode[], id: string, ancestorId: string): boolean {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  let cur = byId.get(id);
  for (let guard = 0; cur && guard < nodes.length + 1; guard++) {
    if (cur.id === ancestorId) return true;
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return false;
}

export function moveNode(nodes: TreeNode[], id: string, targetId: string, zone: Zone): TreeNode[] {
  const node = nodes.find((n) => n.id === id);
  const target = nodes.find((n) => n.id === targetId);
  if (!node || !target || id === targetId) return nodes;
  if (isDescendant(nodes, targetId, id)) return nodes;

  const inside = zone === 'inside' && target.type === 'folder';
  const parentId = inside ? target.id : target.parentId;
  const moved: TreeNode = { ...node, parentId };
  const rest = nodes.filter((n) => n.id !== id);

  if (inside) {
    return [...rest.map((n) => (n.id === target.id ? { ...n, collapsed: false } : n)), moved];
  }
  // 'inside' on a non-folder degrades to 'after'.
  const idx = rest.findIndex((n) => n.id === targetId) + (zone === 'before' ? 0 : 1);
  return [...rest.slice(0, idx), moved, ...rest.slice(idx)];
}

export function removeNode(nodes: TreeNode[], id: string): TreeNode[] {
  const children = new Map<string | null, string[]>();
  for (const n of nodes) {
    const list = children.get(n.parentId);
    if (list) list.push(n.id);
    else children.set(n.parentId, [n.id]);
  }
  const drop = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    if (drop.has(cur)) continue;
    drop.add(cur);
    for (const kid of children.get(cur) ?? []) stack.push(kid);
  }
  return nodes.filter((n) => !drop.has(n.id));
}

/** Every link URL under a node (live folders contribute their current items). */
export function collectLinks(nodes: TreeNode[], id: string, live: LiveMap): string[] {
  const out: string[] = [];
  const walk = (parentId: string) => {
    for (const n of childrenOf(nodes, parentId)) {
      if (n.type === 'link' && n.url) out.push(n.url);
      else if (n.type === 'live') out.push(...(live[n.id]?.items ?? []).map((i) => i.url));
      else if (n.type === 'folder') walk(n.id);
    }
  };
  const root = nodes.find((n) => n.id === id);
  if (root?.type === 'live') out.push(...(live[id]?.items ?? []).map((i) => i.url));
  else walk(id);
  return out;
}

const FORBIDDEN_IDS = new Set(['__proto__', 'constructor', 'prototype']);
const isSafeId = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= 64 && !FORBIDDEN_IDS.has(v);

/** Validates untrusted JSON (import). Returns a clean node list or throws. */
export function parseImport(raw: unknown): TreeNode[] {
  const list = Array.isArray(raw) ? raw : (raw as { nodes?: unknown } | null)?.nodes;
  if (!Array.isArray(list)) throw new Error('Expected {"version":1,"nodes":[...]}');
  if (list.length > 5000) throw new Error('Too many nodes');

  const nodes: TreeNode[] = list.map((item: unknown, i) => {
    const o = (item ?? {}) as Record<string, unknown>;
    const where = `node ${i}`;
    if (!isSafeId(o.id)) throw new Error(`${where}: bad id`);
    if (o.parentId !== null && !isSafeId(o.parentId)) throw new Error(`${where}: bad parentId`);
    if (o.type !== 'folder' && o.type !== 'link' && o.type !== 'live') throw new Error(`${where}: bad type`);
    if (typeof o.title !== 'string') throw new Error(`${where}: bad title`);
    const node: TreeNode = {
      id: o.id,
      parentId: o.parentId as string | null,
      type: o.type,
      title: o.title.slice(0, MAX_TITLE),
      collapsed: o.collapsed === true,
    };
    if (isSafeId(o.spaceId) && o.spaceId.length <= 40) node.spaceId = o.spaceId;
    if (cleanIcon(o.icon)) node.icon = cleanIcon(o.icon);
    if (o.type === 'link') {
      if (!isHttpUrl(o.url)) throw new Error(`${where}: bad url`);
      node.url = o.url;
    }
    if (o.type === 'live') {
      if (typeof o.query !== 'string') throw new Error(`${where}: bad query`);
      node.query = o.query.slice(0, MAX_QUERY);
    }
    return node;
  });

  const byId = new Map(nodes.map((n) => [n.id, n]));
  if (byId.size !== nodes.length) throw new Error('Duplicate ids');
  for (const n of nodes) {
    if (n.parentId !== null && byId.get(n.parentId)?.type !== 'folder') {
      throw new Error(`Node ${n.id}: parent is missing or not a folder`);
    }
    let cur: TreeNode | undefined = n;
    for (let g = 0; cur && g <= nodes.length; g++) cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    if (cur) throw new Error('Cycle detected');
  }
  return nodes;
}

/** Validates the optional `pins` of an import file. Missing -> null (keep current pins). */
export function parsePins(raw: unknown): Pin[] | null {
  const list = (raw as { pins?: unknown } | null)?.pins;
  if (list === undefined) return null;
  if (!Array.isArray(list) || list.length > MAX_PINS) throw new Error('Bad pins list');
  return list.map((item: unknown, i) => {
    const o = (item ?? {}) as Record<string, unknown>;
    if (!isSafeId(o.id)) throw new Error(`pin ${i}: bad id`);
    if (typeof o.url !== 'string' || !isHttpUrl(o.url)) throw new Error(`pin ${i}: bad url`);
    const title = typeof o.title === 'string' ? o.title.slice(0, MAX_TITLE) : o.url;
    const pin: Pin = { id: o.id, url: o.url, title };
    if (isSafeId(o.spaceId) && o.spaceId.length <= 40) pin.spaceId = o.spaceId;
    if (cleanIcon(o.icon)) pin.icon = cleanIcon(o.icon);
    return pin;
  });
}

/** Validates the optional `spaces` of an import file. Missing -> null (keep current spaces). */
export function parseSpaces(raw: unknown): Space[] | null {
  const list = (raw as { spaces?: unknown } | null)?.spaces;
  if (list === undefined) return null;
  if (!Array.isArray(list) || list.length < 1 || list.length > MAX_SPACES) throw new Error('Bad spaces list');
  const seen = new Set<string>();
  return list.map((item: unknown, i) => {
    const o = (item ?? {}) as Record<string, unknown>;
    if (!isSafeId(o.id) || o.id.length > 40 || seen.has(o.id)) throw new Error(`space ${i}: bad id`);
    seen.add(o.id);
    const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 40) : `Space ${i + 1}`;
    const color = typeof o.color === 'string' && SPACE_COLORS.includes(o.color) ? o.color : SPACE_COLORS[0]!;
    const space: Space = { id: o.id, name, color };
    if (cleanIcon(o.icon)) space.icon = cleanIcon(o.icon);
    return space;
  });
}

/** Drops spaceId values that point to no known space (they would be invisible). */
export function dropUnknownSpaces<T extends { spaceId?: string }>(items: T[], spaces: Space[]): T[] {
  const ok = new Set(spaces.map((s) => s.id));
  return items.map((x) => {
    if (x.spaceId === undefined || ok.has(x.spaceId)) return x;
    const { spaceId: _drop, ...rest } = x;
    return rest as T;
  });
}

/** Copy of a node and everything under it, placed right after the original. New ids; the title gets " copy". */
export function duplicateNode(nodes: TreeNode[], id: string, idOf: () => string = newId): TreeNode[] {
  const root = nodes.find((n) => n.id === id);
  if (!root) return nodes;
  const copies: TreeNode[] = [];
  const walk = (node: TreeNode, parentId: string | null) => {
    const copy: TreeNode = { ...node, id: idOf(), parentId };
    if (parentId === null || node.id === id) copy.title = `${node.title} copy`.slice(0, MAX_TITLE);
    copies.push(copy);
    for (const kid of nodes.filter((n) => n.parentId === node.id)) walk(kid, copy.id);
  };
  walk(root, root.parentId);
  const at = nodes.findIndex((n) => n.id === id);
  return [...nodes.slice(0, at + 1), ...copies, ...nodes.slice(at + 1)];
}

/** Dissolves a folder: its direct children become roots of `spaceId`, the folder itself is removed. */
export function liftChildren(nodes: TreeNode[], folderId: string, spaceId: string): TreeNode[] {
  return nodes
    .filter((n) => n.id !== folderId)
    .map((n) => {
      if (n.parentId !== folderId) return n;
      return { ...n, parentId: null, spaceId };
    });
}
