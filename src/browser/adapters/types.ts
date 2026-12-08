// Where the plugin keeps collections. The local adapter (this browser) and the HTTP adapter (the server entry,
// COL-05) implement it; a host may pass its own.
import type {
  CollectionNode,
  Environment,
  EnvironmentVariable,
  NodeKind,
  SavedRequest,
  Workspace,
} from '../../shared/types';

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

export interface NewEnvironment {
  workspaceId: string;
  name: string;
  /** Secret variables come with an empty value: their values stay in the browser. */
  variables: EnvironmentVariable[];
}

export interface EnvironmentChanges {
  name?: string;
  /** Replaces the whole list. Secret variables come with an empty value. */
  variables?: EnvironmentVariable[];
}

export interface CollectionsAdapter {
  listWorkspaces(): Promise<Workspace[]>;
  listNodes(workspaceId: string): Promise<CollectionNode[]>;
  createNode(input: NewNode): Promise<CollectionNode>;
  /** Throws `ConflictError` when `version` is not the stored version. */
  updateNode(id: string, version: number, changes: NodeChanges): Promise<CollectionNode>;
  /** Removes the node and everything below it. Throws `ConflictError` when `version` is not the stored version. */
  removeNode(id: string, version: number): Promise<void>;
  listEnvironments(workspaceId: string): Promise<Environment[]>;
  createEnvironment(input: NewEnvironment): Promise<Environment>;
  /** Throws `ConflictError` when `version` is not the stored version. */
  updateEnvironment(id: string, version: number, changes: EnvironmentChanges): Promise<Environment>;
  /** Throws `ConflictError` when `version` is not the stored version. */
  removeEnvironment(id: string, version: number): Promise<void>;
}

/** Someone else changed the item first. `current` is the stored item, or null when it was deleted. */
export class ConflictError extends Error {
  readonly current: CollectionNode | Environment | null;
  constructor(current: CollectionNode | Environment | null) {
    super(current ? `"${current.name}" was changed elsewhere.` : 'The item was deleted elsewhere.');
    this.name = 'ConflictError';
    this.current = current;
  }
}
