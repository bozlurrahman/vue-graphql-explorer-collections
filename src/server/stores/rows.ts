// Row shapes of the SQL stores (SQLite, PostgreSQL, MySQL/MariaDB) and their mapping to the data model. JSON
// columns are stored as text.
import type { CollectionNode, Environment, SavedRequest } from '../../shared/types';

export interface NodeRow {
  id: string;
  workspace_id: string;
  parent_id: string | null;
  kind: CollectionNode['kind'];
  name: string;
  position: number;
  version: number;
  updated_at: string;
  request: string | null;
}

export interface EnvironmentRow {
  id: string;
  workspace_id: string;
  name: string;
  variables: string;
  version: number;
}

export const toNode = (row: NodeRow): CollectionNode => ({
  id: row.id,
  workspaceId: row.workspace_id,
  parentId: row.parent_id,
  kind: row.kind,
  name: row.name,
  position: Number(row.position),
  version: Number(row.version),
  updatedAt: row.updated_at,
  ...(row.kind === 'request' && row.request ? { request: JSON.parse(row.request) as SavedRequest } : {}),
});

export const toEnvironment = (row: EnvironmentRow): Environment => ({
  id: row.id,
  workspaceId: row.workspace_id,
  name: row.name,
  variables: JSON.parse(row.variables),
  version: Number(row.version),
});
