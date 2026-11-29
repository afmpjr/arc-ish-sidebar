import { createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { Icon } from './Icon';
import { archived, clearArchive, faviconUrl, reopenArchived } from './state';

/** Archive: tabs put away with Archive / Clear. Click one to reopen it. */
export function ArchiveButton() {
  const [open, setOpen] = createSignal(false);
  onMount(() => {
    const close = () => setOpen(false);
    window.addEventListener('click', close);
    window.addEventListener('blur', close);
    onCleanup(() => {
      window.removeEventListener('click', close);
      window.removeEventListener('blur', close);
    });
  });
  return (
    <>
      <button
        class="icon-btn"
        aria-label="Archive"
        title="Archive"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(!open());
        }}
      >
        <Icon name="archive" />
      </button>
      <Show when={open()}>
        <div class="downloads-pop archive-pop" onClick={(e) => e.stopPropagation()}>
          <For each={archived()} fallback={<div class="dl-empty">Nothing archived</div>}>
            {(a) => (
              <button
                class="dl-row"
                title={a.url}
                onClick={() => {
                  void reopenArchived(a.id);
                  setOpen(false);
                }}
              >
                <img class="favicon" draggable={false} src={faviconUrl(a.url)} alt="" width="16" height="16" />
                <span class="dl-text">
                  <span class="dl-name">{a.title}</span>
                </span>
              </button>
            )}
          </For>
          <Show when={archived().length > 0}>
            <button class="dl-all" onClick={() => void clearArchive()}>
              Clear archive
            </button>
          </Show>
        </div>
      </Show>
    </>
  );
}
