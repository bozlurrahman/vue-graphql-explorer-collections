# Changelog

All notable changes to this package. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the package uses [Semantic Versioning](https://semver.org/). While the version is 0.x, a minor version may
contain breaking changes; they are listed under **Breaking**.

## [Unreleased]

### Added

- Project scaffold: Vue 2.7 and Vue 3 browser builds, Node server build, types, tests on both Vue versions, CI.
- Collections panel (needs `vue-graphql-explorer` 0.3, plugin API 1): a tree of collections, folders and saved
  requests with new, rename, duplicate, move, delete (with a confirmation) and search by name.
- Save with Ctrl+S or the Save button next to the tabs: a tab with a saved request is updated in place, any other
  tab opens the save dialog (name, target collection or folder, or a new collection). Credential headers are never
  saved; the dialog says so when it drops them.
- A dot on the tab title while the tab differs from its saved request.
- Opening a saved request focuses the tab that already holds it, or opens a new tab.
- Local storage adapter (`createCollectionsPlugin({ storage: 'local' })`) and the `CollectionsAdapter` interface
  for a host's own storage (`{ adapter }`). The server adapter (`{ url }`) comes with the server entry.
