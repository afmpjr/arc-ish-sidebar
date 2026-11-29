import { Show } from 'solid-js';
import { SPACE_COLORS, SPACE_COLOR_NAMES, type Space } from '@/lib/types';
import { Icon } from './Icon';
import {
  activeSpace,
  askConfirm,
  askIcon,
  clearTabs,
  clearable,
  deleteSpace,
  openCtx,
  renameSpace,
  setRenamingSpace,
  setSpaceColor,
  setSpaceIcon,
  spaces,
} from './state';

/** Menu of a space: used by the title row "..." button and by right click on the switcher. */
export function spaceMenu(e: MouseEvent, sp: Space) {
  openCtx(e, [
    { label: 'Rename...', run: () => setRenamingSpace(sp.id) },
    { label: 'Change icon...', run: () => void askIcon().then((v) => v !== null && setSpaceIcon(sp.id, v)) },
    {
      label: 'Edit theme color',
      submenu: SPACE_COLORS.map((c, i) => ({ label: `${c === sp.color ? '* ' : ''}${SPACE_COLOR_NAMES[i]}`, run: () => setSpaceColor(sp.id, c) })),
    },
    { separator: true },
    ...(spaces().length > 1
      ? [
          {
            label: 'Delete space',
            danger: true,
            run: () => void askConfirm(`Delete "${sp.name}" with its folders, favorites and saved links?`, 'Delete').then((ok) => ok && deleteSpace(sp.id)),
          },
        ]
      : []),
  ]);
}

export const spaceGlyph = (sp: Space) => sp.icon ?? '';

/** Arc's space title row: icon, name, and a "..." menu. */
export function SpaceHeader() {
  return (
    <div class="space-head" style={{ '--c': activeSpace().color }}>
      <Show when={activeSpace().icon} fallback={<span class="space-dot" />}>
        <span class="emoji">{activeSpace().icon}</span>
      </Show>
      <span class="space-title">{activeSpace().name}</span>
      <button
        class="icon-btn"
        aria-label="Space menu"
        title="Space menu"
        onClick={(e) => {
          e.stopPropagation();
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          spaceMenu(new MouseEvent('contextmenu', { clientX: r.left, clientY: r.bottom }), activeSpace());
        }}
      >
        <Icon name="more" />
      </button>
    </div>
  );
}
