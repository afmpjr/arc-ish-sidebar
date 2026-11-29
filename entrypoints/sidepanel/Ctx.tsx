import { createEffect, createSignal, For, on, onCleanup, onMount, Show } from 'solid-js';
import { Icon } from './Icon';
import { ctx, setCtx, type CtxItem } from './state';

/** The one context menu (tiles, tabs, groups, folders, spaces). Submenus expand inline: the panel is narrow. */
export function CtxMenu() {
  let el: HTMLDivElement | undefined;
  let prevFocus: HTMLElement | null = null;

  onMount(() => {
    const close = () => setCtx(null);
    const onKey = (e: KeyboardEvent) => {
      if (!ctx() || !el) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
        prevFocus?.focus();
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const items = [...el.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')];
        if (!items.length) return;
        const idx = items.indexOf(document.activeElement as HTMLButtonElement);
        const next = e.key === 'ArrowDown' ? (idx + 1) % items.length : (idx - 1 + items.length) % items.length;
        items[next]?.focus();
      }
    };
    window.addEventListener('click', close);
    window.addEventListener('blur', close);
    window.addEventListener('keydown', onKey);
    onCleanup(() => {
      window.removeEventListener('click', close);
      window.removeEventListener('blur', close);
      window.removeEventListener('keydown', onKey);
    });
  });

  // Keep the box inside the panel, also after a submenu grows it.
  const fit = () => {
    const c = ctx();
    if (!el || !c) return;
    const r = el.getBoundingClientRect();
    el.style.left = `${Math.max(4, Math.min(c.x, window.innerWidth - r.width - 4))}px`;
    // 6px below the cursor so the clicked row stays readable; flips above when it does not fit.
    const below = c.y + 6;
    const y = below + r.height + 4 <= window.innerHeight ? below : c.y - r.height - 6;
    el.style.top = `${Math.max(4, Math.min(y, window.innerHeight - r.height - 4))}px`;
  };
  createEffect(
    on(ctx, (c) => {
      if (c) prevFocus = document.activeElement as HTMLElement | null;
      queueMicrotask(() => {
        fit();
        if (c && el) el.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
      });
    }),
  );

  return (
    <Show when={ctx()}>
      <div ref={el} class="menu" role="menu" onClick={(e) => e.stopPropagation()}>
        <Items items={ctx()!.items} onGrow={() => queueMicrotask(fit)} />
      </div>
    </Show>
  );
}

function Items(props: { items: CtxItem[]; onGrow: () => void }) {
  const [open, setOpen] = createSignal<number | null>(null);
  return (
    <For each={props.items}>
      {(item, i) => {
        if (item.separator) return <div class="menu-sep" role="separator" />;
        if (item.heading) return <div class="menu-head" role="presentation">{item.label}</div>;
        return (
          <>
            <button
              role="menuitem"
              aria-expanded={item.submenu ? open() === i() : undefined}
              classList={{ danger: item.danger, open: open() === i() }}
              disabled={item.disabled}
              onClick={() => {
                if (item.submenu) {
                  setOpen(open() === i() ? null : i());
                  props.onGrow();
                  return;
                }
                setCtx(null);
                item.run?.();
              }}
            >
              <span>{item.label}</span>
              <Show when={item.submenu}>
                <Icon name="chevron" class={open() === i() ? 'chev open' : 'chev'} />
              </Show>
            </button>
            <Show when={item.submenu && open() === i()}>
              <div class="menu-sub">
                <Items items={item.submenu!} onGrow={props.onGrow} />
              </div>
            </Show>
          </>
        );
      }}
    </For>
  );
}
