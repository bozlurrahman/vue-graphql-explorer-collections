# vue-graphql-explorer-collections

Collections plugin for [`vue-graphql-explorer`](https://github.com/bozlurrahman/vue-graphql-explorer), for Vue 2.7
and Vue 3:

- save requests (query, variables, headers, operation name) in collections and folders
- environments (`dev`, `staging`, `prod`) with `{{name}}` placeholders
- import Postman (v2.1, v2.0, environments) and Insomnia v4 exports, export to JSON
- optional Node server part, so a team shares one set of collections in SQLite (default), PostgreSQL,
  MySQL/MariaDB or MongoDB

> **Status: in development, not published yet.** Works with `vue-graphql-explorer` 0.3.0-beta.2: collections,
> folders, save with Ctrl+S, unsaved-changes dot, environments with `{{name}}` placeholders, post-response rules, and
> shared storage through the server part on SQLite, PostgreSQL, MySQL/MariaDB or MongoDB, import and export. Drag
> and drop comes next; the work plan is in [`docs/PLAN.md`](docs/PLAN.md).

## Usage

```ts
// browser
import { createCollectionsPlugin } from 'vue-graphql-explorer-collections';
import 'vue-graphql-explorer-collections/style.css';

const plugins = [createCollectionsPlugin({ url: '/explorer-collections' })]; // or { storage: 'local' }
// <GraphqlExplorer url="/graphql" :headers="headers" :plugins="plugins" />
```

```ts
// server (Express, Nest, Connect or plain node:http); SQLite needs `npm install better-sqlite3`
import { createCollectionsHandler, createStore } from 'vue-graphql-explorer-collections/server';

app.use(
  '/explorer-collections',
  createCollectionsHandler({
    store: createStore(process.env.GX_DATABASE_URL), // default sqlite:./graphql-explorer.db
    authorize: (req, action, workspaceId) => isAdmin(req), // required
  }),
);
```

- `authorize(req, action, workspaceId)` is required; the handler refuses to start without it. `action` is `'read'`
  or `'write'`; `workspaceId` is `null` only when a workspace is created. Return `false` to answer 403. The plugin
  sends the explorer's `headers` prop with every call, so the host's own auth works.
- Plain `node:http`: pass `basePath: '/explorer-collections'` and call the handler for that path.
- Database URLs for `createStore` (install only the driver you use):

  | URL                                                                       | Install          |
  | ------------------------------------------------------------------------- | ---------------- |
  | `sqlite:./graphql-explorer.db` (default), `sqlite::memory:`               | `better-sqlite3` |
  | `postgres://user:password@host:5432/db`                                   | `knex pg`        |
  | `mysql://user:password@host:3306/db` (MySQL 8, MariaDB 10.5+; `mariadb:`) | `knex mysql2`    |
  | `mongodb://host:27017/db`, `mongodb+srv://…` (database from the path)     | `mongodb`        |

- Tables (or MongoDB collections) start with `gx_` and are created on start. A database written by a newer version
  refuses to open.
- Writes must be `application/json`, so a cross-site form cannot post to the API. Bodies up to 1 MiB
  (`maxBodyBytes`).
- Two people saving the same request: the second gets a dialog to overwrite or load the saved version.

Credential headers are never saved (the server removes them too), and environment values marked secret never leave
the browser: the server stores the name with an empty value.

## Import and export

The import button in the API section reads a file (or pasted text) and shows what it holds before anything is saved.
Imported collections are added; nothing is replaced or merged.

- **Postman** collection v2.1 or v2.0: folders, requests with a GraphQL body or a JSON body with `query`, headers,
  Bearer and API-key auth (also inherited from folders and the collection) as headers, collection variables as an
  environment. A post-response (`test`) script that only stores response values
  (`pm.environment.set('token', pm.response.json().data.login.token)`) becomes a post-response rule; other scripts
  are not imported and are counted. Postman environment files become environments.
- **Insomnia** v4 export (JSON; Insomnia 8+: export as "Insomnia v4"): workspaces become collections, request
  groups folders; `{{ _.name }}` becomes `{{name}}`; base and sub environments become environments.
- **Own format** (`*.collections.json`, `"format": "vue-graphql-explorer-collections"`, `"version": 1`): from Export
  all (every collection and environment) or Export in a collection's menu. A team can commit the file and import it
  again.
- Requests that are not GraphQL are left out and listed. The request URL is not kept: the explorer sends every
  request to its own endpoint.
- Credential headers with a literal value (`Authorization: Bearer abc`, cookies, API keys) are left out of imports
  and exports; placeholders (`Bearer {{token}}`) stay. Variables with credential-like names (`token`, `apiKey`,
  `password`) and Postman secret variables become secret: their values stay in this browser. Exports never hold
  secret values.
- `parseImport(text)` and `buildExport(nodes, environments)` are exported from both entries for scripts.

## Try it

```bash
npm run setup && npm run build
npm run playground        # Vue 3 playground (opens on Vite's port); npm run playground:vue2 for Vue 2.7
```

The playgrounds save to the demo server (`/collections`, SQLite in memory; `GX_DATABASE_URL=sqlite:./x.db` keeps
the data in a file).

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md). Security problems: [`SECURITY.md`](SECURITY.md).

## Licence

[MIT](LICENSE)
