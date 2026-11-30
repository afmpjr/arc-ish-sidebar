import { createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { dropTargetForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import type { Space } from '@/lib/types';
import { ArchiveButton } from './Archive';
import { DownloadsButton } from './Downloads';
import { spaceMenu } from './Space';
import { Icon } from './Icon';
import {
  activeSpace,
  addCurrentTab,
  addFolder,
  addLive,
  addSpace,
  currentHttpUrl,
  openPopup,
  renameSpace,
  renamingSpace,
  setOpenPopup,
  setRenamingSpace,
  spaces,
  switchSpace,
  togglePopup,
} from './state';

/** Arc-style bottom bar: settings, space switcher, add menu. */
export function BottomBar() {
  const add = () => openPopup() === 'add';

  onMount(() => {
    const close = () => setOpenPopup(null);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('click', close);
    window.addEventListener('blur', close);
    window.addEventListener('keydown', onKey);
    onCleanup(() => {
      window.removeEventListener('click', close);
      window.removeEventListener('blur', close);
      window.removeEventListener('keydown', onKey);
    });
  });

  const pick = (fn: () => void) => () => {
    setOpenPopup(null);
    fn();
  };

  return (
    <footer class="bottom">
      <button class="icon-btn" aria-label="Settings" title="Settings" onClick={() => void browser.runtime.openOptionsPage()}>
        <Icon name="gear" />
      </button>
      <DownloadsButton />
      <ArchiveButton />

      <div class="spaces">
        <For each={spaces()}>
          {(sp) => (
            <Show
              when={renamingSpace() === sp.id}
              fallback={
                <SpaceButton sp={sp} onMenu={(e) => spaceMenu(e, sp)} />
              }
            >
              <input
                class="space-input"
                value={sp.name}
                maxLength={40}
                ref={(el) => queueMicrotask(() => (el.focus(), el.select()))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
                  if (e.key === 'Escape') setRenamingSpace(null);
                }}
                onBlur={(e) => {
                  if (!document.hasFocus() && !e.relatedTarget) return;
                  if (renamingSpace() === sp.id) renameSpace(sp.id, e.currentTarget.value);
                  setRenamingSpace(null);
                }}
                onClick={(e) => e.stopPropagation()}
              />
            </Show>
          )}
        </For>
      </div>

      <button
        class="icon-btn"
        aria-label="New"
        aria-expanded={add()}
        aria-haspopup="menu"
        title="New"
        onClick={(e) => {
          e.stopPropagation();
          togglePopup('add');
        }}
      >
        <Icon name="plus" />
      </button>

      <Show when={add()}>
        <div class="menu up" role="region" aria-label="Create new item" onClick={(e) => e.stopPropagation()}>
          <button disabled={!currentHttpUrl()} title={currentHttpUrl() ? '' : 'Only web pages can be saved'} onClick={pick(() => void addCurrentTab())}>
            <Icon name="star" /> Add current tab
          </button>
          <button onClick={pick(addFolder)}>
            <Icon name="folder" /> New folder
          </button>
          <button onClick={pick(addLive)}>
            <Icon name="pr" /> New live folder (GitHub)
          </button>
          <button onClick={pick(addSpace)} disabled={spaces().length >= 12}>
            <Icon name="plus" /> New space
          </button>
        </div>
      </Show>

    </footer>
  );
}

/** A space in the switcher. Drop a tab, folder or favorite on it to move it there. */
function SpaceButton(props: { sp: Space; onMenu: (e: MouseEvent) => void }) {
  let el!: HTMLButtonElement;
  const [over, setOver] = createSignal(false);

  onMount(() => {
    const dispose = dropTargetForElements({
      element: el,
      canDrop: ({ source }) =>
        typeof source.data.tabId === 'number' ||
        typeof source.data.id === 'string' ||
        typeof source.data.pinId === 'string',
      getData: () => ({ spaceId: props.sp.id }),
      onDragEnter: () => setOver(true),
      onDragLeave: () => setOver(false),
      onDrop: () => setOver(false),
    });
    onCleanup(dispose);
  });

  return (
    <button
      ref={el}
      class="space"
      classList={{ on: props.sp.id === activeSpace().id, over: over() }}
      style={{ '--c': props.sp.color }}
      title={props.sp.name}
      aria-label={`Space ${props.sp.name}`}
      onClick={() => switchSpace(props.sp.id)}
      onContextMenu={(e) => {
        e.preventDefault();
        props.onMenu(e);
      }}
    >
      <Show when={props.sp.icon} fallback={<span class="dot" />}>
        <span class="emoji">{props.sp.icon}</span>
      </Show>
      <Show when={props.sp.id === activeSpace().id || over()}>
        <span class="space-name">{props.sp.name}</span>
      </Show>
    </button>
  );
}
