# vue-graphql-explorer-collections

Postman-style collections for [`vue-graphql-explorer`](https://github.com/bozlurrahman/vue-graphql-explorer), the
GraphiQL-style explorer for Vue 2.7 and Vue 3. Save GraphQL and REST requests in collections and folders, switch environments, keep a
login token with a post-response rule, import from Postman or Insomnia, and share it all with your team through an
optional Node server part.

Status: 0.x. Minor versions may break the API; see [`CHANGELOG.md`](CHANGELOG.md). Needs `vue-graphql-explorer` 0.4
(plugin API version 1, REST tabs). Plan and status: [`docs/PLAN.md`](docs/PLAN.md).

![Pick an environment, log in, and the token goes into the environment; the next request uses it](https://raw.githubusercontent.com/bozlurrahman/vue-graphql-explorer-collections/main/docs/media/collections.gif)

## Features

**Collections.** Collections, folders and saved requests in a tree beside the editor: GraphQL (query, variables,
headers, operation name) and REST (method, URL, headers, body, form rows). Open one in a tab, rename, duplicate, move with drag and drop, search by name.

![Collections panel with folders and saved requests, a request open and run](https://raw.githubusercontent.com/bozlurrahman/vue-graphql-explorer-collections/main/docs/media/collections.png)

**Save.** <kbd>Ctrl</kbd>+<kbd>S</kbd> saves the tab back to its request or asks where to put a new one. Credential
headers are never saved; a placeholder such as `Bearer {{token}}` is.

![Save request dialog: name, target collection, note that credential headers are not saved](https://raw.githubusercontent.com/bozlurrahman/vue-graphql-explorer-collections/main/docs/media/save.png)

**Environments.** `dev`, `staging`, `prod`: `{{name}}` in variables and headers (REST requests: also the URL, the
body and form rows) takes the active environment's value when the request is sent. Secret values stay in this browser.

![Environments dialog with variables and a secret flag](https://raw.githubusercontent.com/bozlurrahman/vue-graphql-explorer-collections/main/docs/media/environments.png)

**Post-response rules.** After a response, store a value (`data.login.token`; REST: `body.token`,
`headers.x-request-id`, `status`) in the active environment. Rules, not
scripts: a shared request never runs someone else's code.

![Post-response rule storing data.login.token in the token variable](https://raw.githubusercontent.com/bozlurrahman/vue-graphql-explorer-collections/main/docs/media/rules.png)

**REST requests.** The plugin turns on the explorer's REST tabs: method, URL, a JSON, text, XML, form-data,
URL-encoded or binary body, and the response status and headers. Save, open, environments and post-response rules
work as for GraphQL. See [REST requests](#rest-requests).

**Import and export.** Postman collections (v2.1, v2.0) and environments, Insomnia exports (v4 JSON, v5 YAML), HAR
recordings from the browser's developer tools, and this package's own JSON export, GraphQL and REST requests alike. A preview lists what is added and what is left out.

![Import dialog previewing a Postman collection](https://raw.githubusercontent.com/bozlurrahman/vue-graphql-explorer-collections/main/docs/media/import.png)

**Team storage.** In the browser (`localStorage`) or on your server: a handler for Express, Nest or `node:http` with
SQLite (default), PostgreSQL, MySQL/MariaDB or MongoDB, behind your own `authorize` check. Two people saving the same
request get a conflict dialog, not a silent overwrite.

It is also the official example of a plugin built only on the explorer's public plugin API: see
[How it uses the plugin API](#how-it-uses-the-plugin-api). The pictures show the playground and its demo server (see
[Try it](#try-it)).

## Contents

- [Features](#features)
- [Install](#install)
- [Browser](#browser)
- [Using the panel](#using-the-panel)
- [REST requests](#rest-requests)
- [Server](#server)
- [Your own storage (adapter)](#your-own-storage-adapter)
- [Import and export](#import-and-export)
- [Security](#security)
- [How it uses the plugin API](#how-it-uses-the-plugin-api)
- [Try it](#try-it)

## Install

```bash
npm install vue-graphql-explorer vue-graphql-explorer-collections
```

The browser part needs `vue` (`^2.7.0 || ^3.3.0`) and `vue-graphql-explorer` (`^0.4.0`), which the host has
already. The server part needs neither (they are optional peers, so a server-only install does not pull Vue in), only
one database driver (see [Database URLs](#database-urls)).

**Vue 2.7 or Vue 3.** The package holds two builds. On install it picks the one that matches your `vue`, the same way
as `vue-graphql-explorer`. To pick by hand:

- import `vue-graphql-explorer-collections/vue2` or `/vue3` (and `/vue2/style.css` or `/vue3/style.css`), or
- run `npx vue-graphql-explorer-collections-switch 2` (or `3`), for example after you change `vue` without a new
  install.

Use the same Vue build of both packages. The Vue 2 build imports `vue-graphql-explorer/vue2/plugin` and the Vue 3
build `vue-graphql-explorer/vue3/plugin`, so a forced switch of one package cannot mix them.

## Browser

```ts
import { createCollectionsPlugin } from 'vue-graphql-explorer-collections';
import 'vue-graphql-explorer-collections/style.css';

const plugins = [createCollectionsPlugin({ url: '/explorer-collections' })];
```

```vue
<GraphqlExplorer url="/graphql" :headers="headers" :plugins="plugins" />
```

`createCollectionsPlugin(options)` takes exactly one of these options:

| Option             | Where collections are stored                                                                       |
| ------------------ | -------------------------------------------------------------------------------------------------- |
| `url: string`      | The [server part](#server) mounted at this URL (same origin, or CORS). Shared by everyone allowed. |
| `storage: 'local'` | This browser only, in the explorer's `localStorage`. For trying it out and for tests.              |
| `adapter`          | Your own storage: an object that implements [`CollectionsAdapter`](#your-own-storage-adapter).     |

With `url`, every call sends the explorer's `headers` prop (`api.host.getHeaders()`), so your own auth works
unchanged. The plugin never stores those headers.

Pass the plugins array once: the explorer reads `plugins` when it mounts. The plugin opens the first workspace the
server lists for the user (1.0 has shared workspaces only; `authorize` decides who sees which one).

The browser entry also exports `createLocalAdapter`, `createHttpAdapter`, `ConflictError`, `parseImport`,
`buildExport`, `exportFileName` and the data model types (also in `vue-graphql-explorer-collections/types`).

## Using the panel

The plugin adds a **Collections** panel to the explorer's sidebar.

- **Save.** `Ctrl+S` (anywhere), or the save button after the Execute button while the panel is open. A tab that was
  opened from a saved request saves back to it; a new tab asks for a name and a collection or folder. A dot on a tab
  shows unsaved changes.
- **Open.** Click a request in the tree. A request that is open already gets focus instead of a second tab.
- **Organise.** The row menu creates, renames, duplicates and deletes collections, folders and requests. Drag a row
  to reorder it or to move it into another folder or collection (mouse and pen; a touch drag scrolls). A line or a
  frame shows where it goes, a closed folder opens while you hover over it, and Escape cancels. With the keyboard:
  Move up and Move down in the row menu. Search filters the tree.
- **Environments.** The Environment section under the tree lists the environments: click one to make it active, edit
  it, or add one with +. Write `{{name}}` in variables or headers, and in a REST request also in the URL, a text body
  (JSON, text, XML) and the keys and values of enabled form rows. The value of the active environment goes in when
  the request is sent; the editors keep the placeholder. A REST body is raw text, so a placeholder may stand anywhere
  (`{"id": {{id}}}`); in GraphQL variables it goes inside a JSON string. An unknown name, a secret without a value in
  this browser, or a Postman dynamic variable such as `{{$guid}}` stops the request with a message. Mark a variable
  secret to keep its value in this browser only.
- **Post-response rules.** The button next to the save button opens the rules of the current request: after a
  response, store the value at a path (`data.login.token`, `data.items[0].id`) in a variable of the active
  environment. A REST rule starts at `body` (the parsed JSON, or the text), `headers` (any case: `headers.X-Request-Id`)
  or `status`: `body.token`, `headers.x-request-id`. A cross-origin API must list a header in
  `Access-Control-Expose-Headers` for the browser to read it. A notice names the changed variables, never their values. Rules are data, not scripts, so a shared
  request never runs someone else's code in your browser.
- **Conflicts.** When someone else saved the same request first, a dialog asks whether to overwrite their version or
  load it.

## REST requests

The plugin declares `rest: true`, so the explorer's REST tabs are on while it is installed (`vue-graphql-explorer`
0.4). The add-tab button then offers a GraphQL or a REST request.

- **Saved shape.** A REST request (`type: 'http'`) keeps the method, URL, headers, body type, body, form rows and
  post-response rules. GraphQL requests keep the shape from 0.1. Tree rows show a REST request's method.
- **Files.** A file row in a form-data body, and a binary body, keep only the file's name, never its content: a
  file cannot be shared through the server or an export. After opening such a request, a note asks for the file
  again; sending with a file row still empty stops with "Choose a file for `avatar`".
- **Credentials.** Saving removes literal credentials from the headers, the URL query (`?api_key=...`) and text form
  rows with a credential-like name. Placeholders stay: write `{{token}}`. The save dialog says what was removed.
- **Environments and rules.** See [Using the panel](#using-the-panel): `{{name}}` in the URL, headers, body and form
  rows; rules on `body`, `headers` and `status`.
- **CORS.** The browser sends REST requests itself, with `fetch`. An API on another origin must allow this page's
  origin (CORS), and must list a response header in `Access-Control-Expose-Headers` for a rule to read it. When a
  request fails before a response, the response pane names CORS as a likely cause. The host's `headers` prop goes
  only to the explorer's own `url` origin, never to other APIs.
- **Server version.** A 0.1 server would drop the REST fields without an error. The browser asks the server's
  `GET /info` once and refuses a REST save to a server without the `http` feature, with a message to upgrade the
  server package. An import into such a server offers "Import GraphQL requests only". Upgrade the server and the
  browser package together; no database migration is needed.

## Server

```ts
// Express, Connect, Nest (on Express) or plain node:http
import { createCollectionsHandler, createStore } from 'vue-graphql-explorer-collections/server';

app.use(
  '/explorer-collections',
  createCollectionsHandler({
    store: createStore(process.env.GX_DATABASE_URL), // default: sqlite:./graphql-explorer.db
    authorize: (req, action, workspaceId) => isAdmin(req), // required
  }),
);
```

The server entry is ESM for Node 18 and later, without Vue and without a DOM. A CommonJS server (NestJS compiled
with `"module": "commonjs"`) can `import` it too: TypeScript finds the types without `moduleResolution: "node16"`,
and Node 20.19+ or 22.12+ loads the ES module through `require()`.

### Handler options

`createCollectionsHandler(options)` returns `(req, res, next?) => void`. Unknown paths call `next()`, or answer 404
without `next`.

| Option         | Type                                                        | Default | Notes                                                                                                                                                               |
| -------------- | ----------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `store`        | `CollectionStore \| Promise<CollectionStore>`               | none    | Required. From `createStore(url)`, or your own object that implements `CollectionStore`.                                                                            |
| `authorize`    | `(req, action, workspaceId) => boolean \| Promise<boolean>` | none    | Required: the handler throws on start without it. `action` is `'read'` or `'write'`. `workspaceId` is `null` only when a workspace is created. `false` answers 403. |
| `basePath`     | `string`                                                    | none    | Prefix to remove from `req.url`, for plain `node:http`. Express and Connect remove the mount path themselves.                                                       |
| `maxBodyBytes` | `number`                                                    | 1 MiB   | Largest accepted request body (413 above it).                                                                                                                       |

`authorize` gets every request, per workspace and action. The workspace list shows only the workspaces where
`authorize(req, 'read', id)` is true. A body parser that runs before the handler (`express.json()`) is fine.

Plain `node:http`:

```ts
const handler = createCollectionsHandler({ store, authorize, basePath: '/explorer-collections' });
createServer((req, res) => {
  if (req.url?.startsWith('/explorer-collections')) return handler(req, res);
  // ...
});
```

Nest: mount it in `main.ts` with `app.use('/explorer-collections', handler)`, and decide in `authorize` from the
request (your session or JWT check), the same way as your guards.

### Database URLs

`createStore(url)` opens the store for the URL. Install only the driver you use; a missing driver gives an error that
names the package.

| URL                                                                       | Install          |
| ------------------------------------------------------------------------- | ---------------- |
| `sqlite:./graphql-explorer.db` (default), `sqlite::memory:`               | `better-sqlite3` |
| `postgres://user:password@host:5432/db`                                   | `knex pg`        |
| `mysql://user:password@host:3306/db` (MySQL 8, MariaDB 10.5+; `mariadb:`) | `knex mysql2`    |
| `mongodb://host:27017/db`, `mongodb+srv://…` (database from the path)     | `mongodb`        |

- Tables (or MongoDB collections) start with `gx_` and are created on start, with one workspace, "Team
  collections". A database written by a newer version of this package refuses to open.
- MySQL 8 users with `caching_sha2_password` (the default) need the server's RSA key when the connection has no TLS,
  and `mysql2` 3.x does not fetch it on its own: the store then fails with "Server requested authentication using
  caching_sha2_password". Connect over TLS (the `ssl` option of `mysql2`), or, on a trusted network only,
  add `?allowPublicKeyRetrieval=true`. Query parameters of the URL are passed to `mysql2` as options.
- One driver by name: `createSqliteStore(filename)`, `createSqlStore('pg' | 'mysql2', url)`, `createMongoStore(url)`.
- `parseImport`, `buildExport` and `createTrees` are exported here too, for scripts that seed or back up a database.

### HTTP API

The browser's HTTP adapter uses these routes, relative to the mount path. Everything is JSON. Writes must send
`content-type: application/json` (415 otherwise).

| Method and path                     | Body or query                                  | Action              |
| ----------------------------------- | ---------------------------------------------- | ------------------- |
| `GET /info`                         |                                                | none                |
| `GET /workspaces`                   |                                                | read, per workspace |
| `POST /workspaces`                  | `{ name }`                                     | write (`null`)      |
| `GET /nodes?workspaceId=`           |                                                | read                |
| `POST /nodes`                       | `NewNode`                                      | write               |
| `PATCH /nodes/:id`                  | `NodeChanges` and `version`                    | write               |
| `DELETE /nodes/:id?version=`        |                                                | write               |
| `POST /import`                      | `{ workspaceId, collections: PortableNode[] }` | write               |
| `GET /environments?workspaceId=`    |                                                | read                |
| `POST /environments`                | `{ workspaceId, name, variables }`             | write               |
| `PATCH /environments/:id`           | `EnvironmentChanges` and `version`             | write               |
| `DELETE /environments/:id?version=` |                                                | write               |

`GET /info` answers `{ features: ['http'] }` (REST requests supported) without asking `authorize`; it holds no
data. A write with an older `version` answers 409 with `{ current }`, the stored item (or `null` when it was deleted).
Errors answer `{ error }`. Every answer has `cache-control: no-store`.

## Your own storage (adapter)

Pass `adapter` to keep collections in your own backend, for example your GraphQL API. All methods return promises.

```ts
import { ConflictError, type CollectionsAdapter } from 'vue-graphql-explorer-collections';

const adapter: CollectionsAdapter = {
  listWorkspaces,
  listNodes,
  createNode,
  updateNode,
  removeNode,
  listEnvironments,
  createEnvironment,
  updateEnvironment,
  removeEnvironment,
  importNodes, // optional: whole collections in one call; without it the plugin calls createNode per item
};
createCollectionsPlugin({ adapter });
```

- `updateNode`, `removeNode`, `updateEnvironment` and `removeEnvironment` get the `version` the browser has. When
  it is not the stored version, throw `new ConflictError(current)` (`current` is the stored item, or `null`), and
  the conflict dialog opens. Increase `version` on every save.
- `removeNode` removes everything below the node too.
- A move changes only `parentId` and `position` (a number; siblings are listed by ascending `position`).
- Remove credential headers and secret values on your side as well (see [Security](#security)).

## Import and export

The import button in the panel reads a file (or pasted text) and shows what it holds before anything is saved.
Imported collections are added; nothing is replaced or merged.

- **Postman** collection v2.1 or v2.0: folders; requests with a GraphQL body (or a JSON body with `query`) become
  GraphQL requests, all others REST requests (method, URL with path variables and enabled query parameters, every
  body type, form rows, files by name only). Bearer, API-key (header or query) and Basic auth, also inherited from
  folders and the collection, become headers or query parameters. Collection variables become an environment. A
  post-response (`test`) script that only stores response values
  (`pm.environment.set('token', pm.response.json().data.login.token)`, `pm.response.headers.get('X-Request-Id')`,
  `pm.response.code`) becomes a post-response rule; its variables become secret. Other scripts are not imported and
  are counted. Postman environment files become environments.
- **Insomnia** v4 export (JSON) or v5 export (YAML, Insomnia 11+): workspaces (v4) or the file (v5) become
  collections, request groups folders; `{{ _.name }}` becomes `{{name}}`; a request without its own auth takes its
  folder's; base and sub environments become environments. A v5 after-response script that only stores response
  values (`insomnia.environment.set('token', insomnia.response.json().token)`) becomes a post-response rule. The YAML
  parser ([`yaml`](https://www.npmjs.com/package/yaml)) loads only when a YAML file is imported.
- **HAR** 1.2 (DevTools "Save all as HAR", proxies): the API calls of a recording, one folder per host, named
  `METHOD /path`; repeated requests once. Page loads (documents, scripts, styles, images, fonts), CORS preflights,
  cookies and headers the browser sets itself (`Host`, `Origin`, `User-Agent`, `Sec-*`, ...) are left out, and
  responses are never read. A HAR holds live sessions: literal credentials become placeholders as below, cookies
  are always dropped.
- **Own format** (`*.collections.json`, `"format": "vue-graphql-explorer-collections"`): from Export all (every
  collection and environment) or Export in a collection's menu. A team can commit the file and import it again.
  `"version": 2` when the file holds a REST request, `1` otherwise; a 0.1 plugin refuses a version 2 file as "newer"
  instead of losing requests.
- Left out and listed: unknown body types and methods, gRPC and WebSocket requests. A GraphQL request's URL is not
  kept: the explorer sends GraphQL to its own endpoint.
- A literal credential (an `Authorization` or API-key header, a cookie, a credential-like URL query parameter or
  text form row) becomes a placeholder (`Bearer {{token}}`, `{{x_api_key}}`) with an empty secret variable in the
  imported environment; Basic auth becomes `Basic {{basicAuth}}` (put the Base64 of `user:password` there).
  Variables with credential-like names (`token`, `apiKey`, `password`) and Postman secret variables become secret:
  their values stay in this browser. Exports never hold secret values or literal credentials.
- Postman dynamic variables (`{{$guid}}`, `{{$timestamp}}`) are imported as written; sending such a request stops
  with a message until you replace them.
- `parseImport(text)` (JSON files), `parseImportAsync(text)` (also Insomnia v5 YAML) and
  `buildExport(nodes, environments)` are exported from both entries for scripts.

## Security

- **Credential headers are never saved.** `Authorization`, `Cookie` and headers whose name looks like a credential
  (`token`, `api-key`, `session`, ...) are removed before a save, in the browser and again on the server. For REST
  requests also credential-like URL query parameters and text form rows. A header
  whose value is only a placeholder (`Bearer {{token}}`) is kept, because it holds no secret.
- **Secret environment values stay in the browser**, in the plugin's own storage. The adapter and the server get the
  name with an empty value.
- **The server never runs open.** `authorize` is required and is asked for every request, per workspace and action.
- **No cross-site writes.** Writes must be `application/json`, which a cross-site form cannot send without a CORS
  preflight. Bodies are size-limited, input is checked, and trees are limited in depth.
- **Nothing is logged.** The handler and the plugin do not log requests, headers or values.
- **The host's headers** (`headers` prop) go only to your collections URL, and are never stored.
- **Shared requests run no code.** Post-response rules are paths, not scripts.
- **Files are never stored or shared.** Only file names are saved.
- **No server-side sending.** REST requests go from the browser, so the server part never fetches URLs that users
  type (no server-side request forgery).

Report security problems as described in [`SECURITY.md`](SECURITY.md), not in a public issue.

## How it uses the plugin API

This package imports only from `vue-graphql-explorer/plugin` (plugin API version 1), never from explorer internals.
If you write your own plugin, these are the parts it uses, in [`src/browser/plugin.ts`](src/browser/plugin.ts):

| Plugin API                                                               | Used for                                                                                            |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `defineExplorerPlugin({ id, title, icon, apiVersion: 1, panel, setup })` | The Collections panel in the sidebar; `setup` wires the rest.                                       |
| `api.ui.addHeaderItem(component)`                                        | Environment menu, save dialog, post-response dialog, conflict dialog.                               |
| `api.ui.addToolbarItem({ id, icon, run, visible })`                      | Save and post-response buttons after Execute, only while the panel is open (`api.ui.visiblePanel`). |
| `api.ui.addCommand({ keys: 'Ctrl+S', run })`                             | Save from anywhere.                                                                                 |
| `api.ui.notify(message)`                                                 | Saved, imported, conflict and error notices.                                                        |
| `api.tabs.list`, `active`, `open`, `update`, `setBadge`                  | Open a saved request in a tab (`meta` links the tab to its saved request), the unsaved-changes dot. |
| `api.requests.onBeforeRequest(fn)`                                       | Fill `{{name}}` placeholders from the active environment. The editors keep the placeholders.        |
| `api.requests.onAfterResponse(fn)`                                       | Post-response rules.                                                                                |
| `api.storage`                                                            | Local collections, the active environment and secret values, under the explorer's storage key.      |
| `api.host.getHeaders()`                                                  | The host's auth headers for the HTTP adapter.                                                       |
| `stripCredentialHeaders(text)`                                           | Remove credential headers before a save.                                                            |
| `ExplorerTree`, `ExplorerDialog`, `UnStyledButton`, icons                | The tree, dialogs and buttons, in the explorer's theme, in Vue 2.7 and Vue 3.                       |

How the package is built, for plugin authors:

- One source for Vue 2.7 and Vue 3. `.vue` files import from `vue-demi`. Vite builds it twice (`--mode vue3`,
  `--mode vue2`, with the Vue 2.7 compiler in `toolchain/vue2/`), and each build imports the matching
  `vue-graphql-explorer/vue3/plugin` or `/vue2/plugin`. `scripts/postinstall.mjs` picks the build from the host's
  `vue`.
- `vue-graphql-explorer` is a peer dependency, so the host has one copy of the explorer.
- Component tests run on both Vue versions (`npm test`, `npm run test:vue2`).
- Drag and drop finds the tree rows by ARIA role (`treeitem`) in render order, with native pointer listeners around
  `ExplorerTree`. A documented drag API on `ExplorerTree` may come to the core later.

## Try it

```bash
npm run setup && npm run build
npm run playground        # Vue 3 playground (opens on Vite's port); npm run playground:vue2 for Vue 2.7
```

The playgrounds save to the demo server (`/collections`, SQLite in memory; `GX_DATABASE_URL=sqlite:./x.db` keeps
the data in a file). The demo GraphQL API has `login(name, password: "demo")`; send its token as
`Authorization: Bearer <token>` to try the host's auth. For REST requests the demo server has a small API at `/api`
(CORS open, so it also works cross-origin, on the demo server's own port): `GET /api/books`, `GET /api/books/:id`,
`POST /api/login` (`{ "name": "...", "password": "demo" }`, returns `{ token }`), `GET /api/me` and `POST /api/books`
(both with `Authorization: Bearer <token>`), and `POST /api/upload` (form-data, URL-encoded or binary; answers with
names and sizes only). Every answer carries an `x-request-id` header. `npm run media` records the README pictures from the Vue 3
playground (Chrome and ffmpeg needed).

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md). Security problems: [`SECURITY.md`](SECURITY.md).

## Licence

[MIT](LICENSE)
