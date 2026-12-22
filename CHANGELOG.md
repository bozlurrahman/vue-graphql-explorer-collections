# Changelog

All notable changes to this package. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the package uses [Semantic Versioning](https://semver.org/). While the version is 0.x, a minor version may
contain breaking changes; they are listed under **Breaking**.

## [Unreleased]

### Added

- Import of HAR 1.2 files (COL-18): the API calls of a browser or proxy recording, one folder per host, repeated
  requests once. Page loads, CORS preflights, cookies, browser-set headers and responses are left out; literal
  credentials become placeholders.
- Import of Insomnia v5 exports (YAML, COL-18), with the same mapping as v4. After-response scripts that only store
  response values become post-response rules. `parseImportAsync(text)` reads them; the `yaml` package (new
  dependency) loads only when a YAML file is imported.

### Changed

- Insomnia import (v4 and v5): a request without its own auth takes its folder's auth, as in Insomnia.
- `parseImport` on an Insomnia v5 file now says to use `parseImportAsync` (before: "export as Insomnia v4").

## [0.2.0] - 2026-12-21

REST requests next to GraphQL requests: save, open, environments, post-response rules, import and export. Needs
`vue-graphql-explorer` 0.4 in the browser; upgrade the server part together with the browser part (no database
migration).

### Added

- REST requests in the data model (COL-12): a saved request is a GraphQL request (the shape from 0.1.x, unchanged)
  or a REST request (`type: 'http'`: method, URL, headers, body type, body, form rows, binary file name). File rows
  and binary bodies keep only the file name, never the content. All stores keep both kinds; no database migration.
- Server: `GET /info` answers `{ features: ['http'] }`. The handler validates REST requests (methods, body types,
  URL up to 8 KiB, at most 100 form rows) and removes literal credentials from the URL query, the headers and text
  form rows (placeholders stay).
- Import of REST requests from Postman (v2.0, v2.1) and Insomnia v4 (COL-16), through one pipeline for every vendor:
  method, URL (path variables, enabled query parameters), all body types, form rows, files by base name only,
  Bearer / API key (header or query) / Basic auth, and post-response scripts that read the body, a header or the
  status. The import dialog counts GraphQL and REST requests. A server without `http` gets "Import GraphQL requests
  only", with the REST requests listed as left out.
- Export format version 2 when a file holds a REST request; GraphQL-only exports stay version 1.
- Environments for REST requests (COL-14): `{{name}}` is filled in the URL, the headers, a text body (JSON, text,
  XML; raw text, so a placeholder may stand anywhere) and the key and value of enabled form rows. Unknown names stop
  the request as for GraphQL.
- Post-response rules for REST requests read `{ status, headers, body }`: `body.token`, `headers.x-request-id`
  (header names in any case), `status`. The dialog explains the REST paths in a REST tab.
- README: REST requests section (files, credentials, CORS, server version), `GET /info`, import of REST requests,
  export format version 2.
- Demo server: a REST API at `/api` (books, login with a token, `me`, upload for form-data and binary), CORS open
  with `x-request-id` exposed. The playgrounds proxy `/api`.

### Changed

- A Postman dynamic variable such as `{{$guid}}` in a request (GraphQL or REST) now stops the request with a message
  instead of being sent as written.
- Needs `vue-graphql-explorer` `^0.4.0` (peer range; was `^0.3.0`).
- Import: a literal credential (header, URL query parameter, text form field) is now replaced by a placeholder
  (`Bearer {{token}}`, `{{x_api_key}}`) with an empty secret variable in the imported environment, instead of being
  left out. Basic auth becomes `Basic {{basicAuth}}`.
- Import: requests that are not GraphQL are imported as REST requests instead of being skipped. Only unknown body
  types and methods, gRPC and WebSocket requests are skipped.
- REST tabs (COL-13): the plugin sets `rest: true`, so the explorer's REST tabs are on. A saved REST request opens
  in a REST tab; tree rows show its method. `Ctrl+S`, the save dialog, the unsaved dot and the conflict dialog work for REST tabs. Saving removes literal credentials from headers, URL query
  parameters and text form fields; the suggested name is the method and path without the query string. After
  opening a request with file rows or a binary body, a note asks for the files again. A REST save to a server
  without `http` is refused with a message to upgrade the server package.

## [0.1.0] - 2026-12-13

First release. Needs `vue-graphql-explorer` 0.3 (plugin API version 1).

### Added

- Project scaffold: Vue 2.7 and Vue 3 browser builds, Node server build, types, tests on both Vue versions, CI.
- Collections panel (needs `vue-graphql-explorer` 0.3, plugin API 1): a tree of collections, folders and saved
  requests with new, rename, duplicate, move, delete (with a confirmation) and search by name.
- Save with Ctrl+S or the Save button after the Execute button (while the Collections panel is open): a tab with a
  saved request is updated in place, any other tab opens the save dialog (name, target collection or folder, or a new
  collection). Credential headers are never saved; the dialog says so when it drops them.
- A dot on the tab title while the tab differs from its saved request.
- Opening a saved request focuses the tab that already holds it, or opens a new tab.
- Local storage adapter (`createCollectionsPlugin({ storage: 'local' })`) and the `CollectionsAdapter` interface
  for a host's own storage (`{ adapter }`).
- Server entry `vue-graphql-explorer-collections/server`: `createCollectionsHandler()` (options `store`,
  `authorize`, `basePath`, `maxBodyBytes`; JSON REST for workspaces, nodes and environments; `authorize` required;
  input and size checks; JSON-only writes; credential headers and secret values removed on the server too; never
  logs) and `createStore(url)` with the SQLite store (`sqlite:`, optional peer dependency `better-sqlite3`; `gx_`
  tables, migrations, refuses a newer schema). `CollectionStore` interface for other databases.
- Server storage in the browser: `createCollectionsPlugin({ url })` (HTTP adapter, sends the explorer's `headers`)
  and `createHttpAdapter`. A save over someone else's newer change asks: overwrite, load the saved version, or, when
  the request was deleted, save it as new.
- PostgreSQL (`postgres:`, `knex` + `pg`), MySQL/MariaDB (`mysql:` or `mariadb:`, `knex` + `mysql2`) and MongoDB
  (`mongodb:`, `mongodb`) stores for `createStore(url)`, all optional peer dependencies. A missing driver names the
  package to install.
- Demo server: the collections handler at `/collections`; the playgrounds use it. `GX_DATABASE_URL` picks the
  database.
- Environments: the Environment section of the Collections panel and an editor dialog (name, variables, secret flag).
  `{{name}}` in the variables and headers editors is replaced with the active environment's value before the request
  is sent; the query text is not touched. A name the environment does not define, a secret with no value in this
  browser, or a placeholder with no environment selected stops the request with a message instead of sending the
  placeholder.
- The Collections panel has two sections: "API" (the collections tree) above and "Environment" below. The
  Environment section lists the environments (click one to make it active, edit it, or add one with +). Like the
  explorer's Variables/Headers bar, its header bar resizes the section by dragging, collapses it when dragged to the
  bottom or with the chevron, and resets on a double click. Height and collapsed state are kept.
- Post-response rules: a toolbar button (while the Collections panel is open) sets, per tab, which values of a
  successful response go into the active environment, for example `token` from `data.login.token` after a login
  mutation. New variables are secret by default. The rules are saved with the request; the notice names the stored
  variables, never their values. Rules, not scripts: a shared request never runs someone else's code.
- Import: Postman collections (v2.1, v2.0) and environments, Insomnia v4 exports and this package's own export
  file, from the import button in the API section. A preview lists what will be added, the requests left out (not
  GraphQL) and anything else left out (credential headers, unsupported auth, scripts). Simple Postman post-response
  scripts become post-response rules. Credential-like variables become secret. Server: `POST /import` creates whole
  collections in one call per collection.
- Export: Export all (collections and environments) and Export per collection, to a versioned JSON file without
  secret values or credential headers. `parseImport`, `buildExport` and `exportFileName` are exported.
- Drag and drop in the collections tree: reorder items, move requests and folders into another collection or folder,
  reorder collections. A line or frame shows where the item goes; a closed folder opens while you hover over it;
  Escape cancels. Mouse and pen. Row menu: Move up and Move down, for the keyboard.
- Demo server: `login(name, password: "demo")` and `me` (needs `Authorization: Bearer <token>`), to try it.
- Secret environment values stay in this browser (the plugin's own storage); the adapter only gets the key.
- A credential header whose value is only a placeholder (`"Authorization": "Bearer {{token}}"`) is saved with the
  request, since it holds no secret. Credential headers with literal values are still dropped.
- Server entry from CommonJS hosts: a `default` export condition for `./server` (Node 20.19+ and 22.12+ `require()`
  ES modules) and `typesVersions` for TypeScript's `node10` resolution, so a NestJS server compiled to CommonJS can
  use it. `vue` and `vue-graphql-explorer` are optional peers, so a server-only install does not pull Vue in.

[Unreleased]: https://github.com/bozlurrahman/vue-graphql-explorer-collections/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/bozlurrahman/vue-graphql-explorer-collections/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/bozlurrahman/vue-graphql-explorer-collections/releases/tag/v0.1.0
