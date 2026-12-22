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
  developer's machine. Never committed. CI always installs the core
  from npm.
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
- Requests that are not GraphQL are skipped and counted in a summary (until COL-16, which imports them as REST
  requests; see "REST requests" below).
- Export to our own JSON format (versioned), which a team can commit to a repository and import again.

## REST requests (COL-12 to COL-17)

Planned 2026-12-17. Goal: save, send and organize REST (plain HTTP) requests next to GraphQL requests, in the same
tree, with the same environments, post-response rules, save, import, export and server stores. Today the importers
skip every request that is not GraphQL; after this work they keep it.

### Owner's layout (2026-12-17)

A REST request uses the explorer's own tab and editors, not a separate view:

- A **URL bar** between the tab bar and the editors: the method (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`,
  `OPTIONS`) in a select **before** the URL input.
- The **query editor** holds the request body. A **body type** select above it: `none`, `JSON`, `text`, `XML`,
  `form-data`, `x-www-form-urlencoded`, `binary`. JSON gets JSON highlighting and Prettify; text and XML are plain.
  For `form-data` and `x-www-form-urlencoded` the editor area shows a key / value table instead; a `form-data` row
  is text or file.
- The **header editor** holds the headers (the same JSON text as for GraphQL).
- The **variables editor** is disabled on REST tabs (shown greyed, with a tooltip).
- The **response editor** shows the response body (JSON pretty-printed); the response line shows status, duration
  and size, and a toggle shows the response headers.
- **File picker:** a `form-data` file row and the `binary` body type open the browser's file picker.
- Save (`Ctrl+S`), the unsaved dot, Prettify, post-response rules, environments and import work as for GraphQL.

### Where the code lives

All of the above is the explorer's own UI (tabs, editors, toolbar, response line), so the core must know about REST
tabs. Core **EXP-18** (release `0.4.0`) adds REST tabs to the explorer; this package adds saving, environments,
rules, import and export for them, through the plugin API as today.

- Core EXP-18: tab kind `graphql | http`; URL bar; body type select and the form table with file rows; editor modes
  (GraphQL language features off in REST tabs); sending with `fetch`; response line with status and headers;
  History entries for REST sends (method, URL, no files, no credential headers). REST tabs are off unless the host
  sets the prop `rest` or a plugin declares `rest: true`, so a host that only wants GraphQL sees no change. This
  package declares `rest: true`.
- Plugin API, additive (still `apiVersion` 1):
  - `TabValues` and `PluginTab` get `kind`, `method`, `url`, `bodyType`, `formFields`; `body` is the query editor
    text (`query` stays its name for GraphQL tabs).
  - `ExplorerRequest` gets `kind`; REST requests carry `method`, `url`, `headers`, `bodyType`, `body`,
    `formFields`, so `onBeforeRequest` fills placeholders in both kinds. Files are passed as `File` objects and
    never stored.
  - `ExplorerResponse` gets `status` and `responseHeaders` for REST, so post-response rules can read them.
  - A plugin that only knows GraphQL checks `kind` and returns early.
- Host headers go only to the origin of the `url` prop (core rule since EXP-13), for REST as for GraphQL. A REST
  request to another origin gets no host token.

### Data model (this package)

- `SavedRequest` becomes a union. The current shape stays the GraphQL request, with no new field, so every saved
  row and export file stays valid. New `HttpRequest`:
  `{ type: 'http', method, url, headers, bodyType, body, formFields, description, captures? }`.
  - `headers`: JSON text, as for GraphQL. `body`: editor text for `JSON`, `text`, `XML`.
  - `formFields: { key, value, type: 'text' | 'file', enabled }[]`. A file row saves only its key and the file's
    name, never its content: a file cannot be shared through the database or an export. After opening a saved
    request, the user picks the file again; sending with a file row still empty stops with "Choose a file for
    `avatar`". The same for `binary`.
- Stores keep `request` as JSON text (SQL) or a sub-document (MongoDB): **no database migration**. Validation
  (`src/server/validate.ts`) checks the union: URL up to 8 KiB, body like `LIMITS.query`, at most 100 form fields.
- Secrets: credential headers are stripped as now (placeholder-only values stay). Also query parameters in the URL
  and text form fields with a credential-like name (`api_key`, `access_token`, `token`, ...). The save dialog
  suggests `{{name}}`.
- Old servers: a `0.1.x` server validates only the GraphQL shape and would drop REST fields without an error. The
  handler gets `GET /info` (`{ features: ['http'] }`); the HTTP adapter reads it once, and the browser refuses to save
  a REST request to a server without `http`, with a message to upgrade the server package.
- Export format `version: 2` only when the file holds a REST request; `version: 1` files are read as before. An old
  plugin refuses version 2 with its existing "newer file" message instead of losing requests.

### Environments and post-response rules

- `{{name}}` is filled in the URL, headers, body and text form fields, through `onBeforeRequest` as for GraphQL.
  A REST body is raw text, so a placeholder may stand anywhere (`{"id": {{id}}}`), like Postman. An unknown name
  stops the request with the same message as for GraphQL.
- Post-response rules read `{ status, headers, body }` for REST (`body.token`, `headers.x-request-id`); GraphQL
  rules keep reading the result (`data.login.token`). Same dialog, same secret flag.

### CORS and the optional relay (later, not in `0.2.0`)

- A browser call to an API without CORS fails. The response pane names CORS as the likely cause.
- Optional relay in this package's server: `createCollectionsHandler({ relay: { allow(url, req) } })` adds
  `POST /relay`, which sends the request from the server. Off without `relay`. Server-side request forgery guards:
  `allow` required; private, loopback and link-local addresses refused unless `allow` says yes after DNS lookup; no
  redirect to another origin; 30 s and 5 MiB limits; browser cookies and host headers never forwarded; nothing
  logged; `authorize(req, 'relay', workspaceId)` first. Needs a core hook to send a REST tab through it
  (`requests.setHttpSender`, an additive core change made with the relay).

### Import and export

Goal: a REST request comes in through the same import as a GraphQL request, from every vendor format. Same file
input, same preview, same Import button, same summary, same secret and size rules. For the user the only change is
that far fewer requests are skipped.

**One pipeline for every vendor.** Today each importer (`postman.ts`, `insomnia.ts`) decides "GraphQL or skip" on
its own. With COL-16 a vendor module only reads its own file shape and returns neutral `VendorRequest` objects
(`src/shared/import/common.ts`):

```ts
interface VendorRequest {
  name: string;
  description: string;
  method: string;
  url: string; // vendor placeholders already turned into {{name}}
  headers: { name: string; value: string; enabled: boolean }[];
  auth: VendorAuth | null; // after inheritance from folders and the collection
  body: VendorBody; // none | raw (with language) | urlencoded | formdata | file | graphql | unknown
  scripts: { preRequest: string[]; postResponse: string[] };
}
```

One shared function, `toSavedRequest(request, notes)`, then applies the same steps to every vendor, so a rule is
written and tested once:

1. **Kind.** GraphQL when the body is a GraphQL body (Postman `graphql` mode, Insomnia `application/graphql`) or JSON
   with a `query` string (today's `graphqlFromJsonBody`). A GraphQL request keeps today's shape: no URL, sent to
   the explorer's endpoint. Every other request becomes an `HttpRequest`.
2. **Placeholders.** Vendor syntax becomes `{{name}}` (Insomnia `{{ _.x }}` as today) in the URL, headers, body and
   text form fields. Dynamic variables (Postman `{{$guid}}`, `{{$timestamp}}`, `{{$randomInt}}`, Insomnia template
   tags) are not supported: they stay in the text and are counted in a note that asks to replace them. Found in
   COL-16: the placeholder parser does not read `$` names, so such a value is sent as written, not stopped. A stop
   for `{{$...}}` belongs to COL-14 (placeholder fill for REST).
3. **Auth to headers**, inherited auth included, as today for GraphQL:
   - Bearer: `Authorization: Bearer {{token}}`. A placeholder token keeps its own name; a literal token becomes
     `{{token}}` (rule 4).
   - API key in a header: that header. API key in the query (new, REST only): a URL query parameter.
   - Basic: `Authorization: Basic {{basicAuth}}`, plus an empty secret variable `basicAuth` in the imported
     environment, with a note to put the Base64 of `user:password` there. Placeholders cannot be Base64-encoded at
     send time without scripts (owner, 2026-12-20). A placeholder function such as `{{base64(user:password)}}`
     may come later, not in `0.2.0`.
   - Other types (OAuth 2, Digest, AWS Signature, Hawk, NTLM, ...): the request is kept without auth, and the note
     counts it by type ("10 requests lost their OAuth 2 auth").
4. **Credentials: one rule for headers, URL query parameters and text form fields** (owner, 2026-12-20). A
   credential-like entry with a literal value keeps its place, and its value becomes a placeholder. The name comes
   from the key: lower case, other characters than letters, digits and `_` become `_` (`X-API-Key` gives
   `{{x_api_key}}`); `Authorization` gives `{{token}}` for Bearer and `{{basicAuth}}` for Basic. Each such name is
   added as an empty secret variable to the imported environment (one named after the collection when the file has
   none), and the note counts the replaced values. The literal value is never stored, shown or exported. Values that
   are already only placeholders stay as they are. This changes today's import for GraphQL too: a literal
   credential header used to be left out, now it becomes a placeholder. The save rule (COL-12) is unchanged: it
   still runs on save, as a second guard.
5. **Disabled entries.** Disabled headers and query parameters are left out (the headers text has no "disabled").
   Disabled form rows are kept with `enabled: false`, since the data model has that flag.
6. **Files.** A file row or binary body keeps only the base name of the file (`avatar.png`), never the exporter's
   local path (`/home/alice/...` would leak folder and user names). The note says how many requests need their
   files chosen again.
7. **Limits.** The same `LIMITS` as the server validation (URL 8 KiB, body like `LIMITS.query`, 100 form fields). A
   request over a limit is skipped and counted, as today.
8. **Post-response scripts to rules.** As today for GraphQL, and for REST also
   `pm.response.headers.get('X-Request-Id')` (rule on `headers.x-request-id`) and `pm.response.code` (rule on
   `status`). Anything else in a script, and every pre-request script, is counted, not imported.

**Mapping per vendor:**

| Our field                | Postman v2.0 / v2.1                                                      | Insomnia v4                                          |
| ------------------------ | ------------------------------------------------------------------------ | ---------------------------------------------------- |
| method                   | `request.method` (default `GET`)                                         | `method`                                             |
| URL                      | `url.raw`, else built from `protocol`, `host`, `path`, enabled `query`; `:id` path variables from `url.variable` (value, or `{{id}}` when empty) | `url` plus enabled `parameters`                      |
| headers                  | enabled `header[]`                                                       | `headers[]` without `disabled`                       |
| `JSON`, `text`, `XML`    | `raw` with `options.raw.language` `json`, `text`, `xml` (`html`, `javascript` as text; no language: from the `Content-Type` header, else text) | `mimeType` `application/json`, `text/plain`, `application/xml` or `text/xml` |
| `x-www-form-urlencoded`  | `urlencoded[]`                                                           | `application/x-www-form-urlencoded` `params[]`       |
| `form-data`              | `formdata[]`, text and file rows (file name from `src`)                  | `multipart/form-data` `params[]`, `type: 'file'` rows (`fileName`) |
| `binary`                 | `file` mode (`file.src`)                                                 | `body.fileName`                                      |
| `none`                   | no body, empty body                                                      | no body                                              |
| GraphQL (today's shape)  | `graphql` mode, or JSON with `query`                                     | `application/graphql`, or JSON with `query`          |
| description              | `request.description` (string or `{ content }`)                          | `description`                                        |
| skipped, counted         | unknown body modes; saved examples (`response[]`)                        | `grpc_request`, `websocket_request`, unknown `mimeType` |

**Preview and summary.** The import dialog has no tree preview (since COL-07), so the method shows only in the
panel rows (COL-13). The summary counts by kind: "Shop API: 34 requests (12 GraphQL, 22 REST), 2 skipped", then the notes (auth lost, dynamic
variables, files to choose again, scripts not imported). Names and counts only, never values, as today.

**Where it is stored.** Same adapters, same `importNodes`, same one `POST /import` per collection. The server checks
the whole tree against the union (COL-12) before it writes. A server without `http` in `GET /info`: the preview
says that this server stores GraphQL requests only and names the package to upgrade; Import then offers "Import
GraphQL requests only", and the REST requests are listed as skipped. Nothing is dropped without a message.

**Environments.** Postman environment files, Postman collection variables and Insomnia environments import as today.
New: their `baseUrl`-style variables now matter, because REST URLs use them (`{{baseUrl}}/books`).

**Adding a vendor.** A vendor is one module in `src/shared/import/` with `detect(data)` and
`read(data, notes)` that returns collections of `VendorRequest`. `parseImport` keeps the list of vendors. All rules
above stay in the shared code, so a new vendor cannot skip the credential, file or size rules.

**Own format:** `version: 2` (see above). Round trip: a Postman file imported, exported and imported again gives the
same tree.

**Tests.** Fixtures in `test/fixtures/import/`, exported from the vendors' own apps (Postman v2.0 and v2.1,
Insomnia v4), with fake values only. One test per mapping row; one test that runs the shared rules (credentials,
files, limits, placeholders, disabled entries) on every vendor fixture; the round trip; a component test that
imports a mixed Postman collection, opens a REST request and sends it to the demo REST API (COL-14).

Later, not in this plan: paste a cURL command, copy a request as cURL, more vendors (COL-18).

### Panel

- Request rows show the method (`GET`, `POST`) before the name; GraphQL rows show nothing new.
- "New request" in a collection's menu asks GraphQL or REST.
- Move, drag and drop, search and conflicts work the same for both kinds.

### Not in this plan

WebSocket, SSE and gRPC requests, a cookie jar, OAuth 2 flows, scripts, code generation, a params table (query
parameters are edited in the URL).

### Owner's decisions (2026-12-17)

- Versions: core `0.4.0` for EXP-18, this package `0.2.0` with the peer range `^0.4.0`.
- The relay is **not** in `0.2.0`. It comes later, when a host needs an API without CORS, designed against that
  host's needs. `0.2.0` shows the CORS message only.
- REST tabs are **off by default** in the core, so a core upgrade changes nothing for GraphQL-only hosts. The host
  turns them on with the prop `rest`, or a plugin does (`rest: true` on the plugin object). This package sets it,
  so installing the collections plugin is enough: imported or saved REST requests always open.

### Owner's decisions (2026-12-20, import)

- Basic auth imports as `Authorization: Basic {{basicAuth}}` plus an empty secret variable `basicAuth`; the user puts
  the Base64 of `user:password` there. A placeholder function (`{{base64(...)}}`) is a possible later step, not in
  `0.2.0`.
- Literal credentials become placeholders, with one rule for headers, URL query parameters and text form fields
  (import rule 4). This also changes the GraphQL import: a literal credential header is no longer left out but
  replaced by a placeholder.
- No new import source in `0.2.0`. After it, HAR and Insomnia v5 YAML come first (COL-18).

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
- [x] **COL-09 First host integration.** Mounted the handler in a NestJS server (MariaDB through `mysql:`,
  admin-only `authorize`) and added the plugin to a Nuxt admin page. Done 2026-12-13 with 0.1.0 from npm.
  - Found and fixed here: the host server is CommonJS (`module: commonjs`, `node10` resolution), so `require()`
    could not load `/server` (only an `import` condition) and TypeScript found no types. Added a `default`
    condition and `typesVersions` (test `test/server/commonjs.test.ts`). `vue` and `vue-graphql-explorer` are now
    optional peers: npm installed Vue into the server as a peer of a server-only package.
  - Checked against MySQL 8.4 with a packed build: HTTP access rules (no token, wrong user, cookie only: refused;
    JSON-only writes), credential header stripped; headless Chrome through Nuxt: save, environment, post-response
    rule, reload; no console warnings.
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

- [x] **COL-12 Data model and server for REST requests.** Planned 2026-12-17. Done 2026-12-20.
  `HttpRequest` in `src/shared/types.ts` (file rows keep key and file name only), validation of the union, credential
  rule for URL query parameters and form fields, `GET /info`, the adapter check before a REST save, export
  `version: 2`. Contract suite gets REST requests on every store.
  - Done: `SavedRequest = GraphqlRequest | HttpRequest`; the GraphQL shape is unchanged (no `type`, or
    `'graphql'`), so 0.1.x rows stay valid. `HttpRequest` has `method`, `url`, `headers`, `bodyType`, `body`,
    `formFields`, and `fileName` for binary bodies (the name only). `src/shared/requests.ts`: `isHttpRequest`,
    `isCredentialParam` (whole words of the name: `api_key`, `apiKey`, `access_token`, `key`, `sig`; not `author`
    or `keyword`), `queryParams` and `rewriteQuery` (work on URLs with placeholders), `urlForStorage`,
    `formFieldsForStorage`, `requestForStorage`. `LIMITS.url` 8 KiB, `formFields` 100, `formKey` 500.
    `validate.request` checks both kinds and strips literal credentials. `GET /info` answers
    `{ features: ['http'] }` without `authorize` (no data). Adapter method `features()` (optional; the HTTP adapter
    reads `/info` once, a 404 means a 0.1.x server); `state.supportsHttp()`. Export writes version 2 only with a
    REST request; the reader takes 1 and 2. In the browser, opening a REST request shows "REST requests open with
    vue-graphql-explorer 0.4.0" until COL-13; the unsaved dot and the conflict dialog skip REST requests.
  - The save check itself (refuse a REST save to a server without `http`) comes with COL-13, where REST tabs are
    saved; `supportsHttp()` is ready for it.
  - Checked: lint, typecheck, 96 tests on Vue 3, 19 on Vue 2.7, 25 server tests (contract suite with a REST
    request on SQLite; handler: `/info`, validation, credential removal, `/import` with REST); build; pack check.
    Not run: the contract suite on PostgreSQL, MariaDB and MongoDB (needs the Docker services; CI job
    `databases`).
- [x] **COL-13 Save and open REST tabs.** Planned 2026-12-17. Needs core EXP-18 (`0.4.0`). Save dialog, `Ctrl+S`,
  unsaved dot and conflicts for REST tabs; opening a saved REST request; method on tree rows; "New request" asks
  the kind; "choose the file again" note after opening a request with file rows.
  - Built 2026-12-20 (not committed), against a local build of core EXP-18 (`ddeda15`) installed with
    `npm install --no-save` (root and both playgrounds); `package.json` still names `^0.3.0`.
  - `src/browser/state.ts`: `requestFromTab` builds either kind (REST: `requestForStorage`, so literal credentials
    in headers, URL and text form rows are removed); `differs` compares method, URL, body type, body, form rows
    and file name; `open` and the conflict dialog's "saved version" fill REST tabs; `canSave` refuses a REST save
    when `GET /info` has no `http`; tree rows get the method as hint; `defaultName` suggests method and path
    without the query string (a query may hold a key, and names are stored as typed).
  - The plugin sets `rest: true`. "New request" asking the kind is the core's add-tab menu (GraphQL / REST).
  - Tests: 4 component tests (save with credentials removed and tree hint, unsaved dot and save in place, open
    with the file note, refusal on an old server); existing tests use the add-tab menu. Headless Chrome in both
    playgrounds: an imported REST request opens in a REST tab with its method, URL and form rows.
  - 2026-12-21: core `0.4.0` on npm; peer, dev and playground ranges `^0.4.0`, installed from npm. Checks: lint,
    typecheck, `npm test` (100, 3 skipped), `npm run test:vue2` (23), build, pack check.
- [x] **COL-14 Environments and post-response rules for REST.** Planned 2026-12-17. Placeholder fill in URL, headers,
  body and form fields; unknown-name stop; rules on `{ status, headers, body }`. Demo server: a small REST API
  (`/api/books`, with CORS, a login that returns a token, an upload route for form-data and binary).
  - Done 2026-12-21. `fillRequest` (`src/browser/environments.ts`) fills the URL, headers, a text body (`json`,
    `text`, `xml`) and the key and value of enabled form rows (file rows: the key only); the body of other body types
    and disabled rows are not read, so a placeholder there never stops a send. It returns `body` and `query` both,
    so the core takes the filled body either way.
  - `{{$name}}` (Postman dynamic variables, left as written by the COL-16 import) stops the request with its own
    message, for GraphQL too (`dynamicNames` in `src/shared/placeholders.ts`). Before, such a value was sent as
    written.
  - Rules: `restResponseRoot` and `restPath` in `src/shared/response-path.ts`; a REST response (`kind: 'http'`) is
    read as `{ status, headers, body }`, header names lower-cased. Rules run on any status (a 401 login reports the
    missing path). `CapturesDialog.vue` shows REST help and placeholder `body.token` in a REST tab.
  - Demo server: `/api/books` (GET, GET `:id`, POST with Bearer token), `/api/login`, `/api/me`, `/api/upload`
    (form-data and URL-encoded through `Request.formData()`, binary: type and size), `x-request-id` on every answer
    and in `Access-Control-Expose-Headers`. Both playgrounds proxy `/api`.
  - Checks: lint, typecheck, `npm test` (107, 3 skipped: 6 new unit tests, 3 new component tests), `npm run
    test:vue2` (26), build, pack check. Headless Chrome in both playgrounds against the demo server, cross-origin
    (`http://localhost:<port>/api` from the Vite origin): login stores `{{token}}` (secret, browser only) and `{{rid}}`
    from `headers.X-Request-Id`; "Add book" with `Bearer {{token}}` gets 201; URL-encoded form row filled;
    `{{$guid}}` stops; no console warnings.
- [ ] **COL-15 Relay (optional).** Planned 2026-12-17; later, not in `0.2.0` (owner, 2026-12-17). Starts when a host
  needs it. `relay.allow`, `POST /relay`, address and redirect checks,
  limits, `authorize(..., 'relay', ...)`, sender through `requests.setHttpSender` (new core hook). Handler tests over real
  `node:http` for each refusal. Demo server: a second REST API without CORS, reached only through the relay.
- [x] **COL-16 Import and export of REST requests.** Planned 2026-12-17, detailed 2026-12-20. Postman and Insomnia
  requests that are not GraphQL become `HttpRequest` through the same import as GraphQL ("REST requests / Import
  and export" above). First refactor: `postman.ts` and `insomnia.ts` return `VendorRequest`, and the shared
  `toSavedRequest` holds today's GraphQL rules (no behaviour change; today's 15 import tests stay green). Then the
  credential rule (literal values become placeholders plus empty secret variables, for headers too; the tests that
  expect a left-out header change), the REST mapping (method, URL with path and query, all body types, file rows by
  base name, Basic and API-key-in-query auth, header and status rules from scripts), preview counts by kind, the "GraphQL only" path for a server without
  `http`, own format version 2 and the round trip. Vendor fixtures in `test/fixtures/import/`.
  - Built 2026-12-20, except the last component test (below). The refactor and the new rules
    came in one change, not two: the old tests were updated for the decided rule changes in the same change.
    `src/shared/import/common.ts`: `VendorRequest`, `VendorAuth`, `VendorBody`, `VendorCapture`,
    `toSavedRequest` (kind, auth, credentials, disabled entries, files, limits, rules by kind),
    `placeholderNameFor`, `fileBaseName`, `addSecretVariables`, `countByKind`, `withoutHttpRequests`.
    `postman.ts` (`postmanUrl` with path variables and enabled query; raw languages; urlencoded, form-data, file;
    auth types named in notes; `scriptToCaptures` also reads `pm.response.headers.get(...)` and
    `pm.response.code`) and `insomnia.ts` (URL plus `parameters`; mime types; `addTo: 'queryParams'`) only read
    their own shapes. `native.ts` reads REST requests and versions 1 and 2 through the same credential rule.
    Import dialog: counts by kind, "Left out" list, and for a server without `http` a warning plus the button
    "Import GraphQL requests only".
  - Fixtures `postman-rest.v21.json` and `insomnia-rest.v4.json` are written by hand in each vendor's export
    format with fake values, not exported from the vendors' apps. Replacing them with real app exports is still
    open.
  - Checked: lint, typecheck, 13 new REST import tests (mapping per vendor, shared rules, notes without values,
    round trip, GraphQL-only filter, credential names) and the updated import and component tests (Postman import
    with a REST request, export version 2, import into a server without `/info`); both playgrounds in headless
    Chrome against the demo server (`/info`, import of the Postman fixture: 10 requests, 1 left out, notes; server
    data without any fake secret; environments with the empty secret variables; a REST row shows the 0.4.0
    message and opens no tab): no console warnings.
  - Done 2026-12-21: the component test "imports a Postman collection, opens its REST requests and sends them"
    (Vue 3 and Vue 2.7). The demo REST API moved to `playground/server/rest-api.mjs` (with `rest-api.d.mts`, and its
    own CORS headers), so the test runs it on a real `node:http` server; happy-dom checks CORS like a browser. A
    pasted Postman collection: login with a raw JSON body and a script that sets `token` (body), `requestId`
    (`X-Request-Id` header) and `loginStatus` (status); "Add book" with Bearer auth `{{token}}` gets 201; a path
    variable (`:bookId`) filled at import; URL-encoded rows with a placeholder and a disabled row. Found: the import
    marks every captured variable secret, also a status or a request id (values stay in this browser); kept, as the
    safe default. File rows are not sent in this test (happy-dom's `FormData` and `File`); the core EXP-18 browser
    check covers file uploads.
- [ ] **COL-18 More import sources.** Proposed 2026-12-20; after `0.2.0`, not in it (owner, 2026-12-20). Each is one
  vendor module on the COL-16 pipeline, so it gets every shared rule. First: HAR 1.2 (browser DevTools "Save all as
  HAR"; cookies and `Set-Cookie` always dropped, since a HAR holds live sessions) and Insomnia v5 YAML (today only a
  message; needs a YAML parser). Later candidates: Hoppscotch collections (REST and GraphQL), OpenAPI 3 / Swagger 2 (one request per operation, example
  bodies, `{{baseUrl}}` from `servers`), Thunder Client, Bruno (`.bru` files: needs a folder or zip input).
  - HAR and Insomnia v5 done 2026-12-22. `src/shared/import/har.ts`: API calls only (Chrome's `_resourceType`
    `fetch`/`xhr`; without it, responses that are page loads are left out), CORS preflights left out, one folder per
    host, `METHOD /path` names, repeated requests once, `http(s):` only; `Cookie` and browser-set headers dropped
    (forbidden for `fetch`), other headers through the shared credential rule; bodies by MIME type, multipart rows
    from `params` (files by base name), base64 bodies as binary without a name; responses never read.
    `src/shared/import/insomnia.ts`: one reader for v4 and v5 (`createReader`); v5 tree with `children` folders,
    `meta.sortKey` order, gRPC (`greq_`) and WebSocket (`ws-req_`) skipped, `scripts.afterResponse` through
    `scriptToCaptures` (`insomnia.` read as `pm.`), `preRequest` scripts counted; folder auth inherited (v4 too).
  - `parseImportAsync(text)` (new export): JSON as before, Insomnia v5 YAML through a dynamic `import('yaml')`
    (`yaml` 2.9, ISC, new dependency, external in the builds, so the host's bundler splits it out),
    `maxAliasCount: 100` against alias bombs. `parseImport` stays sync for JSON. The import dialog parses
    asynchronously (the last change wins).
  - Fixtures `chrome.har` and `insomnia-rest.v5.yaml`, written by hand in each format with fake values (as the v4
    fixtures; real exports still open). Tests: 6 HAR, 6 Insomnia v5 (one is the alias bomb).
  - Found, not changed: environment variable names that contain `auth` (`author`) are made secret on import, by the
    credential-name rule (`isCredentialHeader`). Safe, but surprising; a narrower rule for variable names is a
    possible later change.
  - Checks: lint, typecheck, 120 tests (3 skipped) and 27 on Vue 2.7, build (vue3 `index.js` 125.6 kB, 34.6 kB
    gzip), pack check (55 files, 119.7 kB). Both playgrounds in headless Chrome: HAR and v5 pasted into Import
    (previews, trees), `yaml` requested only on the YAML import, a HAR request opens in a REST tab, no fake secret
    in `localStorage`, no console warnings.
  - Later candidates (not started): Hoppscotch, OpenAPI 3 / Swagger 2, Thunder Client, Bruno.
- [x] **COL-17 Docs and release `0.2.0`.** Planned 2026-12-17. README (REST requests, file rows, CORS, `GET /info`,
  format version 2), CHANGELOG, peer range `^0.4.0`, a host check like COL-09.
  - 2026-12-21: README section "REST requests" (saved shape, files, credentials, CORS, server version), `GET /info` in
    the HTTP API table, import and export of REST requests (format version 2, credentials to placeholders, dynamic
    variables), security notes (files, no server-side sending). CHANGELOG `[0.2.0]`, version `0.2.0`. Checks: lint,
    typecheck, 108 + 27 tests (database contract suites in CI), build, pack check (54 files, 111.5 kB).
  - Host check 2026-12-22 (like COL-09), intelli-app-operations with core `0.4.0` from npm and this package's packed
    `0.2.0` (`npm install --no-save`) in `server/` and `nuxt/`; a second server (port 30021, MariaDB) and Nuxt dev
    (port 3011, `NUXT_BUILD_DIR`) beside the owner's running ones. Headless Chrome as an admin at
    `/admin/developer/explorer`: `GET /info` answers `http`; environment created and active; REST tab
    `{{base}}/{{faqPath}}` through the Nuxt `/api` proxy answered the FAQ JSON; rules on `status` and
    `headers.Content-Type` stored; `Ctrl+S` into a new collection; the tree shows `GET`; after a reload the request
    opens in a REST tab with its placeholders and sends again; a GraphQL tab still works; no console warnings. The
    test collection and environments were deleted from the host database afterwards.
  - Released `0.2.0` 2026-12-22 (tag `v0.2.0`, npm `latest`). intelli-app-operations `60bc5f376`: server and nuxt on
    `vue-graphql-explorer-collections` `^0.2.0`, nuxt on `vue-graphql-explorer` `^0.4.0`, from npm (server `tsc`,
    nuxt `nuxi typecheck` clean). Its running `nuxt dev` and `nest start --watch` must be restarted to load them.

Each step: lint, typecheck, tests on Vue 3 and Vue 2.7, server tests, both playgrounds in headless Chrome, CHANGELOG.

## Exit (1.0.0)

- `npm pack` installs into new Vite + Vue 3 and Vite + Vue 2.7 apps next to `vue-graphql-explorer`. In both: save a
  request, reopen it, use an environment placeholder, import a Postman export.
- The server entry runs the contract suite green on SQLite, PostgreSQL, MariaDB and MongoDB.
- No credential header and no secret value in the database, in localStorage under the explorer's keys, in an export
  file, or in any log, after a full session.
- A real host (NestJS + Nuxt) uses it on MariaDB (COL-09).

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
| COL-09 | First host integration (NestJS + Nuxt, MariaDB)   | done 2026-12-13 (with 0.1.0 from npm)                      |
| COL-10 | Docs                                              | done 2026-12-13                                            |
| COL-12 | REST: data model, server, `GET /info`             | done 2026-12-20 |
| COL-13 | REST: save and open (needs core EXP-18) | done 2026-12-21 (core `^0.4.0` from npm) |
| COL-14 | REST: environments, post-response rules           | done 2026-12-21                                            |
| COL-15 | REST: relay (optional)                            | later, not in 0.2.0 (owner, 2026-12-17)                    |
| COL-16 | REST: Postman and Insomnia import, format v2      | done 2026-12-21 (send test against the demo REST API) |
| COL-17 | REST: docs, release 0.2.0                         | done 2026-12-22 (`0.2.0` on npm; host on it)               |
| COL-18 | More import sources (HAR, Insomnia v5 first)      | HAR and Insomnia v5 done 2026-12-22; later candidates open |
