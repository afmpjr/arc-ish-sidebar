import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from 'solid-js';
import { search, type SearchItem } from '@/lib/search';
import { Icon } from './Icon';
import { activateTab, faviconUrl, openUrl, paletteItems, paletteOpen, setPaletteOpen } from './state';

const KIND: Record<SearchItem['kind'], string> = { tab: 'Tab', pin: 'Favorite', link: 'Saved' };

/** Quick switcher: Ctrl/Cmd+K or "/" in the panel, or the Alt+Shift+K shortcut anywhere. */
export function Palette() {
  const [query, setQuery] = createSignal('');
  const [at, setAt] = createSignal(0);
  let input: HTMLInputElement | undefined;

  const results = createMemo(() => (paletteOpen() ? search(paletteItems(), query()) : []));

  onMount(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target?.closest('input,textarea') || target?.isContentEditable;
      if (((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing)) {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    onCleanup(() => window.removeEventListener('keydown', onKey));
  });

  createEffect(
    on(paletteOpen, (open) => {
      if (!open) return;
      setQuery('');
      setAt(0);
      setTimeout(() => input?.focus(), 0);
    }),
  );
  createEffect(on(query, () => setAt(0)));

  const pick = (item: SearchItem | undefined) => {
    if (!item) return;
    setPaletteOpen(false);
    if (item.tabId != null) void activateTab(item.tabId);
    else void openUrl(item.url);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const n = results().length;
    if (e.key === 'Escape') setPaletteOpen(false);
    else if (e.key === 'ArrowDown' && n) (e.preventDefault(), setAt((at() + 1) % n));
    else if (e.key === 'ArrowUp' && n) (e.preventDefault(), setAt((at() - 1 + n) % n));
    else if (e.key === 'Enter') pick(results()[at()]);
  };

  return (
    <Show when={paletteOpen()}>
      <div class="palette-backdrop" onClick={() => setPaletteOpen(false)}>
        <div class="palette" role="dialog" aria-modal="true" aria-label="Quick search" onClick={(e) => e.stopPropagation()}>
          <input
            ref={input}
            class="palette-input"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={results().length ? `palette-opt-${at()}` : undefined}
            placeholder="Search tabs, favorites and saved links"
            value={query()}
            onInput={(e) => setQuery(e.currentTarget.value)}
            onKeyDown={onKeyDown}
          />
          <div id="palette-list" role="listbox" aria-label="Search results">
            <For each={results()} fallback={<div class="palette-empty">No matches</div>}>
              {(item, i) => (
                <div
                  id={`palette-opt-${i()}`}
                  role="option"
                  aria-selected={i() === at()}
                  class="palette-item"
                  classList={{ on: i() === at() }}
                  onMouseMove={() => setAt(i())}
                  onClick={() => pick(item)}
                >
                  <Show when={item.url} fallback={<Icon name="star" />}>
                    <img class="favicon" draggable={false} src={faviconUrl(item.url)} alt="" width="16" height="16" />
                  </Show>
                  <span class="title">{item.title || item.url}</span>
                  <span class="palette-kind">{KIND[item.kind]}</span>
                </div>
              )}
            </For>
          </div>
        </div>
      </div>
    </Show>
  );
}
