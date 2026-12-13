# Changelog

All notable changes to this package. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the package uses [Semantic Versioning](https://semver.org/). While the version is 0.x, a minor version may
contain breaking changes; they are listed under **Breaking**.

## [Unreleased]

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

[Unreleased]: https://github.com/bozlurrahman/vue-graphql-explorer-collections/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/bozlurrahman/vue-graphql-explorer-collections/releases/tag/v0.1.0
