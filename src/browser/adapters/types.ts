// Where the plugin keeps collections. The local adapter (this browser) and the HTTP adapter (the server entry,
// COL-05) implement it; a host may pass its own.
import type { CollectionNode, NodeKind, SavedRequest, Workspace } from '../../shared/types';

export interface NewNode {
  workspaceId: string;
  parentId: string | null;
  kind: NodeKind;
  name: string;
  /** Default: after the last sibling. */
  position?: number;
  request?: SavedRequest;
}

export interface NodeChanges {
  name?: string;
  parentId?: string | null;
  position?: number;
  request?: SavedRequest;
}

export interface CollectionsAdapter {
  listWorkspaces(): Promise<Workspace[]>;
  listNodes(workspaceId: string): Promise<CollectionNode[]>;
  createNode(input: NewNode): Promise<CollectionNode>;
  /** Throws `ConflictError` when `version` is not the stored version. */
  updateNode(id: string, version: number, changes: NodeChanges): Promise<CollectionNode>;
  /** Removes the node and everything below it. Throws `ConflictError` when `version` is not the stored version. */
  removeNode(id: string, version: number): Promise<void>;
}

/** Someone else changed the node first. `current` is the stored node, or null when it was deleted. */
export class ConflictError extends Error {
  readonly current: CollectionNode | null;
  constructor(current: CollectionNode | null) {
    super(current ? `"${current.name}" was changed elsewhere.` : 'The item was deleted elsewhere.');
    this.name = 'ConflictError';
    this.current = current;
  }
}
