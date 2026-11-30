import { createEffect, createSignal, onCleanup, onMount, Show } from 'solid-js';
import { dropTargetForElements, monitorForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import type { Zone } from '@/lib/types';
import { Dialogs } from './Dialogs';
import { SpaceHeader } from './Space';
import { CtxMenu } from './Ctx';
import { Palette } from './Palette';
import { BottomBar } from './Bottom';
import { PinsGrid } from './Pins';
import { TabsSection } from './Tabs';
import { Level } from './Tree';
import {
  addCurrentTab,
  addTabToGroup,
  addFolder,
  activeSpace,
  addPin,
  addLive,
  init,
  loaded,
  move,
  movePin,
  movePinnedTab,
  moveNodeToSpace,
  movePinToSpace,
  moveTabToSpace,
  moveToEnd,
  saveTabAt,
  saveTabToSpaceRoot,
  nextPinId,
  pinNode,
  rootsInSpace,
  schedulePersist,
  tabs,
} from './state';

const isZone = (z: unknown): z is Zone => z === 'before' || z === 'after' || z === 'inside';

export default function App() {
  const [pinnedOver, setPinnedOver] = createSignal(false);
  const attachPinned = (el: HTMLElement) => {
    onMount(() => {
      const stop = dropTargetForElements({
        element: el,
        canDrop: ({ source }) => typeof source.data.tabUrl === 'string',
        getData: () => ({ pinnedRoot: true }),
        onDragEnter: ({ location }) => setPinnedOver(location.current.dropTargets[0]?.element === el),
        onDrag: ({ location }) => setPinnedOver(location.current.dropTargets[0]?.element === el),
        onDragLeave: () => setPinnedOver(false),
        onDrop: () => setPinnedOver(false),
      });
      onCleanup(stop);
    });
  };

  onMount(() => {
    let disposeInit: (() => void) | undefined;
    void init().then((d) => (disposeInit = d));

    const stopDnd = monitorForElements({
      onDrop({ source, location }) {
        const target = location.current.dropTargets[0];

        // Dropped on a Chrome tab group (header or one of its tabs): join it.
        if (target && typeof target.data.groupId === 'number' && typeof source.data.tabId === 'number') {
          addTabToGroup(source.data.tabId, target.data.groupId);
          return;
        }

        // Dropped on a space in the switcher: move it there.
        if (target && typeof target.data.spaceId === 'string') {
          const to = target.data.spaceId;
          if (typeof source.data.tabId === 'number') void moveTabToSpace(source.data.tabId, to);
          else if (typeof source.data.pinId === 'string') movePinToSpace(source.data.pinId, to);
          else if (typeof source.data.id === 'string') moveNodeToSpace(source.data.id, to);
          return;
        }

        // Pinned tiles: reorder a pin or Chrome-pinned tab, or pin a tab / link.
        if (target && (typeof target.data.pinId === 'string' || typeof target.data.pinnedTabId === 'number' || target.data.pinsEnd === true)) {
          const beforeId = target.data.side === 'before' && typeof target.data.pinId === 'string' ? target.data.pinId : undefined;
          const afterId = target.data.side === 'after' && typeof target.data.pinId === 'string' ? target.data.pinId : undefined;
          const insertBefore = beforeId ?? (afterId ? nextPinId(afterId) : undefined);
          if (typeof source.data.pinnedTabId === 'number' && typeof target.data.pinnedTabId === 'number') {
            void movePinnedTab(source.data.pinnedTabId, target.data.pinnedTabId, target.data.side === 'after' ? 'after' : 'before');
          } else if (typeof source.data.pinId === 'string') {
            if (afterId) movePin(source.data.pinId, afterId, 'after');
            else if (beforeId) movePin(source.data.pinId, beforeId, 'before');
            else moveToEnd(source.data.pinId);
          } else if (typeof source.data.tabUrl === 'string') {
            addPin(
              source.data.tabUrl,
              String(source.data.tabTitle ?? ''),
              insertBefore,
              typeof source.data.tabId === 'number' ? source.data.tabId : undefined,
            );
          } else if (typeof source.data.id === 'string') {
            pinNode(source.data.id, insertBefore);
          }
          return;
        }
        if (target?.data.pinnedRoot === true && typeof source.data.tabUrl === 'string') {
          saveTabToSpaceRoot(
            source.data.tabUrl,
            String(source.data.tabTitle ?? ''),
            typeof source.data.tabId === 'number' ? source.data.tabId : undefined,
          );
          return;
        }

        const targetId = target?.data.id;
        const zone = target?.data.zone;
        if (typeof targetId !== 'string' || !isZone(zone)) return;

        if (typeof source.data.id === 'string') move(source.data.id, targetId, zone);
        else if (typeof source.data.tabUrl === 'string') {
          saveTabAt(
            source.data.tabUrl,
            String(source.data.tabTitle ?? ''),
            targetId,
            zone,
            typeof source.data.tabId === 'number' ? source.data.tabId : undefined,
          );
        }
      },
    });
    onCleanup(() => {
      stopDnd();
      disposeInit?.();
    });
  });

  // Persist after every change (debounced), but only once initial load is done.
  createEffect(() => {
    if (loaded()) schedulePersist();
  });

  return (
    <div
      class="app"
      style={{ '--tint': activeSpace().color }}
      // Never show the browser's own menu (image, inspect...); inputs keep theirs for copy/paste.
      onContextMenu={(e) => !(e.target as HTMLElement).closest('input,textarea') && e.preventDefault()}
    >
      <PinsGrid />

      <main class="tree">
        <Show when={loaded()}>
          <section ref={attachPinned} class="pinned-area" classList={{ over: pinnedOver() }}>
            <SpaceHeader />
            <Show when={rootsInSpace().length > 0}>
              <div role="tree" aria-label="Saved folders and links">
                <Level parentId={null} depth={0} />
              </div>
            </Show>
            <Show when={rootsInSpace().length === 0 && tabs().length === 0}>
              <div class="space-empty">
                <strong>{activeSpace().name} is empty</strong>
                <span>Open a tab, or use + below to add folders and links. Drag tabs onto the favorites above to pin them.</span>
              </div>
            </Show>
          </section>
          <TabsSection />
        </Show>
      </main>

      <BottomBar />
      <Dialogs />
      <CtxMenu />
      <Palette />
    </div>
  );
}
