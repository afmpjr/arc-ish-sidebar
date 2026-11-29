import { createSignal } from 'solid-js';

export const clip = (s: string, max: number) => s.trim().slice(0, max);

export const [editing, setEditing] = createSignal<string | null>(null);
export const [renamingSpace, setRenamingSpace] = createSignal<string | null>(null);
export const [loaded, setLoaded] = createSignal(false);
export const [paletteOpen, setPaletteOpen] = createSignal(false);

export type PopupKind = 'downloads' | 'archive' | 'add' | null;
export const [openPopup, setOpenPopup] = createSignal<PopupKind>(null);
export const togglePopup = (kind: Exclude<PopupKind, null>) =>
  setOpenPopup((cur) => (cur === kind ? null : kind));

/** Shared keyboard activation & context-menu trigger for interactive rows/tiles. */
export function handleRowKeyDown(
  e: KeyboardEvent,
  onActivate: () => void,
  onMenu?: (syntheticEvent: MouseEvent) => void,
) {
  if (e.target !== e.currentTarget) return;
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    onActivate();
  } else if (onMenu && (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) {
    e.preventDefault();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    onMenu(new MouseEvent('contextmenu', { clientX: r.left + 12, clientY: r.bottom }));
  }
}

export const copyText = (text: string) => void navigator.clipboard.writeText(text).catch(() => {});

export const faviconUrl = (pageUrl: string, size = 32) =>
  `chrome-extension://${browser.runtime.id}/_favicon/?pageUrl=${encodeURIComponent(pageUrl)}&size=${size}`;

// ---- context menu ----------------------------------------------------

export interface CtxItem {
  label?: string;
  run?: () => void;
  danger?: boolean;
  /** A small section title (not clickable). */
  heading?: boolean;
  /** A thin divider line. */
  separator?: boolean;
  disabled?: boolean;
  /** Expands inline below the item (the panel is too narrow for side flyouts). */
  submenu?: CtxItem[];
}

export const [ctx, setCtx] = createSignal<{ x: number; y: number; items: CtxItem[] } | null>(null);

/** No separator at the edges or twice in a row (happens when the items after it are conditional). */
const tidy = (items: CtxItem[]) =>
  items.filter((it, i, all) => !it.separator || (i > 0 && i < all.length - 1 && !all[i - 1]!.separator));

/** Opens our own menu at the pointer and suppresses the browser's (image, inspect, ...) one. */
export function openCtx(e: MouseEvent, items: CtxItem[]) {
  e.preventDefault();
  e.stopPropagation();
  setCtx({ x: e.clientX, y: e.clientY, items: tidy(items) });
}

// ---- dialogs (text prompt, confirm, emoji picker) --------------------

export interface DialogState {
  kind: 'text' | 'confirm' | 'icon';
  title: string;
  value?: string;
  okLabel?: string;
  danger?: boolean;
  done: (result: string | boolean | null) => void;
}

export const [dialog, setDialog] = createSignal<DialogState | null>(null);

const ask = <T,>(state: Omit<DialogState, 'done'>) =>
  new Promise<T | null>((resolve) =>
    setDialog({
      ...state,
      done: (r) => {
        setDialog(null);
        resolve(r as T | null);
      },
    }),
  );

/** Text prompt; null when cancelled. */
export const askText = (title: string, value: string, okLabel = 'Save') => ask<string>({ kind: 'text', title, value, okLabel });
export const askConfirm = async (title: string, okLabel: string) =>
  (await ask<boolean>({ kind: 'confirm', title, okLabel, danger: true })) === true;
/** Emoji picker: the emoji, '' for "back to default", null when cancelled. */
export const askIcon = () => ask<string>({ kind: 'icon', title: 'Choose an icon' });
