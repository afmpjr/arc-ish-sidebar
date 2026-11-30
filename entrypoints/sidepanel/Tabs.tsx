import { createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { combine } from '@atlaskit/pragmatic-drag-and-drop/combine';
import { draggable, dropTargetForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import { titleCount } from '@/lib/badge';
import { isHttpUrl } from '@/lib/tree';
import { Icon } from './Icon';
import {
  activateTab,
  addPin,
  archiveTabs,
  clearable,
  clearTabs,
  duplicateTab,
  tabsBelow,
  toggleMute,
  closeTab,
  copyText,
  faviconUrl,
  groups,
  handleRowKeyDown,
  looseTabs,
  moveTabToSpace,
  moveToSpaceItems,
  newTab,
  openCtx,
  pinTab,
  pinnedTabs,
  toggleGroup,
  ungroupGroup,
  ungroupTab,
  type OpenTab,
  type TabGroup,
} from './state';

/** Loose tabs of the current space ("Today" below New Tab). Tabs bound to Favorites or Tree shortcuts live above. */
export function TabsSection() {
  return (
    <section class="tabs">
      <div class="new-tab-line">
        <button type="button" class="tab-row new-tab" onClick={() => void newTab()}>
          <Icon name="plus" />
          <span class="title muted">New Tab</span>
        </button>
        <Show when={clearable().length > 0}>
          <button type="button" class="clear-link" title="Archive the open tabs of this space (not groups)" onClick={() => void clearTabs()}>
            Clear
          </button>
        </Show>
      </div>
      <For each={looseTabs()}>
        {(tab, i) => (
          <>
            <Show when={groupOf(tab) && isFirstInGroup(tab, i())}>
              <GroupHeader id={tab.groupId} />
            </Show>
            <Show when={!groupOf(tab)?.collapsed}>
              <TabRow tab={tab} />
            </Show>
          </>
        )}
      </For>
      <PinnedGroup />
    </section>
  );
}

const [pinnedOpen, setPinnedOpen] = createSignal(false);

/** Chrome-pinned tabs already show as favorites at the top; this keeps them reachable, collapsed. */
function PinnedGroup() {
  return (
    <Show when={pinnedTabs().length > 0}>
      <div
        class="group-head"
        role="button"
        tabIndex={0}
        aria-expanded={pinnedOpen()}
        onClick={() => setPinnedOpen(!pinnedOpen())}
        onKeyDown={(e) => handleRowKeyDown(e, () => setPinnedOpen(!pinnedOpen()))}
      >
        <Icon name="chevron" class={pinnedOpen() ? 'chev open' : 'chev'} />
        <span class="group-chip g-grey">Pinned</span>
        <span class="muted">{pinnedTabs().length}</span>
      </div>
      <Show when={pinnedOpen()}>
        <For each={pinnedTabs()}>{(tab) => <TabRow tab={tab} />}</For>
      </Show>
    </Show>
  );
}

const groupOf = (t: OpenTab) => (t.groupId >= 0 ? groups()[t.groupId] : undefined);
const isFirstInGroup = (t: OpenTab, idx: number) => idx <= 0 || looseTabs()[idx - 1]!.groupId !== t.groupId;

/** Chrome tab group label: colored chip with the group name, click to collapse. */
function GroupHeader(props: { id: number }) {
  const g = () => groups()[props.id];
  const [over, setOver] = createSignal(false);
  // Drop a tab on the header to join the group.
  const attach = (node: HTMLDivElement) => {
    onMount(() => {
      const dispose = dropTargetForElements({
        element: node,
        canDrop: ({ source }) => typeof source.data.tabId === 'number',
        getData: () => ({ groupId: props.id }),
        onDragEnter: () => setOver(true),
        onDragLeave: () => setOver(false),
        onDrop: () => setOver(false),
      });
      onCleanup(dispose);
    });
  };
  const groupMenu = (e: MouseEvent, group: TabGroup) =>
    openCtx(e, [
      { label: group.collapsed ? 'Expand group' : 'Collapse group', run: () => toggleGroup(group.id) },
      { label: 'Ungroup tabs', run: () => ungroupGroup(group.id) },
    ]);
  return (
    <Show when={g()}>
      {(group) => (
        <div
          ref={attach}
          class="group-head"
          classList={{ collapsed: group().collapsed, over: over() }}
          role="button"
          tabIndex={0}
          aria-expanded={!group().collapsed}
          onClick={() => toggleGroup(group().id)}
          onKeyDown={(e) => handleRowKeyDown(e, () => toggleGroup(group().id), (ev) => groupMenu(ev, group()))}
          onContextMenu={(e) => groupMenu(e, group())}
        >
          <Icon name="chevron" class={group().collapsed ? 'chev' : 'chev open'} />
          <span class={`group-chip g-${group().color}`}>{group().title || 'Group'}</span>
        </div>
      )}
    </Show>
  );
}

function TabRow(props: { tab: OpenTab }) {
  let el!: HTMLDivElement;
  const [over, setOver] = createSignal(false);

  onMount(() => {
    const dispose = combine(
      draggable({
        element: el,
        // Any tab can move between spaces; only http(s) ones can be saved or pinned (they carry tabUrl).
        getInitialData: () =>
          isHttpUrl(props.tab.url)
            ? { tabId: props.tab.id, tabUrl: props.tab.url, tabTitle: props.tab.title }
            : { tabId: props.tab.id },
      }),
      // A tab inside a group accepts other tabs into that group.
      dropTargetForElements({
        element: el,
        canDrop: ({ source }) => props.tab.groupId >= 0 && typeof source.data.tabId === 'number' && source.data.tabId !== props.tab.id,
        getData: () => ({ groupId: props.tab.groupId }),
        onDragEnter: () => setOver(true),
        onDragLeave: () => setOver(false),
        onDrop: () => setOver(false),
      }),
    );
    onCleanup(dispose);
  });

  const menu = (e: MouseEvent) => {
    const t = props.tab;
    const below = tabsBelow(t.id, looseTabs());
    openCtx(e, [
      { label: 'Copy link', run: () => copyText(t.url) },
      ...(isHttpUrl(t.url) ? [{ label: 'Add to favorites', run: () => addPin(t.url, t.title, undefined, t.id) }] : []),
      { label: t.pinned ? 'Unpin tab' : 'Pin tab', run: () => pinTab(t.id, !t.pinned) },
      { label: t.muted ? 'Unmute tab' : 'Mute tab', run: () => toggleMute(t.id, !t.muted) },
      { label: 'Duplicate', run: () => duplicateTab(t.id) },
      ...(t.groupId >= 0 ? [{ label: 'Remove from group', run: () => ungroupTab(t.id) }] : []),
      ...(t.pinned ? [] : moveToSpaceItems(t.spaceId, (to) => void moveTabToSpace(t.id, to))),
      { separator: true },
      { label: 'Archive tab', run: () => void archiveTabs([t.id]) },
      ...(below.length ? [{ label: `Archive ${below.length} tab${below.length > 1 ? 's' : ''} below`, run: () => void archiveTabs(below.map((b) => b.id)) }] : []),
      { label: 'Close tab', danger: true, run: () => void closeTab(t.id) },
    ]);
  };

  return (
    <div
      ref={el}
      class="tab-row"
      classList={{ active: props.tab.active, grouped: props.tab.groupId >= 0, pinned: props.tab.pinned, over: over() }}
      role="button"
      tabIndex={0}
      onContextMenu={menu}
      title={props.tab.url}
      onClick={() => void activateTab(props.tab.id)}
      onKeyDown={(e) => handleRowKeyDown(e, () => void activateTab(props.tab.id), menu)}
      onAuxClick={(e) => {
        if (e.button === 1) void closeTab(props.tab.id); // middle click closes
      }}
    >
      <img class="favicon" draggable={false} src={faviconUrl(props.tab.url)} alt="" width="16" height="16" />
      <span class="title">{props.tab.title}</span>
      <Show when={props.tab.muted || props.tab.audible}>
        <button
          class="tab-sound"
          aria-label={props.tab.muted ? 'Unmute tab' : 'Mute tab'}
          title={props.tab.muted ? 'Unmute tab' : 'Mute tab'}
          onClick={(e) => {
            e.stopPropagation();
            toggleMute(props.tab.id, !props.tab.muted);
          }}
        >
          <Icon name={props.tab.muted ? 'volume-off' : 'volume'} />
        </button>
      </Show>
      <Show when={props.tab.pinned}>
        <Icon name="pin" class="pin-mark" />
      </Show>
      <Show when={titleCount(props.tab.title) > 0}>
        <span class="count">{titleCount(props.tab.title)}</span>
      </Show>
      <button
        class="tab-close"
        aria-label="Close tab"
        onClick={(e) => {
          e.stopPropagation();
          void closeTab(props.tab.id);
        }}
      >
        <Icon name="close" />
      </button>
    </div>
  );
}
