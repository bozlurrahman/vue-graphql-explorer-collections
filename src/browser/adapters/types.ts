// Where the plugin keeps collections. The local adapter (this browser) and the HTTP adapter (the server entry,
// COL-05) implement it; a host may pass its own. The server's `CollectionStore` has the same shape plus getters.
import type {
  CollectionNode,
  Environment,
  EnvironmentChanges,
  NewEnvironment,
  NewNode,
  NodeChanges,
  PortableNode,
  Workspace,
} from '../../shared/types';

export type { EnvironmentChanges, NewEnvironment, NewNode, NodeChanges };

export interface CollectionsAdapter {
  listWorkspaces(): Promise<Workspace[]>;
  listNodes(workspaceId: string): Promise<CollectionNode[]>;
  createNode(input: NewNode): Promise<CollectionNode>;
  /** Throws `ConflictError` when `version` is not the stored version. */
  updateNode(id: string, version: number, changes: NodeChanges): Promise<CollectionNode>;
  /** Removes the node and everything below it. Throws `ConflictError` when `version` is not the stored version. */
  removeNode(id: string, version: number): Promise<void>;
  /**
   * Optional: creates whole collections (import) in fewer calls. Returns every created node. Without it the plugin
   * calls `createNode` for each item.
   */
  importNodes?(workspaceId: string, collections: PortableNode[]): Promise<CollectionNode[]>;
  /**
   * Optional: what this storage holds (`'http'`: REST requests, COL-12). Without it the plugin assumes every
   * feature, as for the local adapter. The HTTP adapter asks the server (`GET /info`).
   */
  features?(): Promise<string[]>;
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
