// The storage interface every database driver implements, and the errors it throws. The handler checks input and
// permissions before it calls a store, so a store only stores: it trusts the shapes it gets.
import { randomBytes } from 'node:crypto';
import type {
  CollectionNode,
  Environment,
  EnvironmentChanges,
  NewEnvironment,
  NewNode,
  NodeChanges,
  Workspace,
} from '../shared/types';

export interface CollectionStore {
  listWorkspaces(): Promise<Workspace[]>;
  getWorkspace(id: string): Promise<Workspace | null>;
  createWorkspace(name: string): Promise<Workspace>;

  listNodes(workspaceId: string): Promise<CollectionNode[]>;
  getNode(id: string): Promise<CollectionNode | null>;
  /** `position` defaults to after the last sibling. */
  createNode(input: NewNode): Promise<CollectionNode>;
  /** Throws `StoreConflictError` when the node is gone or `version` is not the stored version. */
  updateNode(id: string, version: number, changes: NodeChanges): Promise<CollectionNode>;
  /** Removes the node and everything below it. Throws `StoreConflictError` like `updateNode`. */
  removeNode(id: string, version: number): Promise<void>;

  listEnvironments(workspaceId: string): Promise<Environment[]>;
  getEnvironment(id: string): Promise<Environment | null>;
  createEnvironment(input: NewEnvironment): Promise<Environment>;
  /** Throws `StoreConflictError` when the environment is gone or `version` is not the stored version. */
  updateEnvironment(id: string, version: number, changes: EnvironmentChanges): Promise<Environment>;
  removeEnvironment(id: string, version: number): Promise<void>;

  /** Closes the database connection. */
  close(): Promise<void>;
}

/** Someone else changed or deleted the item first. `current` is the stored item, or null when it is gone. */
export class StoreConflictError extends Error {
  readonly current: CollectionNode | Environment | null;
  constructor(current: CollectionNode | Environment | null) {
    super(current ? `"${current.name}" was changed elsewhere.` : 'The item was deleted elsewhere.');
    this.name = 'StoreConflictError';
    this.current = current;
  }
}

/** Name of the workspace every new database starts with. */
export const DEFAULT_WORKSPACE_NAME = 'Team collections';

/** UUID v7 (time-ordered), so ids sort by creation time in every database. */
export function newId(): string {
  const bytes = randomBytes(16);
  let ms = Date.now();
  for (let i = 5; i >= 0; i--) {
    bytes[i] = ms % 256;
    ms = Math.floor(ms / 256);
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
