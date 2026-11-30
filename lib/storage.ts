import { storage } from 'wxt/utils/storage';
import { DEFAULT_SPACES, type Archived, type LiveMap, type Pin, type Space, type TreeNode } from './types';

export const treeItem = storage.defineItem<TreeNode[]>('local:tree', { fallback: [] });
export const liveItem = storage.defineItem<LiveMap>('local:live', { fallback: {} });
export const pinsItem = storage.defineItem<Pin[]>('local:pins', { fallback: [] });
export const spacesItem = storage.defineItem<Space[]>('local:spaces', { fallback: DEFAULT_SPACES });
export const activeSpaceItem = storage.defineItem<string>('local:activeSpace', { fallback: 'home' });
// Tab ids are only valid until the browser restarts, so this lives in session storage.
export const tabSpacesItem = storage.defineItem<Record<string, string>>('session:tabSpaces', { fallback: {} });
// Tracks which open tab id belongs to which saved Tree link or Favorite pin across in-tab navigation.
export const boundTabsItem = storage.defineItem<Record<string, string>>('session:boundTabs', { fallback: {} });
// Where each page lived (url -> space ids), so tabs return to their space after a browser restart.
export const urlSpacesItem = storage.defineItem<Record<string, string[]>>('local:urlSpaces', { fallback: {} });
// Set by the quick-search shortcut so the panel opens its palette.
export const paletteItem = storage.defineItem<number>('session:paletteAt', { fallback: 0 });
export const archiveItem = storage.defineItem<Archived[]>('local:archive', { fallback: [] });

type SessionMapItem = ReturnType<typeof storage.defineItem<Record<string, string>>>;

function makeMapUpdater(item: SessionMapItem) {
  let queue: Promise<unknown> = Promise.resolve();
  return (mutate: (map: Record<string, string>) => Record<string, string> | boolean | void): Promise<Record<string, string>> => {
    const run = queue.then(async () => {
      const current = { ...(await item.getValue()) };
      const result = mutate(current);
      if (result === false) return current;
      const next = typeof result === 'object' && result !== null ? result : current;
      await item.setValue(next);
      return next;
    });
    queue = run.catch(() => {});
    return run;
  };
}

/** Serializes read-modify-write updates on `session:tabSpaces` so concurrent tab events never clobber each other. */
export const updateTabSpaces = makeMapUpdater(tabSpacesItem);
/** Serializes read-modify-write updates on `session:boundTabs`. */
export const updateBoundTabs = makeMapUpdater(boundTabsItem);
