export type NodeType = 'folder' | 'link' | 'live';

export interface TreeNode {
  id: string;
  parentId: string | null;
  type: NodeType;
  title: string;
  url?: string; // link only
  query?: string; // live only: GitHub issue/PR search query
  collapsed?: boolean;
  spaceId?: string; // root nodes only; missing = first space
  icon?: string; // emoji replacing the default icon
}

export interface LiveItem {
  title: string;
  url: string;
  repo: string;
  number: number;
}

export interface LiveData {
  count: number;
  items: LiveItem[];
  updatedAt: number;
  error?: string;
}

export type LiveMap = Record<string, LiveData>;

export type Zone = 'before' | 'after' | 'inside';

export const MAX_TITLE = 200;
export const MAX_QUERY = 256;
export const DEFAULT_QUERY = 'is:pr is:open author:@me archived:false';

export interface Pin {
  id: string;
  title: string;
  url: string;
  spaceId?: string;
  icon?: string;
}

export const MAX_PINS = 24;

export interface Space {
  id: string;
  name: string;
  color: string; // one of SPACE_COLORS
  icon?: string;
}

export const SPACE_COLORS = ['#6c9bff', '#d9b84a', '#4fb286', '#e0707a', '#a77bdc', '#e08a4a'];
export const MAX_SPACES = 12;
export const DEFAULT_SPACES: Space[] = [{ id: 'home', name: 'Home', color: SPACE_COLORS[0]! }];

export const SPACE_COLOR_NAMES = ['Blue', 'Gold', 'Green', 'Red', 'Purple', 'Orange'];
export const MAX_ICON = 16;
export const MAX_ARCHIVE = 100;

/** A tab put away with Archive / Clear; reopening it removes it from the list. */
export interface Archived {
  id: string;
  title: string;
  url: string;
  at: number;
}
