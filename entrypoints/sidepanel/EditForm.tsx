import { createSignal, onMount, Show } from 'solid-js';
import { setEditing, updateNode } from './state';
import type { TreeNode } from '@/lib/types';

/** Inline editor: title, plus the search query for live folders. */
export function EditForm(props: { node: TreeNode }) {
  const [title, setTitle] = createSignal(props.node.title);
  const [query, setQuery] = createSignal(props.node.query ?? '');
  let first!: HTMLInputElement;
  let cancelled = false;

  onMount(() => {
    first.focus();
    first.select();
  });

  const save = () => {
    if (cancelled) return;
    updateNode(props.node.id, { title: title(), query: query() });
    setEditing(null);
  };

  return (
    <form
      class="edit"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      onFocusOut={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) save();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          cancelled = true;
          setEditing(null);
        }
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <input ref={first} value={title()} maxLength={200} onInput={(e) => setTitle(e.currentTarget.value)} />
      <Show when={props.node.type === 'live'}>
        <input
          value={query()}
          maxLength={256}
          placeholder="GitHub search query"
          onInput={(e) => setQuery(e.currentTarget.value)}
        />
      </Show>
      <button type="submit" hidden />
    </form>
  );
}
