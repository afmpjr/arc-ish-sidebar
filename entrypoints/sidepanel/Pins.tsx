import { createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { combine } from '@atlaskit/pragmatic-drag-and-drop/combine';
import { draggable, dropTargetForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import { isHttpUrl, normalizeUrl } from '@/lib/tree';
import type { Pin } from '@/lib/types';
import { Icon } from './Icon';
import { originOf, titleCount } from '@/lib/badge';
import {
  activateTab,
  addPin,
  allTabs,
  closeTab,
  copyText,
  countForUrl,
  askIcon,
  askText,
  currentHttpUrl,
  editPin,
  faviconUrl,
  handleRowKeyDown,
  movePinToSpace,
  moveToSpaceItems,
  openCtx,
  openFavoritePin,
  openTabForPin,
  pinnedTabs,
  pins,
  removePin,
  unpinTab,
  type OpenTab,
} from './state';

/**
 * Tiles in the native tab strip order: each pinned tab shows as its favorite (same site) when there is
 * one, else as the tab itself. Favorites without an open pinned tab follow, in their saved order.
 * Items are the original objects (stable identities), so tiles keep their DOM across refreshes.
 */
const claimedTabs = createMemo(() => {
  const claimed = new Map<number, Pin>();
  const pTabs = pinnedTabs();
  for (const pin of pins()) {
    const pinOrigin = originOf(pin.url);
    const tab = pTabs.find((t) => !claimed.has(t.id) && originOf(t.url) === pinOrigin);
    if (tab) claimed.set(tab.id, pin);
  }
  return claimed;
});
/** The favorite to light up: the one tied to the active tab, else same page, else same site. */
const activePinId = createMemo(() => {
  const active = allTabs().find((t) => t.active);
  if (!active) return null;
  for (const [tabId, pin] of claimedTabs()) if (tabId === active.id) return pin.id;
  const target = normalizeUrl(active.url);
  const list = pins();
  const exact = list.find((p) => normalizeUrl(p.url) === target);
  const activeOrigin = originOf(active.url);
  return (exact ?? list.find((p) => originOf(p.url) === activeOrigin))?.id ?? null;
});
const tiles = createMemo((): (Pin | OpenTab)[] => {
  const claimed = claimedTabs();
  const used = new Set(claimed.values());
  return [...pinnedTabs().map((t) => claimed.get(t.id) ?? t), ...pins().filter((p) => !used.has(p))];
});
const isTab = (x: Pin | OpenTab): x is OpenTab => 'groupId' in x;

/** True when the dragged thing can become a pin or reorder inside Favorites. */
const pinnable = (d: Record<string | symbol, unknown>) =>
  typeof d.pinId === 'string' || typeof d.pinnedTabId === 'number' || typeof d.tabUrl === 'string' || typeof d.id === 'string';

/** Arc-style grid of pinned sites at the top. Drop a tab or link here to pin it. */
export function PinsGrid() {
  let el!: HTMLDivElement;
  const [over, setOver] = createSignal(false);

  onMount(() => {
    const dispose = dropTargetForElements({
      element: el,
      canDrop: ({ source }) => pinnable(source.data),
      getData: () => ({ pinsEnd: true }),
      onDragEnter: () => setOver(true),
      onDragLeave: () => setOver(false),
      onDrop: () => setOver(false),
    });
    onCleanup(dispose);
  });

  const gridMenu = (e: MouseEvent) => {
    const active = allTabs().find((t) => t.active && isHttpUrl(t.url));
    if (!active) return;
    openCtx(e, [
      { label: 'Add current tab to favorites', run: () => addPin(active.url, active.title, undefined, active.id) },
    ]);
  };

  return (
    <div ref={el} class="pins" classList={{ over: over() }} onContextMenu={gridMenu}>
      <For each={tiles()}>{(item) => (isTab(item) ? <TabTile tab={item} /> : <Tile pin={item} />)}</For>
      <Show when={tiles().length === 0}>
        <div class="pins-hint">
          <Icon name="star" />
          <strong>Drag to add Favorites</strong>
          <span>Favorites keep your most used sites and apps close</span>
        </div>
      </Show>
    </div>
  );
}

function Tile(props: { pin: Pin }) {
  let el!: HTMLDivElement;
  const [side, setSide] = createSignal<'before' | 'after' | null>(null);

  onMount(() => {
    const dispose = combine(
      draggable({ element: el, getInitialData: () => ({ pinId: props.pin.id }) }),
      dropTargetForElements({
        element: el,
        canDrop: ({ source }) => pinnable(source.data) && source.data.pinId !== props.pin.id,
        getData: ({ input, element }) => {
          const r = element.getBoundingClientRect();
          return { pinId: props.pin.id, side: input.clientX - r.left < r.width / 2 ? 'before' : 'after' };
        },
        onDragEnter: ({ self }) => setSide(self.data.side as 'before' | 'after'),
        onDrag: ({ self }) => setSide(self.data.side as 'before' | 'after'),
        onDragLeave: () => setSide(null),
        onDrop: () => setSide(null),
      }),
    );
    onCleanup(dispose);
  });

  const boundTab = () => openTabForPin(props.pin.id);
  const menu = (e: MouseEvent) => {
    const open = boundTab();
    return openCtx(e, [
      { label: 'Open', run: () => void openFavoritePin(props.pin) },
      ...(open ? [{ label: 'Close tab', run: () => void closeTab(open.id) }] : []),
      { label: 'Rename...', run: () => void askText('Rename favorite', props.pin.title).then((v) => v && editPin(props.pin.id, { title: v })) },
      { label: 'Change icon...', run: () => void askIcon().then((v) => v !== null && editPin(props.pin.id, { icon: v || null })) },
      {
        label: 'Edit pinned page',
        submenu: [
          {
            label: 'Replace pinned URL with current',
            disabled: !currentHttpUrl(),
            run: () => editPin(props.pin.id, { url: currentHttpUrl() ?? '' }),
          },
          { label: 'Edit URL...', run: () => void askText('Pinned URL', props.pin.url).then((v) => v && editPin(props.pin.id, { url: v })) },
        ],
      },
      { label: 'Copy link', run: () => copyText(props.pin.url) },
      ...moveToSpaceItems(props.pin.spaceId, (to) => movePinToSpace(props.pin.id, to)),
      { label: 'Remove from favorites', danger: true, run: () => removePin(props.pin.id) },
    ]);
  };

  return (
    <div
      ref={el}
      class="tile"
      classList={{ active: boundTab()?.active || props.pin.id === activePinId() }}
      role="button"
      tabIndex={0}
      aria-label={props.pin.title}
      data-side={side() ?? ''}
      title={props.pin.title}
      onClick={() => void openFavoritePin(props.pin)}
      onKeyDown={(e) => handleRowKeyDown(e, () => void openFavoritePin(props.pin), menu)}
      onContextMenu={menu}
    >
      <Show
        when={props.pin.icon}
        fallback={<img class="favicon" draggable={false} src={faviconUrl(props.pin.url, 64)} alt="" width="26" height="26" />}
      >
        <span class="emoji big">{props.pin.icon}</span>
      </Show>
      <Show when={countForUrl(props.pin.url) > 0}>
        <span class="tile-count">{countForUrl(props.pin.url)}</span>
      </Show>
      <button
        class="tile-x"
        aria-label="Unpin"
        onClick={(e) => {
          e.stopPropagation();
          removePin(props.pin.id);
        }}
      >
        <Icon name="close" />
      </button>
    </div>
  );
}

/** A Chrome-pinned tab shown as a favorite: click focuses it, drag reorders it, x unpins it back to the list. */
function TabTile(props: { tab: OpenTab }) {
  let el!: HTMLDivElement;
  const [side, setSide] = createSignal<'before' | 'after' | null>(null);

  onMount(() => {
    const dispose = combine(
      draggable({ element: el, getInitialData: () => ({ pinnedTabId: props.tab.id }) }),
      dropTargetForElements({
        element: el,
        canDrop: ({ source }) => pinnable(source.data) && source.data.pinnedTabId !== props.tab.id,
        getData: ({ input, element }) => {
          const r = element.getBoundingClientRect();
          return { pinnedTabId: props.tab.id, side: input.clientX - r.left < r.width / 2 ? 'before' : 'after' };
        },
        onDragEnter: ({ self }) => setSide(self.data.side as 'before' | 'after'),
        onDrag: ({ self }) => setSide(self.data.side as 'before' | 'after'),
        onDragLeave: () => setSide(null),
        onDrop: () => setSide(null),
      }),
    );
    onCleanup(dispose);
  });

  const menu = (e: MouseEvent) =>
    openCtx(e, [
      { label: 'Open', run: () => void activateTab(props.tab.id) },
      { label: 'Copy link', run: () => copyText(props.tab.url) },
      { label: 'Unpin tab', run: () => void unpinTab(props.tab.id) },
      { label: 'Close tab', danger: true, run: () => void closeTab(props.tab.id) },
    ]);
  return (
    <div
      ref={el}
      class="tile"
      classList={{ active: props.tab.active }}
      data-side={side() ?? ''}
      role="button"
      tabIndex={0}
      aria-label={props.tab.title}
      title={props.tab.title}
      onClick={() => void activateTab(props.tab.id)}
      onKeyDown={(e) => handleRowKeyDown(e, () => void activateTab(props.tab.id), menu)}
      onContextMenu={menu}
    >
      <img class="favicon" draggable={false} src={faviconUrl(props.tab.url, 64)} alt="" width="26" height="26" />
      <Show when={titleCount(props.tab.title) > 0}>
        <span class="tile-count">{titleCount(props.tab.title)}</span>
      </Show>
      <button
        class="tile-x"
        aria-label="Unpin tab"
        onClick={(e) => {
          e.stopPropagation();
          void unpinTab(props.tab.id);
        }}
      >
        <Icon name="close" />
      </button>
    </div>
  );
}
