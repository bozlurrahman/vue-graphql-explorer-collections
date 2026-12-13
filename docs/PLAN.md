# Plan: vue-graphql-explorer-collections 1.0 (COL-01 to COL-10)

This plan moved here from `vue-graphql-explorer/docs/PLAN.md` (EXP-17) on 2026-12-07. That plan keeps one line for
EXP-17 that points here. It still owns EXP-16 (the public plugin API this package is built on).

## Background

[`vue-graphql-explorer`](https://github.com/bozlurrahman/vue-graphql-explorer) is a GraphiQL-style GraphQL explorer
component for Vue 2.7 and Vue 3. Users asked for saved requests, like Postman: collections, folders, environments and
import of Postman and Insomnia exports, stored in a database the whole team shares.

On 2026-12-06 the owner chose to build this as a **plugin**, not as a built-in feature. The explorer gets a public
plugin API first (EXP-16 in the core repository, release `0.3.0`). This package is a plugin built only on that API.
It has two parts:

- a browser part (the panel, save, environments, import), for Vue 2.7 and Vue 3;
- an optional Node server part (a request handler and database drivers), so a team shares one set of collections.

## Decisions

- 2026-12-06: collections come as a plugin on the public plugin API (core EXP-16), not as a built-in feature.
- 2026-12-07: the plugin has its own git repository at `/var/www/html/bysl/vue-graphql-explorer-collections`, a
  sibling of `vue-graphql-explorer`, not a `plugins/collections/` folder in the core repository. Reasons: its own
  release cycle and changelog, server dependencies (database drivers, service containers in CI) stay out of the core
  repository, and it proves that a third party can write a plugin with only the published API.
- 2026-12-07: npm name `vue-graphql-explorer-collections` (unscoped; free on the registry on 2026-12-07), published
  by the npm account `bozlur`, like the core package.
- 2026-12-07: GitHub `bozlurrahman/vue-graphql-explorer-collections` (personal account) created by the owner.
  Remote `git@github-intelli:bozlurrahman/vue-graphql-explorer-collections.git` (SSH host alias `github-intelli`).
- 2026-12-07, owner's answers to the open questions:
  - Shared workspaces only at first. No per-user private collections in 1.0; `authorize` decides who sees which
    workspace.
  - Drag and drop is in 1.0 (COL-08 is a 1.0 step).
  - The core README lists this package as the official example plugin (core EXP-16 docs, COL-10).
- 2026-12-07: COL-01 scaffolds without the core package. `vue-graphql-explorer` 0.3.0-beta.1 (with the
  `/plugin` entry) is not on npm yet, so the peer dependency and the first import of `vue-graphql-explorer/plugin`
  come with COL-03. COL-02 can use the published core `0.2.x` to show the explorer without the plugin.

## Relation to the core repository

- The plugin uses only the public entry `vue-graphql-explorer/plugin` (plugin API version 1). It never imports
  core internals (`src/...`, stores). If the plugin needs something the API does not give, the fix is a core issue
  and a new core release, not a workaround here.
- `vue-graphql-explorer` is a **peer dependency** (`^0.3.0`) and a dev dependency (the same range) for tests and the
  playgrounds. It is never a regular dependency, so a host never gets two copies of the explorer.
- Local development against an unreleased core: `npm link ../vue-graphql-explorer`, or a `file:` path, only on the
  developer's machine. Never committed (the same rule as in intelli-app-operations `docs/CODING-STANDARDS.md`). CI
  always installs the core from npm.
- Before core `0.3.0` is final, the core publishes prereleases (`0.3.0-beta.N`, npm dist-tag `next`, from its CI
  with provenance). This repository depends on `^0.3.0-beta.1` until `0.3.0` is out, then on `^0.3.0`.
- What core EXP-16 must export for this package (agreed here, built there):
  - `vue-graphql-explorer/plugin`, plus `./vue2/plugin` and `./vue3/plugin` (the same switch as the root entry).
  - `defineExplorerPlugin`, the `ExplorerPlugin` and `ExplorerPluginApi` types, `stripCredentialHeaders`.
  - Building blocks: `h` helpers, `v-portal`, icons, `ToolTip`, `UnStyledButton`, a dialog, a tree list, the CSS
    variables.
  - `ui.addHeaderItem`, `ui.addCommand` (`Ctrl+S` is free), `ui.notify`, `requests.onBeforeRequest`, tab `meta`,
    `storage`, `host.getHeaders()`.
- Breaking changes in plugin API version 1 are core bugs. This repository's CI also runs once a week against the
  core's `next` dist-tag, so a core change that breaks the plugin shows before the core release.

## Package shape

- Supported Vue versions: **2.7** and **3.x**, like the core. Peer dependencies: `vue` (`^2.7.0 || ^3.3.0`),
  `graphql` (`^16`), `vue-graphql-explorer` (`^0.3.0`).
- Entries:
  - `vue-graphql-explorer-collections` (browser): `createCollectionsPlugin(options)`, the client adapter types, and
    `style.css`. Two builds from one `src/`: `dist/vue3/` and `dist/vue2/`, picked by `postinstall` from the host's
    `vue`, with `./vue3` and `./vue2` entries to pick by hand (the same scheme as the core: `scripts/switch.mjs`,
    `scripts/postinstall.mjs`). The Vue 2 build imports `vue-graphql-explorer/vue2/plugin`, the Vue 3 build
    `vue-graphql-explorer/vue3/plugin` (Vite alias per mode), so a forced switch on one package cannot mix them.
  - `vue-graphql-explorer-collections/server` (Node 18+, ESM, no Vue): `createCollectionsHandler`, `createStore`, the
    store drivers, and the `CollectionStore` interface.
  - `vue-graphql-explorer-collections/types`: the shared data model (no runtime code), used by both entries.
- Database drivers are **optional peer dependencies**: `better-sqlite3` (default), `knex` with `pg` or `mysql2`,
  `mongodb`. A host installs only the one it uses; a missing driver gives a clear error that names the package to
  install.
- Toolchain copied from the core: Vite library builds (`--mode vue3` / `--mode vue2`), `toolchain/vue2/` with its own
  `node_modules` for the Vue 2.7 compiler, `vue-tsc`, ESLint flat config, Prettier, Vitest (`~4.0`, see core EXP-01).
  The server entry builds with `tsc` (or Vite in library mode for Node), not with the Vue plugins.
- Layout:
  ```
  src/
    browser/       createCollectionsPlugin, panel, dialogs, environment picker, client adapters, import/export
    server/        handler, routes, validation, stores/{sqlite,sql,mongo}.ts, migrations
    shared/        types, placeholder parser, Postman/Insomnia mappers that need no DOM
  playground/      vue3/, vue2/, server/ (demo GraphQL server + collections handler on SQLite)
  toolchain/vue2/
  test/            browser (Vue 3 + Vue 2.7), server, store contract suite
  ```

## Host usage

```ts
// browser
import { createCollectionsPlugin } from 'vue-graphql-explorer-collections';
import 'vue-graphql-explorer-collections/style.css';

const plugins = [createCollectionsPlugin({ url: '/explorer-collections' })]; // or { storage: 'local' }
// <GraphqlExplorer url="/graphql" :headers="headers" :plugins="plugins" />

// server (Express, Nest, Connect or plain node:http)
import { createCollectionsHandler, createStore } from 'vue-graphql-explorer-collections/server';

app.use(
  '/explorer-collections',
  createCollectionsHandler({
    store: createStore(process.env.GX_DATABASE_URL), // default sqlite:./graphql-explorer.db
    authorize: (req, action, workspaceId) => isAdmin(req), // required
  }),
);
```

## Data model

Shared types in `src/shared/types.ts`, exported from `/types`:

- `Workspace { id, name }`: unit of sharing and of permission checks.
- `Node { id, workspaceId, parentId, kind: 'collection' | 'folder' | 'request', name, position, version, updatedAt,
request?: { query, variables, headers, operationName, description } }`: one table (or collection) for the whole
  tree; a move changes only `parentId` and `position`.
- `Environment { id, workspaceId, name, variables: [{ key, value, secret }], version }`.
- `version` is a counter: a save with an old version gets `409 Conflict`; the panel offers reload or overwrite.
- Ids are strings (UUID v7 made by the server; the local adapter makes them in the browser), so the same data moves
  between adapters and databases.

## Browser part (through the plugin API only)

- **Panel** (`panel`): tree of collections, folders and requests. Actions: new, rename, duplicate, delete (with
  confirm), move (menu; drag and drop later), search by name, import and export buttons.
- **Save** (`ui.addCommand`, `Ctrl+S`): saves the active tab as a new request, or updates the request it came from.
  The source request id lives in tab `meta`. The tab title shows a dot while the tab differs from the saved request.
- **Open**: `tabs.openTab(values, { meta, focusExisting: true })`: opens a tab, or focuses the tab that already
  holds the request.
- **Environments**: picker (`ui.addHeaderItem`) and an editor dialog. `requests.onBeforeRequest` replaces `{{name}}`
  in variables and headers with the active environment's values. An unknown name stops the request with a clear
  message instead of sending the text. Not in the query text: `$variables` already do that.
- **Client adapters**, one interface (`list`, `get`, `save`, `move`, `remove`, `listEnvironments`,
  `saveEnvironment`, `import`):
  - HTTP (`url`): uses `api.host.getHeaders()`, so the host's auth works unchanged.
  - Local (`storage: 'local'`): `api.storage`, one browser only; for trying it out and for tests.
  - A host may pass its own adapter object.

## Secrets (core EXP-06 holds here too)

- Credential headers are removed before every save (`stripCredentialHeaders` from `vue-graphql-explorer/plugin`).
  The save dialog suggests `{{token}}` instead.
- Environment variables marked `secret` keep their value only in the browser (`api.storage`, like Postman's
  "current value"). The server stores the key with an empty value.
- Nothing is logged: no request bodies, no headers, no environment values, in the browser or on the server.
- Export never contains secret values or credential headers.

## Server part

- `createCollectionsHandler({ store, authorize, basePath, maxBodyBytes })` returns a `(req, res, next)` handler. JSON
  REST: `/workspaces`, `/nodes`, `/environments`, `/import`. Input shape and size checks (default body limit 1 MiB).
  Reads the body itself when no body parser ran before it.
- `authorize(req, action, workspaceId)` is required: without it the handler throws at startup, so it cannot run
  open by mistake. The host decides who may read or write.
- `createStore(url)` picks the driver by scheme: `sqlite:` (`better-sqlite3`, default `sqlite:./graphql-explorer.db`),
  `postgres:` and `mysql:` (Knex; MariaDB through `mysql:`), `mongodb:`. One `CollectionStore` interface; one contract
  test suite runs against every driver.
- Tables or collections prefixed `gx_`, created and migrated on start, with a schema version record. Migrations
  only add; a downgrade refuses to start with a clear message.

## Import and export

Parsed in the browser, saved through the adapter (`/import` on the server for one round trip):

- Postman collection v2.1: GraphQL bodies, folders, `{{var}}` placeholders, and environment files.
- Insomnia v4: GraphQL requests, folders, environments.
- Requests that are not GraphQL are skipped and counted in a summary.
- Export to our own JSON format (versioned), which a team can commit to a repository and import again.

## Steps

- [x] **COL-01 Repository and scaffold.** Done 2026-12-07. `git init`, GitHub repository, `package.json` (name, `exports` for `.`,
  `./vue2`, `./vue3`, `./server`, `./types`, `./style.css`; `files`; peer and optional peer dependencies), dual Vite
  build, `toolchain/vue2/`, switch and postinstall scripts, ESLint, Prettier, Vitest, `vue-tsc`, `CLAUDE.md`,
  `CONTRIBUTING.md`, `README.md`, `LICENSE` (MIT), `SECURITY.md`, `CHANGELOG.md`. CI matrix Vue 2.7 / Vue 3 like the
  core.
  - Done: the list above, plus `createCollectionsPlugin` (option checks; plugin object in the EXP-16 shape with a
    local type), `CollectionsPanel.vue` (empty state), `createCollectionsHandler` (refuses to start without
    `authorize`, answers `501` until COL-05) and the data model types. ESLint blocks explorer internals and keeps
    Vue out of `src/server` and `src/shared`. Checked: lint, typecheck, 7 tests on Vue 3 (unit, server over real
    `node:http`, component) and the 2 component tests on Vue 2.7, the three builds, `pack:check`.
  - Left for COL-03 (needs core `0.3.0-beta.1` on npm, EXP-16): peer and dev dependency on
    `vue-graphql-explorer`, the `ExplorerPlugin` type instead of the local one, the Vite alias to `vue2/plugin` and
    `vue3/plugin`, and the weekly CI run against the core's `next` tag. CI has not run on GitHub yet.
- [x] **COL-02 Playgrounds and demo server.** Done 2026-12-07, except the collections handler in the demo server (comes with COL-05). `playground/vue3`, `playground/vue2` (core from npm, plugin from this
  repository), `playground/server`: a small GraphQL schema plus the collections handler on SQLite in one process, so
  contributors need nothing else. `npm run playground`, `npm run playground:vue2`.
- [x] **COL-03 Local adapter, panel, save and open.** Done 2026-12-07. Data model types, local adapter, tree panel with all actions
  except drag and drop, `Ctrl+S`, tab `meta`, unsaved dot, open with `focusExisting`.
  - Done (COL-02, COL-03): core `vue-graphql-explorer@0.3.0-beta.1` as peer (`^0.3.0-beta.1`) and dev dependency;
    `output.paths` sends each build to `vue-graphql-explorer/vue2/plugin` or `/vue3/plugin`; the Vue 2.7 test run
    aliases the explorer's Vue 2.7 build. `CollectionsAdapter` interface with `ConflictError`, local adapter on
    `api.storage`, `{ adapter }` option for a host's own storage; `{ url }` switches the plugin off with a clear
    message until COL-05. State per explorer in `src/browser/state.ts` (found by the `api` prop). Panel with
    `ExplorerTree` and `ExplorerDialog`: new collection, row menu (new folder, rename, duplicate with children,
    move to, delete with count), search that keeps ancestors. Header item "Save" plus `Ctrl+S` command: update in
    place when the tab has a saved request (`meta.nodeId`), else the save dialog (name, target, new collection),
    credential headers removed with a note. Unsaved dot through `api.tabs.setBadge`. Open with `focusExisting`.
    Playgrounds `playground/vue3` and `playground/vue2` (core from npm, plugin linked), demo server
    `playground/server/index.mjs` on :4100 (books API, HTTP only, so the core demo server can run on :4000 at the
    same time). Weekly CI run against `vue-graphql-explorer@next` (`.github/workflows/core-next.yml`).
  - Checked: lint, typecheck, 14 tests on Vue 3 (local adapter, options, server stub, 5 component tests in a real
    explorer: save without credential headers, unsaved dot and save in place, open and focus, panel actions and
    search, `url` isolation) and the 5 component tests on Vue 2.7; build; both playgrounds in headless Chrome
    (save dialog, tree, dot after an edit, dot gone after Ctrl+S, tree after a reload): no console warnings.
  - Found: the plugin icon looked like the explorer's own folder icon; now a bookmark.
- [x] **COL-04 Environments.** Done 2026-12-07. Picker, editor dialog, `{{name}}` in variables and headers, unknown-name stop, secret
  values only in the browser.
  - Done: `src/shared/placeholders.ts` (names, fill, deep fill of parsed JSON string values, placeholder-only
    check). Adapter methods `listEnvironments`, `createEnvironment`, `updateEnvironment`, `removeEnvironment`
    (version checks like nodes); the local adapter blanks secret values itself as well. `src/browser/environments.ts`:
    list, active environment (`api.storage` key `active-environment`), secret values (key `secret-values`, by
    environment id), and the `onBeforeRequest` hook. Header item `EnvironmentDialog.vue`: the "Environments" dialog (switch,
    new, rename, rows with secret flag, delete with a second click, duplicate and invalid names refused). A new environment becomes active when none is.
  - Found: saving dropped `"Authorization": "Bearer {{token}}"`, the very header the save dialog suggests. Now a
    credential header whose value is only placeholders (optionally after `Bearer`, `Basic`, `Token`, `Digest`,
    `ApiKey` or `JWT`) is saved; literal values are still dropped. The explorer itself still drops such headers from
    its stored tabs and history (core EXP-06 rule), so after a page reload an open tab loses the header; the saved
    request keeps it. Possible core change later.
  - Placeholders go inside JSON strings (`{"id": "{{id}}"}`): the explorer parses the variables before plugin hooks
    run, so an unquoted placeholder is a JSON error. Values are filled in as strings.
  - Owner, 2026-12-07: the panel has two sections, "API" (tree) above and "Environment" below, the lower one
    resizable and collapsible like the editor's Variables/Headers bar, with its size kept. Done in
    `EnvironmentSection.vue` (mouse drag on the header bar, collapse below 60px or with the chevron, double click
    resets; `api.storage` key `layout`: `{ height: share of the panel, collapsed }`). A drag that ends collapsed keeps
    the height from before the drag. Owner, 2026-12-07: the picker next to the tabs is removed; environments are chosen in the panel section only.
  - Owner, 2026-12-07: "post script" to put a login token into the environment. Built as post-response **rules**
    (variable, response path, secret flag), not JavaScript: saved requests are shared with the team (COL-05), so a
    script would run a teammate's code in every browser with that user's credentials, and hosts with a CSP without
    `unsafe-eval` could not run it. `SavedRequest.captures`, kept in tab `meta` before the save (the unsaved dot
    counts them). `src/shared/response-path.ts` (`data.items[0].id`, own properties only). Toolbar item
    "Post-response" and `CapturesDialog.vue`. The tab is the one active when the request started
    (`onBeforeRequest`), not when the response came. An existing variable keeps its secret flag; secret values go to
    this browser only. Demo server: `login` and `me`. A JavaScript sandbox (sandboxed iframe) stays possible later if
    rules are not enough.
  - Checked: lint, typecheck, 32 tests on Vue 3 (7 placeholder and header tests, environment adapter test, 3
    environment component tests: fill and secret storage, the three stop cases, edit/switch/delete, the two
    sections with collapse, drag and kept layout, 2 post-response tests, 3 response path tests) and 12 component
    tests on Vue 2.7; login then `me` with `Bearer {{token}}` in both playgrounds; build; both playgrounds in headless Chrome (dialog, picker, secret not in the collections
    data): no console warnings.
- [x] **COL-05 Server entry.** Handler, validation, `authorize` required, SQLite store, migrations, HTTP adapter,
  `409 Conflict` flow in the panel. Demo server uses it. **First release `0.1.0`** (CI publish with provenance, like
  core EXP-10).
  - Built 2026-12-08 (release open): `src/server/handler.ts` (routes in its header comment; `authorize` per
    workspace and action, `write` with `null` only for a new workspace; the workspace list is filtered by `read`;
    writes need `content-type: application/json`, so a cross-site form cannot post; body limit; a body parser's
    `req.body` is used; unknown routes go to `next`; unexpected errors go to `next(err)` or a generic 500, never
    logged). `src/server/validate.ts` (sizes, names, tree rules: collections at the top, no item under a request,
    no move into itself, parent in the same workspace). The server removes credential headers again
    (`src/shared/credentials.ts`, the core's rule copied, since `/server` cannot import the explorer) and blanks
    secret values. `CollectionStore` with `StoreConflictError`; UUID v7 ids. SQLite store on `better-sqlite3`
    (optional peer): `gx_schema`, `gx_workspaces`, `gx_nodes`, `gx_environments`; version check in the `UPDATE`;
    the first migration adds the workspace "Team collections"; a newer schema refuses to open. `createStore(url)`:
    `sqlite:` now, `postgres:`/`mysql:`/`mongodb:` say "not available yet" (COL-06), errors name only the scheme.
    Browser: `createHttpAdapter` (host headers from `api.host.getHeaders()`), `{ url }` uses it; a 409 becomes
    `ConflictError`. `ConflictDialog.vue`: Ctrl+S over a newer change offers Overwrite or Load saved version; a
    deleted request offers Save as new. No workspace allowed: the panel says so. Demo server mounts the handler at
    `/collections` (SQLite in memory, `GX_DATABASE_URL` for a file); playgrounds use `{ url: '/collections' }`
    (`DEMO_SERVER` when the demo server runs on another port).
  - Checked: lint, typecheck, 48 tests on Vue 3 (contract suite on SQLite, 3 SQLite tests, 9 handler tests over
    real `node:http`, 2 component tests through the handler: host headers reach `authorize`, credential header not
    stored, overwrite, load saved version, deleted then save as new, no workspace) and 13 on Vue 2.7; build; both
    playgrounds in headless Chrome against the demo server (save, conflict dialog, overwrite): no console warnings.
  - Open before `0.1.0`: core `0.3.0-beta.2` (`ui.addToolbarItem`, `ui.visiblePanel`) is tagged but not on npm
    (`next` is still beta.1), so the peer range must move to `^0.3.0-beta.2` once it is published; then the CI
    publish of `0.1.0` (owner's go).
- [x] **COL-06 More databases.** Done 2026-12-08. PostgreSQL and MySQL/MariaDB (Knex) and MongoDB stores. CI runs the contract suite
  against service containers (postgres, mariadb, mongo).
  - Done: `src/server/stores/sql.ts` (Knex, `pg` or `mysql2`; same `gx_` tables as SQLite, JSON as text, MEDIUMTEXT
    on MySQL for 256 KiB queries; each migration step records its version, since MySQL commits DDL at once; remove
    reads the subtree and deletes in one transaction with the version in the `DELETE`). `src/server/stores/mongo.ts`
    (documents with `_id` = id, version in the update filter, indexes on open, schema record `_id: 'schema'`, the
    first workspace only by the server that inserted that record). `src/server/stores/rows.ts` (SQL row mapping
    shared with SQLite), `subtreeIds` and `loadDriver` (missing driver names the package) in `store.ts`. UUID v7 ids
    are now increasing within one process. `createStore`: `postgres:`/`postgresql:`, `mysql:`/`mariadb:`,
    `mongodb:`/`mongodb+srv:`. Optional peers `knex`, `pg`, `mysql2`, `mongodb`; the server build keeps them out.
    `test/server/databases.test.ts` runs the contract suite plus reopen and 200 KiB request tests on each database
    whose `GX_TEST_*_URL` is set (skipped otherwise); CI job `databases` with postgres 16, mariadb 11, mongo 7.
    Demo server takes any of these URLs in `GX_DATABASE_URL`.
  - Checked: lint, typecheck, 49 tests on Vue 3 (database suites skipped) and 13 on Vue 2.7; `npm run test:server`
    with PostgreSQL 16, MariaDB 11.8 and MongoDB 7 in Docker: 39 tests; build (drivers stay external); pack check;
    demo server on PostgreSQL and MongoDB. Not checked: MySQL 8 itself (CI uses MariaDB), the CI job on GitHub.
- [x] **COL-07 Import and export.** Done 2026-12-08. Postman v2.1, Insomnia v4, own JSON format; skip summary.
  - Done: `src/shared/import/` (no DOM): `parseImport(text)` detects the format and returns one `ImportResult`
    (collections as `PortableNode` trees, environments, skipped request paths, notes with names and counts only).
    Postman v2.1/v2.0 (`graphql` body or JSON body with `query`; headers; Bearer and API-key auth, inherited, as
    headers; collection variables as an environment; `test` scripts made only of `pm.*.set(name,
    pm.response.json().path)` become rules, other scripts counted) and Postman environment files. Insomnia v4
    (workspaces, request groups by `metaSortKey`, `{{ _.x }}` to `{{x}}`, template tags counted, base plus sub
    environments, nested values as dotted names; an Insomnia v5 YAML file gets a message). Own format
    `{ format: 'vue-graphql-explorer-collections', version: 1, exportedAt, collections, environments }`, read back
    with the same checks; a newer `version` is refused. All importers: literal credential headers left out,
    credential-like variable names and Postman secrets made secret, size limits (`src/shared/limits.ts`, now shared
    with the server), at most 5000 items and 20 folder levels. `src/shared/export.ts`: `buildExport` (no ids,
    secret values blank, credential headers stripped), `exportFileName`, `createTrees` (depth first; removes the
    created collections when one create fails). Optional adapter method `importNodes`; the HTTP adapter sends one
    `POST /import` per collection (stays below the body limit); the handler checks the whole tree first
    (`check.portableTrees`). Panel: Import button (file or pasted text, preview, Import) and Export all in the API
    header, Export in a collection's menu; imported environments get a free name (`Shop variables 2`).
  - Checked: lint, typecheck, 68 tests on Vue 3 (15 import/export unit tests, `/import` handler test, 3 component
    tests: Postman import with secret in this browser only, export download without secrets and import of it again,
    unknown file, import through the server) and 16 on Vue 2.7; `test:server` 19 (database suites skipped); build;
    pack check; both playgrounds in headless Chrome against the demo server (file input, preview, import, server
    data without the secret, Export all download without secret or cookie): no console warnings.
- [x] **COL-08 Drag and drop** in the tree (move and reorder), in 1.0 (owner, 2026-12-07). Done 2026-12-08.
  Pointer events, not the HTML5 drag API alone, so it works the same in Vue 2.7 and Vue 3 and can be
  tested; keyboard move stays (menu).
  - Done: `src/browser/drag.ts` (no DOM): `zoneAt` (groups: before / inside / after by the row's quarters; requests:
    before / after), `dropPlace` (collections only at the top, folders and requests only inside a collection, never
    into a request or into itself), `isSamePlace`, `positionAt` (halfway between the new neighbours; `null` when the
    gap is under 1e-6, then the siblings are numbered again). `src/browser/tree-drag.ts`: native `pointerdown` and
    capture `click` listeners on a box around the explorer's `ExplorerTree` (rows found by ARIA role `treeitem` in
    render order, no core internals); 5 px before a drag starts; drop indicator (line or frame) and a label at the
    pointer; a closed collection or folder opens after 700 ms of hover; the list scrolls near its edges; Escape
    cancels; the click after a release does not open the row. Mouse and pen only: a touch drag still scrolls. Off
    while searching. State `place(id, parentId, index)` (one `updateNode`, conflicts as before) and `moveBy`; row
    menu Move up / Move down.
  - Found: a Vue `@click.capture` on the box made Vue 3 drop the click on a row button rendered in the same
    millisecond (Vue's handler time check; flaky in tests, possible in a browser). Native listeners now.
  - Possible core addition later: a documented drag API on `ExplorerTree` (`draggable`, `canDrop`, `drop` event), so
    plugins need not find rows by role and order.
  - Checked: lint, typecheck, 75 tests on Vue 3 (6 drop-rule unit tests, a component test: reorder, into a folder,
    folder into another collection, refused drop, Escape, no tab from the release click, Move up/down) and 17 on Vue
    2.7; build; pack check; both playgrounds in headless Chrome with real mouse input against the demo server
    (indicator, hover-open, collections reorder, refused drop, Escape, server positions): no console warnings.
- [x] **COL-09 intelli-app-operations.** Mount the handler in the Nest server (MariaDB via `mysql:`), admin-only
  `authorize`, add the plugin on `/admin/developer/explorer`. Tracked in that repository's plan. Built and tested
  2026-12-13 (not committed); its commit waits for 0.1.0 on npm (`file:` paths are never committed).
  - Done in intelli-app-operations (its `docs/traceability.md` row COL-09): `server/src/explorer-collections/` mounts
    the handler at `/explorer-collections`; `authorize` = Bearer token (no cookie) of an `admin` user with
    `admin_explorer_list`, for reads and writes. Store: the main database (`DB_URL`, owner's choice 2026-12-13,
    only its `ssl` and `allowPublicKeyRetrieval` options kept, the rest are for the `mariadb` driver); `prisma.config.ts` lists the `gx_*` tables
    as external (`experimental.externalTables`), so `prisma migrate dev` does not report them as drift. Nuxt: core
    `0.3.0-beta.2`, the plugin with `url: '/api/explorer-collections'` through its `/api` proxy.
  - Found and fixed here: intelli's server is CommonJS (`module: commonjs`, `node10` resolution), so `require()`
    could not load `/server` (only an `import` condition) and TypeScript found no types. Added a `default`
    condition and `typesVersions` (test `test/server/commonjs.test.ts`). `vue` and `vue-graphql-explorer` are now
    optional peers: npm installed Vue into the server as a peer of a server-only package.
  - Checked against MySQL 8.4 with a packed build: HTTP access rules (no token, other guard, admin without the
    permission, cookie only: refused; JSON-only writes), credential header stripped; headless Chrome as an admin through Nuxt: save, environment, post-response rule, reload; an admin
    without the permission gets "Access Denied"; no console warnings. Then moved to `DB_URL` and checked again: without the external tables `migrate dev`
    asked to reset a scratch copy, with them it made an empty migration; on the dev database `migrate diff` finds
    no difference and an admin creates and deletes a collection. intelli unit tests 333 pass, `tsc` clean.
- [x] **COL-10 Docs.** README (install, browser and server usage, every option, adapters, database URLs, security
  notes), "How it uses the plugin API" section as an example for other plugin authors. The core README lists this
  package as the official example plugin (owner, 2026-12-07). Done 2026-12-13.
  - Done: README sections Install (Vue 2.7 / Vue 3 build switch), Browser (the three storage options), Using the
    panel, Server (handler options, frameworks, database URLs, HTTP API), Your own storage (adapter contract and
    `ConflictError`), Import and export, Security, How it uses the plugin API (every API part used, build setup for
    plugin authors), Try it. The core README already links this package under "Writing a plugin".
  - Found: `package.json` (peer and dev) and both playgrounds still allowed core `0.3.0-beta.1`, but the plugin
    needs `ui.addToolbarItem` from `0.3.0-beta.2`. Raised to `^0.3.0-beta.2`, lockfiles updated (own commit).
  - Checked: lint, typecheck, 75 tests on Vue 3, 17 on Vue 2.7, 19 server tests; build; pack check; both
    playgrounds build against core beta.2.

- [ ] **COL-11 Post-response scripts, Postman style.** Dropped 2026-12-13 (owner: "Rules option is enough for
  smooth working"). A sandboxed build (iframe without `allow-same-origin`, worker inside it, 1 s limit, per-browser
  consent) was made and checked in headless Chrome on 2026-12-13, then removed before a commit. Post-response rules
  (COL-04) stay the only way; Postman scripts that only store response values keep becoming rules on import. The text
  below is kept for the record. Planned 2026-12-07 (owner: "like Postman's post script, to
  store values in the environment"). The post-response rules of COL-04 stay as the no-code way; scripts add the
  Postman way, so Postman users and imported collections (COL-07) work as they expect:
  ```js
  const body = pm.response.json();
  pm.environment.set('token', body.data.login.token);
  ```
  - **Where it is written.** A "Scripts" tab next to Variables and Headers under the query editor, like Postman's
    Scripts tab (Post-response). Needs a core addition first: `api.ui.addEditorTool({ id, title, component })` in
    plugin API version 1 (additive, core release `0.3.0-beta.3` or later). Until then: the Post-response dialog gets
    a second mode, "Script", with a code text area. The script is stored with the request (`SavedRequest.script`,
    `{ postResponse: string }`) and in tab `meta` before the save, like the rules.
  - **Where it runs: never in the page.** Each run creates a sandboxed iframe (`sandbox="allow-scripts"`, no
    `allow-same-origin`), so the script has an opaque origin: no access to the explorer's page, cookies,
    `localStorage`, host headers or the DOM. The iframe document carries its own CSP (`default-src 'none';
    script-src 'unsafe-inline'`), which also blocks `fetch`, so the script cannot send data anywhere. Input and
    output go through `postMessage`; the iframe is removed after the run, and after a time limit (1 s) when the script
    does not finish (endless loops). No `eval` in the explorer's own page, so a host CSP without `unsafe-eval` keeps
    working; a host CSP must allow the sandboxed frame (`frame-src` for the `blob:` or `about:srcdoc` document). When
    the frame cannot start, the notice says so and the rules still work.
  - **`pm` subset** (what the script sees): `pm.response.json()`, `pm.response.text()`,
    `pm.response.responseTime`; `pm.environment.get/set/unset/has` (the active environment; `set` of a new name
    creates a secret variable, like the rules); `pm.variables.get` (same values); `pm.info.requestName`. Later, if
    asked: `pm.test` and `pm.expect` with a pass/fail list in the response pane; pre-request scripts. Anything else in
    `pm` throws "not supported here" with the name, so an imported Postman script fails loudly, not silently.
  - **Applying the result.** The frame answers with the list of changes; the plugin applies them like the rules
    (secret values only in this browser, one adapter update). The notice names the changed variables, never values.
    `console.log` in the script goes to a short "Script output" list in the Post-response dialog, not to the browser
    console and never to the server.
  - **Shared workspaces.** A script saved by a teammate runs in your browser on your responses. The sandbox keeps it
    away from the page and the network; it still sees the response and the environment values, as in Postman. The
    first run of a script you did not write yourself (the server stores who saved it, COL-05) asks once per
    script version. Owners can switch scripts off: `createCollectionsPlugin({ scripts: false })`.
  - **Import (COL-07).** Postman `event[].listen === 'test'` (post-response) scripts are kept as scripts. Simple ones
    (`pm.environment.set(name, pm.response.json().a.b)` only) become rules, so they also run where scripts are off.
  - Tests: the sandbox in a real browser (headless Chrome in CI; happy-dom has no iframe sandbox), time limit,
    blocked `fetch`, unsupported `pm` member message, secret handling; component tests with a fake runner.

Each step: lint, typecheck, tests on Vue 3 and Vue 2.7, server tests, both playgrounds in headless Chrome, CHANGELOG.

## Exit (1.0.0)

- `npm pack` installs into new Vite + Vue 3 and Vite + Vue 2.7 apps next to `vue-graphql-explorer`. In both: save a
  request, reopen it, use an environment placeholder, import a Postman export.
- The server entry runs the contract suite green on SQLite, PostgreSQL, MariaDB and MongoDB.
- No credential header and no secret value in the database, in localStorage under the explorer's keys, in an export
  file, or in any log, after a full session.
- The intelli admin panel uses it on MariaDB (COL-09).

## Verification

```bash
npm run lint && npm run typecheck && npm test && npm run test:vue2 && npm run test:server && npm run build
```

Then update the status table below.

## Status

| ID     | Item                                              | Status                                                     |
| ------ | ------------------------------------------------- | ---------------------------------------------------------- |
| COL-01 | Repository and scaffold | done 2026-12-07 (`12039e1`) |
| COL-02 | Playgrounds and demo server | done 2026-12-07 (collections handler in the demo server with COL-05) |
| COL-03 | Local adapter, panel, save and open | done 2026-12-07 |
| COL-04 | Environments | done 2026-12-07 (`043d5e6`) |
| COL-05 | Server entry, SQLite, HTTP adapter; release 0.1.0 | built 2026-12-08; full browser test 2026-12-13 (both playgrounds, 25 steps); released 0.1.0 2026-12-13 (tag `v0.1.0`) |
| COL-06 | PostgreSQL, MySQL/MariaDB, MongoDB stores         | done 2026-12-08 (`462dd6a`)                                |
| COL-07 | Postman and Insomnia import; export               | done 2026-12-08 (`e2517a6`)                                |
| COL-08 | Drag and drop                                     | done 2026-12-08 (`ac4c53a`)                                |
| COL-09 | intelli-app-operations integration                | done 2026-12-13 (intelli `76a52b9b5` on `dev`, with 0.1.0 from npm) |
| COL-10 | Docs                                              | done 2026-12-13                                            |
| COL-11 | Post-response scripts (Postman style), sandboxed  | dropped 2026-12-13 (owner): rules are enough               |
