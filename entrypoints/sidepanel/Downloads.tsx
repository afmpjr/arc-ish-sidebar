import { createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { Icon } from './Icon';

interface Item {
  id: number;
  name: string;
  when: string;
  state: string;
  exists: boolean;
  icon: string;
}

const LIMIT = 6;
const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
const ago = (iso: string) => {
  const mins = Math.round((new Date(iso).getTime() - Date.now()) / 60000);
  if (Math.abs(mins) < 60) return rtf.format(mins, 'minute');
  const hours = Math.round(mins / 60);
  return Math.abs(hours) < 24 ? rtf.format(hours, 'hour') : rtf.format(Math.round(hours / 24), 'day');
};

async function load(): Promise<Item[]> {
  const found = await browser.downloads.search({ orderBy: ['-startTime'], limit: LIMIT });
  return Promise.all(
    found.map(async (d) => ({
      id: d.id,
      name: d.filename.split(/[\\/]/).pop() || d.url,
      when: ago(d.startTime),
      state: d.state,
      exists: d.exists,
      icon: (await browser.downloads.getFileIcon(d.id, { size: 32 }).catch(() => undefined)) ?? '',
    })),
  );
}

/** Arc-style downloads button: recent files, click opens one. */
export function DownloadsButton() {
  const [open, setOpen] = createSignal(false);
  const [items, setItems] = createSignal<Item[]>([]);
  const [busy, setBusy] = createSignal(0);

  const refresh = async () => {
    setItems(await load());
    setBusy((await browser.downloads.search({ state: 'in_progress' })).length);
  };

  onMount(() => {
    void refresh();
    browser.downloads.onCreated.addListener(refresh);
    browser.downloads.onChanged.addListener(refresh);
    const close = () => setOpen(false);
    window.addEventListener('click', close);
    window.addEventListener('blur', close);
    onCleanup(() => {
      browser.downloads.onCreated.removeListener(refresh);
      browser.downloads.onChanged.removeListener(refresh);
      window.removeEventListener('click', close);
      window.removeEventListener('blur', close);
    });
  });

  return (
    <>
      <button
        class="icon-btn"
        classList={{ busy: busy() > 0 }}
        aria-label="Downloads"
        title="Downloads"
        onClick={(e) => {
          e.stopPropagation();
          if (!open()) void refresh();
          setOpen(!open());
        }}
      >
        <Icon name="download" />
      </button>
      <Show when={open()}>
        <div class="downloads-pop" onClick={(e) => e.stopPropagation()}>
          <For each={items()} fallback={<div class="dl-empty">No downloads yet</div>}>
            {(d) => (
              <button
                class="dl-row"
                disabled={!d.exists}
                onClick={() => {
                  void (d.exists ? browser.downloads.open(d.id) : undefined);
                  setOpen(false);
                }}
              >
                <Show when={d.icon} fallback={<span class="dl-icon" />}>
                  <img class="dl-icon" src={d.icon} alt="" width="32" height="32" />
                </Show>
                <span class="dl-text">
                  <span class="dl-name">{d.name}</span>
                  <span class="dl-when">
                    {d.state === 'in_progress' ? 'Downloading...' : d.state === 'interrupted' ? 'Failed' : d.exists ? d.when : 'Deleted'}
                  </span>
                </span>
              </button>
            )}
          </For>
          <button class="dl-all" onClick={() => void browser.tabs.create({ url: 'chrome://downloads' })}>
            Show all downloads
          </button>
        </div>
      </Show>
    </>
  );
}
