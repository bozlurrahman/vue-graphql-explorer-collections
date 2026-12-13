# Contributing

Thank you for helping with `vue-graphql-explorer-collections`. Bug reports, ideas, documentation fixes and code are
all welcome.

- **Found a bug?** [Open an issue](https://github.com/bozlurrahman/vue-graphql-explorer-collections/issues/new).
  Say which Vue version (2.7 or 3), which browser, which database (if the server part is involved), and give the
  steps to reproduce it.
- **Have an idea?** Open an issue first, so we can agree on the approach before you write code.
- **Found a security problem?** Do not open a public issue. See [`SECURITY.md`](SECURITY.md).
- **A problem in the explorer itself** (not in collections)? Report it in
  [`vue-graphql-explorer`](https://github.com/bozlurrahman/vue-graphql-explorer/issues).

By contributing, you agree that your work is released under the project's [MIT licence](LICENSE).

## What you need

- Node.js 22 (what CI uses) and npm 10. The published package supports Node 18 and later, but develop on 22.
- Git and a GitHub account.

## Get started

```bash
git clone https://github.com/<your-user>/vue-graphql-explorer-collections.git
cd vue-graphql-explorer-collections
npm run setup        # installs the root (Vue 3) and toolchain/vue2 (the Vue 2.7 compiler)
npm run build        # dist/vue3, dist/vue2, dist/server and dist/types
npm run playground   # demo GraphQL server on :4100 + Vue 3 playground; `npm run playground:vue2` for Vue 2.7
```

The playgrounds use the published `vue-graphql-explorer` and this repository's build (run `npm run build` after a
change). The demo server answers `POST /graphql` with a small books API and serves the collections handler at
`/collections` (from `dist/server`, on SQLite in memory). It keeps nothing between restarts. `PORT=4101` runs it
elsewhere; start the playground with `DEMO_SERVER=http://localhost:4101` then.

## Project layout

| Path              | What it is                                                                         |
| ----------------- | ---------------------------------------------------------------------------------- |
| `src/index.ts`    | Browser entry: `createCollectionsPlugin`, types                                    |
| `src/browser/`    | Plugin definition, panel and dialogs, client adapters (Vue 2.7 + Vue 3)            |
| `src/server/`     | Node entry `/server`: request handler and database stores (no Vue, no DOM)         |
| `src/shared/`     | Data model types (`/types`) and code both sides use (no Vue, no DOM, no Node APIs) |
| `test/`           | Vitest: unit and server tests, `test/component/` for component tests on both Vues  |
| `toolchain/vue2/` | Vue 2.7 compiler and test setup, with its own `node_modules`                       |
| `scripts/`        | Picking the Vue build on install, pack checks, release guard                       |

`src/` is built three times: `vite build --mode vue3`, `--mode vue2` (browser entry) and `--mode server` (Node
entry). On install, `scripts/postinstall.mjs` points `dist/index.js` at the build that matches the host's `vue`.

## Before you open a pull request

Run all of these; CI runs the same:

```bash
npm run lint
npm run typecheck
npm test               # Vue 3: unit, server and component tests
npm run test:vue2      # Vue 2.7: the same component tests
npm run build
npm run pack:check     # after build: what npm would publish
npm run format         # Prettier
```

Also check:

- [ ] Store changes: run the contract suite on every database (see "Database tests" below). CI does it with
      service containers.
- [ ] New behaviour has tests. Component tests in `test/component/` run on Vue 3 and Vue 2.7; use only the wrapper
      methods both Test Utils versions share (`test/component/types.ts`). Store changes pass the contract suite on
      every database.
- [ ] A user-visible change has an entry under `## [Unreleased]` in [`CHANGELOG.md`](CHANGELOG.md).
- [ ] If you changed dependencies, `package-lock.json` (and `toolchain/vue2/package-lock.json`) is committed.

## Database tests

Run the store contract suite locally against empty databases you can drop tables in (Docker, for example):

```bash
GX_TEST_POSTGRES_URL=postgres://postgres:gx@localhost:5432/gx \
GX_TEST_MYSQL_URL="mysql://root:gx@localhost:3306/gx?allowPublicKeyRetrieval=true" \
GX_TEST_MONGODB_URL=mongodb://localhost:27017/gx_test npm run test:server
```

Each test drops the `gx_` tables or collections first, so never point these at a database with real data. MySQL 8
without TLS needs `allowPublicKeyRetrieval=true` (see the README); MariaDB does not.

## Rules

- **Only the public plugin API.** Import from `vue-graphql-explorer/plugin`, never from explorer internals. If the
  API lacks something, open an issue in `vue-graphql-explorer`. ESLint enforces this.
- **Explorer as a peer.** `vue-graphql-explorer` is a peer dependency. Never commit `npm link` or `file:` paths to
  it; link it only on your machine.
- **Shared source for Vue 2.7 and Vue 3.** The rules in the explorer's
  [`CONTRIBUTING.md`](https://github.com/bozlurrahman/vue-graphql-explorer/blob/main/CONTRIBUTING.md#rules-for-the-shared-source-vue-27--vue-3)
  apply to `src/browser/` unchanged: `vue-demi` imports, one root element, no `Teleport` (use `v-portal`), no
  `defineModel`, props declared in the same file, `<style scoped>`. Class names here start with `gx-`.
- **Server and shared code** use no Vue and no DOM; shared code uses no Node APIs either.
- **Security:**
  - Never log or store credential headers or secret environment values.
  - The server handler never runs without `authorize`.
  - Database access only with bound parameters, never by building SQL or queries from strings.
  - Imported files are data: validate their shape and never render their text as HTML.
- **No project-specific code:** no Nuxt imports, URLs or secrets. Everything the host knows comes in through
  options.

## Good to know

- `vitest` is pinned to `~4.0` (`vitest@4.1` makes npm 10.9 crash with
  `Cannot read properties of null (reading 'edgesOut')`).
- The maintainers' work plan is in [`docs/PLAN.md`](docs/PLAN.md).
- **README pictures.** `npm run media` records `docs/media/` (the GIF and screenshots in the README) from the Vue 3
  playground and a demo server on its own ports, after seeding demo collections and environments. It needs Node 22,
  Google Chrome or Chromium, ffmpeg and a built `dist/`. Run it after a visible UI change. If a step can no longer
  find its element, the script saves a screenshot of the page.

## Releases (maintainers)

The same process as the explorer: `.github/workflows/release.yml` publishes on a `v*` tag with npm provenance, and
`prepublishOnly` refuses outside that workflow. A version with a hyphen goes to the `next` dist-tag.

1. Move the `[Unreleased]` entries in `CHANGELOG.md` to a new `## [x.y.z] - YYYY-MM-DD` section.
2. `npm version x.y.z --no-git-tag-version`.
3. `npm run build && npm run pack:check`.
4. Commit, then `git tag vx.y.z && git push origin main vx.y.z`.

One-time setup: GitHub environment `npm` with the secret `NPM_TOKEN` (granular token of the account `bozlur`). npm
can limit a token only to packages that exist, so the first publish (`0.1.0`) needs a short-lived token with publish
rights on all packages; replace it afterwards with one limited to `vue-graphql-explorer-collections`, or use npm
trusted publishing (OIDC).
