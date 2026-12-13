import { describe, expect, it } from 'vitest';
import { dropPlace, isSamePlace, positionAt, siblingsOf, zoneAt } from '../src/browser/drag';
import type { CollectionNode } from '../src/shared/types';

const node = (id: string, parentId: string | null, kind: CollectionNode['kind'], position: number): CollectionNode => ({
  id,
  workspaceId: 'w',
  parentId,
  kind,
  name: id,
  position,
  version: 1,
  updatedAt: '',
});

// A (collection): F (folder: r2), r1     B (collection): r3
const nodes = [
  node('A', null, 'collection', 0),
  node('B', null, 'collection', 1),
  node('F', 'A', 'folder', 0),
  node('r1', 'A', 'request', 1),
  node('r2', 'F', 'request', 0),
  node('r3', 'B', 'request', 0),
];

describe('drop rules', () => {
  it('picks zones: groups take drops inside, requests only before or after', () => {
    expect(zoneAt(0.1, nodes[0]!)).toBe('before');
    expect(zoneAt(0.5, nodes[0]!)).toBe('inside');
    expect(zoneAt(0.9, nodes[0]!)).toBe('after');
    expect(zoneAt(0.4, nodes[3]!)).toBe('before');
    expect(zoneAt(0.6, nodes[3]!)).toBe('after');
  });

  it('reorders and moves requests and folders inside collections', () => {
    expect(dropPlace(nodes, 'r1', 'F', 'before')).toEqual({ parentId: 'A', index: 0 });
    expect(dropPlace(nodes, 'r1', 'F', 'inside')).toEqual({ parentId: 'F', index: 1 });
    expect(dropPlace(nodes, 'r1', 'r3', 'after')).toEqual({ parentId: 'B', index: 1 });
    expect(dropPlace(nodes, 'F', 'B', 'inside')).toEqual({ parentId: 'B', index: 1 });
    expect(dropPlace(nodes, 'r3', 'r2', 'before')).toEqual({ parentId: 'F', index: 0 });
  });

  it('keeps collections at the top and everything else below them', () => {
    expect(dropPlace(nodes, 'B', 'A', 'before')).toEqual({ parentId: null, index: 0 });
    expect(dropPlace(nodes, 'B', 'A', 'inside')).toBeNull();
    expect(dropPlace(nodes, 'B', 'r1', 'after')).toBeNull();
    expect(dropPlace(nodes, 'r1', 'A', 'before')).toBeNull();
    expect(dropPlace(nodes, 'F', 'B', 'after')).toBeNull();
  });

  it('never drops into a request or into itself', () => {
    expect(dropPlace(nodes, 'r1', 'r2', 'inside')).toBeNull();
    expect(dropPlace(nodes, 'F', 'r2', 'before')).toBeNull();
    expect(dropPlace(nodes, 'A', 'A', 'before')).toBeNull();
    expect(dropPlace(nodes, 'A', 'F', 'before')).toBeNull();
  });

  it('knows a drop that changes nothing', () => {
    expect(isSamePlace(nodes, 'r1', { parentId: 'A', index: 1 })).toBe(true);
    expect(isSamePlace(nodes, 'r1', dropPlace(nodes, 'r1', 'F', 'after')!)).toBe(true);
    expect(isSamePlace(nodes, 'r1', { parentId: 'A', index: 0 })).toBe(false);
  });

  it('places halfway between neighbours, or asks for new numbers', () => {
    const list = siblingsOf(nodes, 'A');
    expect(positionAt(list, 0)).toBe(-1);
    expect(positionAt(list, 1)).toBe(0.5);
    expect(positionAt(list, 2)).toBe(2);
    expect(positionAt([], 0)).toBe(0);
    expect(positionAt([node('x', 'A', 'request', 1), node('y', 'A', 'request', 1 + 1e-9)], 1)).toBeNull();
  });
});
