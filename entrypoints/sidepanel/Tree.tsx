import { createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { unwrap } from 'solid-js/store';
import { combine } from '@atlaskit/pragmatic-drag-and-drop/combine';
import { draggable, dropTargetForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import { childrenOf, isDescendant, normalizeUrl } from '@/lib/tree';
import type { LiveItem, TreeNode, Zone } from '@/lib/types';
import { EditForm } from './EditForm';
import { Icon } from './Icon';
import {
  activeUrl,
  addNestedFolder,
  askConfirm,
  askIcon,
  copyAllLinks,
  copyText,
  deleteNode,
  duplicateNodeById,
  editing,
  faviconUrl,
  folderToSpace,
  handleRowKeyDown,
  inSpace,
  live,
  moveNodeToSpace,
  moveToSpaceItems,
  openCtx,
  openUrl,
  pinNode,
  setEditing,
  setNodeIcon,
  spaces,
  store,
  toggleCollapsed,
} from './state';

function nodeMenu(e: MouseEvent, node: TreeNode) {
  const kids = () => store.nodes.filter((n) => n.parentId === node.id).length;
  const move = node.parentId === null ? moveToSpaceItems(node.spaceId, (to) => moveNodeToSpace(node.id, to)) : [];
  const del = {
    label: 'Delete',
    danger: true,
    run: () => {
      if (node.type !== 'folder' || kids() === 0) return deleteNode(node.id);
      void askConfirm(`Delete "${node.title}" and everything inside?`, 'Delete').then((ok) => ok && deleteNode(node.id));
    },
  };
  const icon = {
    label: 'Change icon...',
    run: () => void askIcon().then((v) => v !== null && setNodeIcon(node.id, v)),
  };
  if (node.type === 'link') {
    return openCtx(e, [
      { label: 'Open', run: () => node.url && void openUrl(node.url) },
      { label: 'Rename...', run: () => setEditing(node.id) },
      icon,
      { label: 'Duplicate', run: () => duplicateNodeById(node.id) },
      { label: 'Copy link', run: () => node.url && copyText(node.url) },
      { label: 'Add to favorites', run: () => pinNode(node.id) },
      ...move,
      { separator: true },
      del,
    ]);
  }
  if (node.type === 'folder') {
    return openCtx(e, [
      { label: 'Rename...', run: () => setEditing(node.id) },
      icon,
      { label: 'New nested folder', run: () => addNestedFolder(node.id) },
      { label: 'Duplicate', run: () => duplicateNodeById(node.id) },
      { label: 'Copy all links', run: () => void copyAllLinks(node.id) },
      ...(node.parentId === null && spaces().length < 12
        ? [{ label: 'Turn folder into space', run: () => folderToSpace(node.id) }]
        : []),
      ...move,
      { separator: true },
      del,
    ]);
  }
  return openCtx(e, [
    { label: 'Edit title and query...', run: () => setEditing(node.id) },
    icon,
    { label: 'Copy all links', run: () => void copyAllLinks(node.id) },
    ...move,
    { separator: true },
    del,
  ]);
}

function zoneFor(node: TreeNode, el: Element, clientY: number): Zone {
  const r = el.getBoundingClientRect();
  const ratio = (clientY - r.top) / r.height;
  if (node.type === 'folder') return ratio < 0.25 ? 'before' : ratio > 0.75 ? 'after' : 'inside';
  return ratio < 0.5 ? 'before' : 'after';
}

export function Level(props: { parentId: string | null; depth: number }) {
  const kids = () => childrenOf(store.nodes, props.parentId).filter((n) => props.parentId !== null || inSpace(n));
  return <For each={kids()}>{(node) => <Row node={node} depth={props.depth} />}</For>;
}

function Row(props: { node: TreeNode; depth: number }) {
  let el!: HTMLDivElement;
  const [zone, setZone] = createSignal<Zone | null>(null);

  onMount(() => {
    const dispose = combine(
      draggable({
        element: el,
        canDrag: () => editing() !== props.node.id,
        getInitialData: () => ({ id: props.node.id }),
      }),
      dropTargetForElements({
        element: el,
        canDrop: ({ source }) => {
          const id = source.data.id;
          if (typeof id === 'string') return !isDescendant(unwrap(store.nodes), props.node.id, id);
          return typeof source.data.tabUrl === 'string'; // an open tab being saved
        },
        getData: ({ input, element }) => ({
          id: props.node.id,
          zone: zoneFor(props.node, element, input.clientY),
        }),
        onDragEnter: ({ self }) => setZone(self.data.zone as Zone),
        onDrag: ({ self }) => setZone(self.data.zone as Zone),
        onDragLeave: () => setZone(null),
        onDrop: () => setZone(null),
      }),
    );
    onCleanup(dispose);
  });

  const isActive = () => props.node.type === 'link' && !!props.node.url && normalizeUrl(props.node.url) === activeUrl();
  const data = () => live()[props.node.id];

  const onClick = () => {
    if (editing() === props.node.id) return;
    if (props.node.type === 'link' && props.node.url) void openUrl(props.node.url);
    else toggleCollapsed(props.node.id);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (editing() === props.node.id) return;
    if (props.node.type !== 'link' && e.target === e.currentTarget) {
      if ((e.key === 'ArrowRight' && props.node.collapsed) || (e.key === 'ArrowLeft' && !props.node.collapsed)) {
        e.preventDefault();
        toggleCollapsed(props.node.id);
        return;
      }
    }
    handleRowKeyDown(e, onClick, (ev) => nodeMenu(ev, props.node));
  };

  return (
    <div class="node">
      <div
        ref={el}
        class="row"
        classList={{ active: isActive() }}
        role="treeitem"
        tabIndex={0}
        aria-expanded={props.node.type !== 'link' ? !props.node.collapsed : undefined}
        data-drop={zone() ?? ''}
        style={{ '--depth': props.depth }}
        onClick={onClick}
        onKeyDown={onKeyDown}
        onContextMenu={(e) => nodeMenu(e, props.node)}
      >
        <Show when={props.node.type !== 'link'} fallback={<span class="chev-space" />}>
          <Icon name="chevron" class={props.node.collapsed ? 'chev' : 'chev open'} />
        </Show>
        <Show
          when={props.node.type === 'link' && props.node.url}
          fallback={
            <Show when={props.node.icon} fallback={<Icon name={props.node.type === 'live' ? 'pr' : 'folder'} />}>
              <span class="emoji">{props.node.icon}</span>
            </Show>
          }
        >
          <img class="favicon" draggable={false} src={faviconUrl(props.node.url!)} alt="" width="16" height="16" />
        </Show>
        <Show when={editing() === props.node.id} fallback={<span class="title">{props.node.title}</span>}>
          <EditForm node={props.node} />
        </Show>
        <Show when={props.node.type === 'live' && data()}>
          <span class="count" classList={{ err: !!data()?.error }} title={data()?.error}>
            {data()?.error ? '!' : data()!.count}
          </span>
        </Show>
      </div>

      <Show when={props.node.type === 'folder' && !props.node.collapsed}>
        <Level parentId={props.node.id} depth={props.depth + 1} />
      </Show>

      <Show when={props.node.type === 'live' && !props.node.collapsed}>
        <Show when={data()?.error}>
          <div class="live-error" style={{ '--depth': props.depth + 1 }}>
            {data()!.error}
          </div>
        </Show>
        <For each={data()?.items ?? []}>{(item) => <LiveRow item={item} depth={props.depth + 1} />}</For>
      </Show>
    </div>
  );
}

function LiveRow(props: { item: LiveItem; depth: number }) {
  const active = () => normalizeUrl(props.item.url) === activeUrl();
  return (
    <div
      class="row live-item"
      classList={{ active: active() }}
      role="treeitem"
      tabIndex={0}
      style={{ '--depth': props.depth }}
      title={`${props.item.repo}#${props.item.number}`}
      onClick={() => void openUrl(props.item.url)}
      onKeyDown={(e) => handleRowKeyDown(e, () => void openUrl(props.item.url))}
    >
      <span class="chev-space" />
      <img class="favicon" draggable={false} src={faviconUrl(props.item.url)} alt="" width="16" height="16" />
      <span class="title">
        <span class="muted">#{props.item.number}</span> {props.item.title}
      </span>
    </div>
  );
}
