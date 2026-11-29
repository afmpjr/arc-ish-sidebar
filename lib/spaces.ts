import type { Space } from './types';

/** Id of the space `dir` steps away from `activeId`, wrapping around. Unknown active id counts as the first. */
export function stepSpace(spaces: Space[], activeId: string, dir: 1 | -1): string {
  const at = Math.max(0, spaces.findIndex((s) => s.id === activeId));
  return spaces[(at + dir + spaces.length) % spaces.length]!.id;
}
