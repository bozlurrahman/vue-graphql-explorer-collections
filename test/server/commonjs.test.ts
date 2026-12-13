// CommonJS hosts (a NestJS server compiled with `module: commonjs`) load the server entry with `require()`.
// Node 20.19+ and 22.12+ load an ES module that way; the `default` export condition lets them find it.
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const built = existsSync(new URL('../../dist/server/index.js', import.meta.url));

describe.skipIf(!built)('server entry from CommonJS', () => {
  it('loads with require()', () => {
    const require = createRequire(import.meta.url);
    const server = require('vue-graphql-explorer-collections/server') as Record<string, unknown>;
    expect(typeof server.createCollectionsHandler).toBe('function');
    expect(typeof server.createStore).toBe('function');
  });

  it('has types for resolvers that ignore `exports` (TypeScript moduleResolution node10)', () => {
    const require = createRequire(import.meta.url);
    const pkg = require('../../package.json') as { typesVersions: Record<string, Record<string, string[]>> };
    for (const target of Object.values(pkg.typesVersions['*']!).flat()) {
      expect(existsSync(new URL(`../../${target}`, import.meta.url))).toBe(true);
    }
  });
});
