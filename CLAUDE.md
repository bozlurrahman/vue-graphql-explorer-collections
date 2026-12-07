# CLAUDE.md

`vue-graphql-explorer-collections`: collections plugin (saved requests, folders, environments, Postman and Insomnia
import) for [`vue-graphql-explorer`](../vue-graphql-explorer), Vue 2.7 and Vue 3, with an optional Node server part
(SQLite default, PostgreSQL, MySQL/MariaDB, MongoDB). Published to npm by the account `bozlur`. GitHub
`bozlurrahman/vue-graphql-explorer-collections` (remote via SSH alias `github-intelli`).

- Work plan and status: `docs/PLAN.md` (items COL-01 to COL-10). Update its status table with every step.
- The core repository is the sibling `/var/www/html/bysl/vue-graphql-explorer`. Its `CONTRIBUTING.md` code rules
  (one source for Vue 2.7 and Vue 3) apply here too. Its EXP-16 defines the plugin API this package uses.

## Commands

```bash
npm run setup                     # root (Vue 3) + toolchain/vue2 (Vue 2.7 compiler)
npm run lint && npm run typecheck && npm test && npm run test:vue2 && npm run build && npm run pack:check
npm run playground                # demo server (:4100) + Vue 3 playground (playground:vue2 for Vue 2.7)
```

## Layout

- `src/index.ts`: browser entry. `src/browser/`: plugin definition, panel, adapters (Vue 2.7 + Vue 3).
- `src/server/`: Node entry `/server` (no Vue, no DOM). `src/shared/types.ts`: data model, published as `/types`.
- `vite.config.ts`: `--mode vue3` / `--mode vue2` / `--mode server`. `toolchain/vue2/`: Vue 2.7 compiler.
- Contributor rules: `CONTRIBUTING.md`.

## Rules

- Use only the public `vue-graphql-explorer/plugin` entry. Never import core internals. A missing API is a core
  issue, not a workaround here.
- `vue-graphql-explorer` is a peer dependency. `npm link` or `file:` paths to the core are never committed.
- No Nuxt imports, no project URLs, no secrets. Everything the host knows comes in through options.
- Never log or store credential headers or secret environment values (core EXP-06).
- The server handler never runs without `authorize`.
- Check changes in both playgrounds; Vue 2 runtime bugs do not show in the Vue 3 build.
