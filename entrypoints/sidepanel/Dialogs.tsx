import { createEffect, createSignal, For, on, onCleanup, onMount, Show } from 'solid-js';
import { dialog, type DialogState } from './state';

// Code points, so this file stays ASCII.
const EMOJI = [
  0x1f4c1, 0x2b50, 0x1f680, 0x1f4bc, 0x1f3e0, 0x1f4da, 0x1f4a1, 0x1f527, 0x1f4e7, 0x1f4c5, 0x1f4b0, 0x1f3af,
  0x1f525, 0x1f331, 0x1f3a8, 0x1f3b5, 0x1f3ae, 0x1f6d2, 0x2708, 0x1f9ea, 0x1f4ca, 0x1f512, 0x1f4ac, 0x1f465,
  0x1f9e0, 0x1f916, 0x1f4bb, 0x1f4f1, 0x1f30d, 0x2705, 0x2764, 0x1f4f0, 0x1f3e2, 0x1f6e0, 0x1f4dd, 0x1f4cc,
].map((c) => String.fromCodePoint(c));

/** One modal at a time: text prompt, confirmation or emoji picker. */
export function Dialogs() {
  let box: HTMLDivElement | undefined;
  let prevFocus: HTMLElement | null = null;

  createEffect(
    on(dialog, (d) => {
      if (d) prevFocus = document.activeElement as HTMLElement | null;
      else if (prevFocus) {
        queueMicrotask(() => prevFocus?.focus());
        prevFocus = null;
      }
    }),
  );

  onMount(() => {
    const onKey = (e: KeyboardEvent) => {
      const d = dialog();
      if (!d) return;
      if (e.key === 'Escape') {
        d.done(null);
        return;
      }
      if (e.key === 'Tab' && box) {
        const focusables = [...box.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)')];
        if (!focusables.length) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    onCleanup(() => window.removeEventListener('keydown', onKey));
  });

  return (
    <Show when={dialog()}>
      {(d) => (
        <div class="dialog-backdrop" onClick={() => d().done(null)}>
          <div ref={box} class="dialog" role="dialog" aria-modal="true" aria-label={d().title} onClick={(e) => e.stopPropagation()}>
            <div class="dialog-title">{d().title}</div>
            <Show when={d().kind === 'text'}>
              <TextBody d={d()} />
            </Show>
            <Show when={d().kind === 'confirm'}>
              <div class="dialog-buttons">
                <button onClick={() => d().done(false)}>Cancel</button>
                <button class="primary" classList={{ danger: d().danger }} ref={(el) => setTimeout(() => el.focus(), 0)} onClick={() => d().done(true)}>
                  {d().okLabel ?? 'OK'}
                </button>
              </div>
            </Show>
            <Show when={d().kind === 'icon'}>
              <IconBody d={d()} />
            </Show>
          </div>
        </div>
      )}
    </Show>
  );
}

function TextBody(props: { d: DialogState }) {
  const [value, setValue] = createSignal(props.d.value ?? '');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        props.d.done(value());
      }}
    >
      <input
        class="dialog-input"
        value={value()}
        maxLength={200}
        ref={(el) => setTimeout(() => (el.focus(), el.select()), 0)}
        onInput={(e) => setValue(e.currentTarget.value)}
      />
      <div class="dialog-buttons">
        <button type="button" onClick={() => props.d.done(null)}>
          Cancel
        </button>
        <button type="submit" class="primary">
          {props.d.okLabel ?? 'Save'}
        </button>
      </div>
    </form>
  );
}

function IconBody(props: { d: DialogState }) {
  return (
    <>
      <div class="emoji-grid">
        <For each={EMOJI}>
          {(e) => (
            <button class="emoji-pick" onClick={() => props.d.done(e)}>
              {e}
            </button>
          )}
        </For>
      </div>
      <form
        class="dialog-row"
        onSubmit={(ev) => {
          ev.preventDefault();
          const v = (ev.currentTarget.elements.namedItem('custom') as HTMLInputElement).value.trim();
          if (v) props.d.done(v);
        }}
      >
        <input class="dialog-input" name="custom" placeholder="Paste any emoji" maxLength={16} />
        <button type="submit">Use</button>
      </form>
      <div class="dialog-buttons">
        <button onClick={() => props.d.done('')}>Default icon</button>
        <button onClick={() => props.d.done(null)}>Cancel</button>
      </div>
    </>
  );
}
