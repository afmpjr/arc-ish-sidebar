import { createMemo, createSignal } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { activeSpaceItem, spacesItem } from '@/lib/storage';
import { cleanIcon, newId } from '@/lib/tree';
import { DEFAULT_SPACES, MAX_SPACES, SPACE_COLORS, type Space } from '@/lib/types';
import { clip, setCtx, setEditing, setRenamingSpace, type CtxItem } from './ui';

const [spaceStore, setSpaceStore] = createStore<{ list: Space[] }>({ list: DEFAULT_SPACES });
export const spaces = () => spaceStore.list;
export const setSpaces = (next: Space[]) => setSpaceStore('list', reconcile(next, { key: 'id' }));
export const [activeSpaceId, setActiveSpaceId] = createSignal('home');

/** The space the user is looking at (falls back to the first if the saved id vanished). */
export const activeSpace = createMemo(() => spaces().find((x) => x.id === activeSpaceId()) ?? spaces()[0]!);

/** Items without spaceId belong to the first space. */
export const inSpace = (x: { spaceId?: string }) => (x.spaceId ?? spaces()[0]!.id) === activeSpace().id;

export const saveSpaces = (next: Space[]) => {
  setSpaces(next);
  void spacesItem.setValue(next);
};

export function switchSpace(id: string) {
  setActiveSpaceId(id);
  void activeSpaceItem.setValue(id);
  setEditing(null);
  setCtx(null);
}

export function nextSpaceColor(current = spaces()): string {
  const used = new Set(current.map((x) => x.color));
  return SPACE_COLORS.find((c) => !used.has(c)) ?? SPACE_COLORS[current.length % SPACE_COLORS.length]!;
}

export function addSpace() {
  if (spaces().length >= MAX_SPACES) return;
  const space: Space = { id: newId(), name: `Space ${spaces().length + 1}`, color: nextSpaceColor() };
  saveSpaces([...spaces(), space]);
  switchSpace(space.id);
  setRenamingSpace(space.id);
}

export const renameSpace = (id: string, name: string) =>
  saveSpaces(spaces().map((x) => (x.id === id && name.trim() ? { ...x, name: clip(name, 40) } : x)));

export function setSpaceIcon(id: string, icon: string) {
  saveSpaces(
    spaces().map((x) => {
      if (x.id !== id) return x;
      const { icon: _old, ...rest } = x;
      const cleaned = cleanIcon(icon);
      return cleaned ? { ...rest, icon: cleaned } : rest;
    }),
  );
}

export const setSpaceColor = (id: string, color: string) =>
  saveSpaces(spaces().map((x) => (x.id === id && SPACE_COLORS.includes(color) ? { ...x, color } : x)));

/** "Move to" with one entry per other space; nothing when there is no other space. */
export const moveToSpaceItems = (current: string | undefined, run: (spaceId: string) => void): CtxItem[] => {
  const others = spaces().filter((x) => x.id !== (current ?? spaces()[0]!.id));
  return others.length ? [{ label: 'Move to', submenu: others.map((x) => ({ label: x.name, run: () => run(x.id) })) }] : [];
};
