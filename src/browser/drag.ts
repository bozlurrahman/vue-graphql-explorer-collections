// Tree rules for moving an item (drag and drop, COL-08, and Move up / Move down in the row menu). No DOM: the panel
// finds the row under the pointer, these functions decide what a drop there means.
import type { CollectionNode } from '../shared/types';

/** Where a drop lands relative to the row under the pointer. */
export type DropZone = 'before' | 'after' | 'inside';

/** The resulting place: parent and index among the parent's children (without the moved item). */
export interface DropPlace {
  parentId: string | null;
  index: number;
}

const byPosition = (a: CollectionNode, b: CollectionNode) => a.position - b.position || a.name.localeCompare(b.name);

/** Children of `parentId` in order, without `exceptId`. */
export function siblingsOf(nodes: CollectionNode[], parentId: string | null, exceptId?: string): CollectionNode[] {
  return nodes.filter(n => n.parentId === parentId && n.id !== exceptId).sort(byPosition);
}

/**
 * Zone for a pointer at `offset` (0 at the row's top, 1 at its bottom). Collections and folders take drops inside
 * in their middle half; requests only before or after.
 */
export function zoneAt(offset: number, target: CollectionNode): DropZone {
  if (target.kind === 'request') return offset < 0.5 ? 'before' : 'after';
  if (offset < 0.25) return 'before';
  if (offset > 0.75) return 'after';
  return 'inside';
}

/**
 * The place a drop of `dragId` on `targetId` in `zone` means, or null when the tree does not allow it: collections
 * stay at the top, folders and requests stay inside a collection, nothing goes into a request or into itself.
 */
export function dropPlace(nodes: CollectionNode[], dragId: string, targetId: string, zone: DropZone): DropPlace | null {
  const byId = new Map(nodes.map(n => [n.id, n]));
  const drag = byId.get(dragId);
  const target = byId.get(targetId);
  if (!drag || !target || drag.id === target.id) return null;
  // Not into itself or anything below it.
  for (let at: CollectionNode | undefined = target; at; at = at.parentId ? byId.get(at.parentId) : undefined) {
    if (at.id === drag.id) return null;
  }
  const parentId = zone === 'inside' ? target.id : target.parentId;
  if (zone === 'inside' && target.kind === 'request') return null;
  if (drag.kind === 'collection' ? parentId !== null : parentId === null) return null;
  const siblings = siblingsOf(nodes, parentId, drag.id);
  if (zone === 'inside') return { parentId, index: siblings.length };
  const at = siblings.findIndex(n => n.id === target.id);
  return { parentId, index: zone === 'before' ? at : at + 1 };
}

/** True when `place` is where the item already is. */
export function isSamePlace(nodes: CollectionNode[], dragId: string, place: DropPlace): boolean {
  const drag = nodes.find(n => n.id === dragId);
  if (!drag || drag.parentId !== place.parentId) return false;
  return siblingsOf(nodes, place.parentId).findIndex(n => n.id === dragId) === place.index;
}

/** Smallest gap between positions before the siblings are numbered again. */
const MIN_GAP = 1e-6;

/**
 * Position for an item put at `index` among `siblings` (in order, without the item): halfway between its new
 * neighbours. Null when the gap is too small; then the caller numbers the siblings again.
 */
export function positionAt(siblings: CollectionNode[], index: number): number | null {
  const before = siblings[index - 1];
  const after = siblings[index];
  if (!before && !after) return 0;
  if (!before) return after!.position - 1;
  if (!after) return before.position + 1;
  const gap = after.position - before.position;
  return gap > MIN_GAP ? before.position + gap / 2 : null;
}
