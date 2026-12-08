# vue-graphql-explorer-collections

Collections plugin for [`vue-graphql-explorer`](https://github.com/bozlurrahman/vue-graphql-explorer), for Vue 2.7
and Vue 3:

- save requests (query, variables, headers, operation name) in collections and folders
- environments (`dev`, `staging`, `prod`) with `{{name}}` placeholders
- import Postman v2.1 and Insomnia v4 exports, export to JSON
- optional Node server part, so a team shares one set of collections in SQLite (default), PostgreSQL,
  MySQL/MariaDB or MongoDB

> **Status: in development, not published yet.** Works with `vue-graphql-explorer` 0.3.0-beta.1 and local storage
> (one browser): collections, folders, save with Ctrl+S, unsaved-changes dot, environments with `{{name}}`
> placeholders. The server part and import come next; the work plan is in [`docs/PLAN.md`](docs/PLAN.md).

## Planned usage

```ts
// browser
import { createCollectionsPlugin } from 'vue-graphql-explorer-collections';
import 'vue-graphql-explorer-collections/style.css';

const plugins = [createCollectionsPlugin({ url: '/explorer-collections' })]; // or { storage: 'local' }
// <GraphqlExplorer url="/graphql" :headers="headers" :plugins="plugins" />
```

```ts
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

Credential headers are never saved, and environment values marked secret never leave the browser.

## Try it

```bash
npm run setup && npm run build
npm run playground        # Vue 3 playground (opens on Vite's port); npm run playground:vue2 for Vue 2.7
```

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md). Security problems: [`SECURITY.md`](SECURITY.md).

## Licence

[MIT](LICENSE)
