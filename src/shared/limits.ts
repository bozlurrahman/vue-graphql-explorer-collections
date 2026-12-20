// Size limits for stored data. The server rejects input over them (`src/server/validate.ts`); the importers skip
// requests over them, so an import does not fail half way on the server. No DOM, no Vue.
export const LIMITS = {
  name: 200,
  query: 256 * 1024,
  variables: 64 * 1024,
  headers: 16 * 1024,
  description: 16 * 1024,
  captures: 50,
  path: 500,
  environmentVariables: 500,
  value: 64 * 1024,
  /** REST request URL. */
  url: 8 * 1024,
  /** Rows of a `form-data` or `x-www-form-urlencoded` body. */
  formFields: 100,
  /** Key of a form row. */
  formKey: 500,
  /** Items (collections, folders, requests) in one import. */
  importNodes: 5000,
  /** Folder levels below a collection in one import. */
  importDepth: 20,
};

/** Names a placeholder can use (`{{name}}`). */
export const VARIABLE_NAME = /^[A-Za-z0-9_.-]{1,100}$/;
