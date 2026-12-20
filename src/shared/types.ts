// Data model shared by the browser entry, the server entry and every store (docs/PLAN.md, "Data model").
// Types only: this file must stay free of runtime code, Vue and Node APIs. Published as
// `vue-graphql-explorer-collections/types`.

/** Unit of sharing and of permission checks. 1.0 has shared workspaces only (no per-user collections). */
export interface Workspace {
  id: string;
  name: string;
}

export type NodeKind = 'collection' | 'folder' | 'request';

/**
 * Post-response rule: after a response, the value at `path` in the result (`data.login.token`,
 * `data.items[0].id`) is stored in the active environment as `variable`. Rules, not scripts: a saved request shared
 * with a team never runs someone else's code in your browser.
 */
export interface ResponseCapture {
  variable: string;
  path: string;
  /** Used when the variable does not exist yet: a new secret variable keeps its value only in this browser. */
  secret: boolean;
}

/**
 * A saved GraphQL request. Credential headers are removed before every save. The shape from `0.1.x`: rows saved
 * then have no `type` and stay valid.
 */
export interface GraphqlRequest {
  type?: 'graphql';
  query: string;
  variables: string;
  headers: string;
  operationName: string | null;
  description: string;
  /** Post-response rules. Absent when there are none. */
  captures?: ResponseCapture[];
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';

/** How the body of a REST request is sent. `none`: no body. */
export type HttpBodyType = 'none' | 'json' | 'text' | 'xml' | 'form-data' | 'x-www-form-urlencoded' | 'binary';

/**
 * A row of a `form-data` or `x-www-form-urlencoded` body. A `file` row holds the file's name in `value`, never its
 * content: the user picks the file again after opening the request.
 */
export interface FormField {
  key: string;
  value: string;
  type: 'text' | 'file';
  enabled: boolean;
}

/**
 * A saved REST (plain HTTP) request (COL-12). Credential headers, and credential-like URL query parameters and
 * text form fields with a literal value, are removed before every save.
 */
export interface HttpRequest {
  type: 'http';
  method: HttpMethod;
  /** May hold `{{name}}` placeholders (`{{baseUrl}}/books?id={{id}}`). */
  url: string;
  /** Header editor text (a JSON object), as for GraphQL. */
  headers: string;
  bodyType: HttpBodyType;
  /** Editor text for `json`, `text` and `xml`; empty for the other body types. */
  body: string;
  /** Rows for `form-data` and `x-www-form-urlencoded`; empty for the other body types. */
  formFields: FormField[];
  /** For `binary`: the file's name, without its content or path. Empty otherwise. */
  fileName: string;
  description: string;
  /** Post-response rules; for REST they read `{ status, headers, body }`. Absent when there are none. */
  captures?: ResponseCapture[];
}

/** What a saved request holds: a GraphQL request (no `type`, or `'graphql'`) or a REST request (`'http'`). */
export type SavedRequest = GraphqlRequest | HttpRequest;

/**
 * One entry of the tree. Collections sit at the top (`parentId: null`), folders and requests below.
 * A move changes only `parentId` and `position`.
 */
export interface CollectionNode {
  id: string;
  workspaceId: string;
  parentId: string | null;
  kind: NodeKind;
  name: string;
  /** Order among siblings, ascending. */
  position: number;
  /** Increased by the store on every save; a save with an older version gets `409 Conflict`. */
  version: number;
  /** ISO 8601. */
  updatedAt: string;
  /** Only when `kind` is `'request'`. */
  request?: SavedRequest;
}

export interface EnvironmentVariable {
  key: string;
  /** Empty on the server when `secret` is true: secret values stay in the browser. */
  value: string;
  secret: boolean;
}

export interface Environment {
  id: string;
  workspaceId: string;
  name: string;
  variables: EnvironmentVariable[];
  version: number;
}

// Inputs of the adapter and store methods.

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

// Import and export (COL-07). A tree without ids, versions or workspace, so it moves between workspaces, adapters
// and databases.

/** A collection, folder or request with everything below it. */
export interface PortableNode {
  kind: NodeKind;
  name: string;
  /** Only when `kind` is `'request'`. */
  request?: SavedRequest;
  /** Only when `kind` is not `'request'`. In order. */
  children?: PortableNode[];
}

export interface PortableEnvironment {
  name: string;
  /** In an export file, secret variables have an empty value. */
  variables: EnvironmentVariable[];
}

/**
 * This package's own export file (`*.collections.json`). Versioned: `version` grows only on a breaking change.
 * Version 2 when the file holds a REST request, so an older plugin refuses it instead of losing requests.
 */
export interface CollectionsExport {
  format: 'vue-graphql-explorer-collections';
  version: 1 | 2;
  /** ISO 8601. */
  exportedAt: string;
  collections: PortableNode[];
  environments: PortableEnvironment[];
}
