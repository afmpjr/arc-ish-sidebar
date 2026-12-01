import { createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { combine } from '@atlaskit/pragmatic-drag-and-drop/combine';
import { draggable, dropTargetForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import { isHttpUrl, normalizeUrl } from '@/lib/tree';
import type { Pin } from '@/lib/types';
import { Icon } from './Icon';
import {
  activeUrl,
  addPin,
  allTabs,
  askIcon,
  askText,
  closeTab,
  copyText,
  countForUrl,
  currentHttpUrl,
  editPin,
  faviconUrl,
  handleRowKeyDown,
  movePinToSpace,
  movePinToTree,
  moveToSpaceItems,
  openCtx,
  openFavoritePin,
  openTabForPin,
  pins,
  removePin,
} from './state';

/** True when the dragged thing can become a favorite or reorder inside Favorites. */
const pinnable = (d: Record<string | symbol, unknown>) =>
  typeof d.pinId === 'string' ||
  typeof d.tabUrl === 'string' ||
  (typeof d.id === 'string' && d.nodeType === 'link');

/** Arc-style grid of favorite shortcuts at the top. Favorites persist even when their tab is closed. */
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
      <For each={pins()}>{(pin) => <Tile pin={pin} />}</For>
      <Show when={pins().length === 0}>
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
  const isActive = () => boundTab()?.active || normalizeUrl(props.pin.url) === activeUrl();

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
      { label: 'Move to saved links', run: () => movePinToTree(props.pin.id) },
      ...moveToSpaceItems(props.pin.spaceId, (to) => movePinToSpace(props.pin.id, to)),
      { label: 'Remove from favorites', danger: true, run: () => removePin(props.pin.id) },
    ]);
  };

  return (
    <div
      ref={el}
      class="tile"
      classList={{ active: isActive(), open: !!boundTab() }}
      role="button"
      tabIndex={0}
      aria-label={props.pin.title}
      data-side={side() ?? ''}
      title={props.pin.title}
      onClick={() => void openFavoritePin(props.pin)}
      onAuxClick={(e) => {
        const tab = boundTab();
        if (e.button === 1 && tab) void closeTab(tab.id);
      }}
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
      <Show when={boundTab()}>
        {(tab) => (
          <button
            class="tile-close"
            aria-label="Close tab"
            title="Close tab (keep favorite)"
            onClick={(e) => {
              e.stopPropagation();
              void closeTab(tab().id);
            }}
          >
            <Icon name="minus" />
          </button>
        )}
      </Show>
      <button
        class="tile-x"
        aria-label="Unpin"
        title="Remove from favorites"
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
