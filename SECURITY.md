# Security policy

## Reporting a vulnerability

Please do not report security problems in public issues or pull requests.

Report them privately through GitHub:
[Report a vulnerability](https://github.com/bozlurrahman/vue-graphql-explorer-collections/security/advisories/new). Include
the steps to reproduce, the affected version, and the impact you expect.

We aim to:

- acknowledge a report within 7 days
- agree on a fix and a release date with you
- credit you in the release notes, unless you prefer not to be named

## Supported versions

Only the latest published version gets security fixes. While the package is 0.x, upgrade to the newest minor
version.

## Scope

The plugin runs in the host application's page, and its server part runs in the host's server and stores data in
the host's database. Reports we are especially interested in:

- **Credentials:** credential headers or secret environment values written to the database, `localStorage`, an
  export file or a log.
- **Access control:** any request to the server part that reads or changes data without `authorize` allowing it.
- **Injection:** SQL or NoSQL injection through the server part; script running from saved names, descriptions or
  imported files.
- **Published package:** anything in the npm tarball that should not be there.
