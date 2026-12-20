// The contract suite on PostgreSQL, MySQL/MariaDB and MongoDB. Each runs when its URL is set, as in CI (service
// containers) or locally:
//   GX_TEST_POSTGRES_URL=postgres://postgres:gx@localhost:5432/gx
//   GX_TEST_MYSQL_URL=mysql://root:gx@localhost:3306/gx
//   GX_TEST_MONGODB_URL=mongodb://localhost:27017/gx_test
// Every test starts on an empty database: the `gx_` tables or collections are dropped first. Use a database that
// holds nothing else.
import { describe, expect, it } from 'vitest';
import { createStore } from '../../src/server/index';
import { storeContract } from './store-contract';
import type { GraphqlRequest } from '../../src/shared/types';

const urls = {
  postgres: process.env.GX_TEST_POSTGRES_URL,
  mysql: process.env.GX_TEST_MYSQL_URL,
  mongodb: process.env.GX_TEST_MONGODB_URL,
};

const TABLES = ['gx_environments', 'gx_nodes', 'gx_workspaces', 'gx_schema'];

async function resetSql(client: 'pg' | 'mysql2', url: string) {
  const knex = (await import('knex')).default({ client, connection: url });
  try {
    for (const table of TABLES) await knex.schema.dropTableIfExists(table);
  } finally {
    await knex.destroy();
  }
}

async function resetMongo(url: string) {
  const { MongoClient } = await import('mongodb');
  const client = new MongoClient(url);
  try {
    await client.connect();
    for (const name of TABLES)
      await client
        .db()
        .collection(name)
        .drop()
        .catch(() => undefined);
  } finally {
    await client.close();
  }
}

const reset = {
  postgres: (url: string) => resetSql('pg', url),
  mysql: (url: string) => resetSql('mysql2', url),
  mongodb: resetMongo,
};

for (const [name, url] of Object.entries(urls) as [keyof typeof urls, string | undefined][]) {
  if (!url) {
    describe.skip(`CollectionStore contract: ${name} (set GX_TEST_${name.toUpperCase()}_URL)`, () => {
      it('runs with a database URL', () => {});
    });
    continue;
  }
  storeContract(name, async () => {
    await reset[name](url);
    return createStore(url);
  });

  describe(`${name} store`, () => {
    it('opens an existing database again without a second workspace', async () => {
      await reset[name](url);
      const first = await createStore(url);
      const [workspace] = await first.listWorkspaces();
      await first.close();
      const again = await createStore(url);
      expect(await again.listWorkspaces()).toEqual([workspace]);
      await again.close();
    });

    it('stores a large request', async () => {
      await reset[name](url);
      const store = await createStore(url);
      try {
        const [workspace] = await store.listWorkspaces();
        const c = await store.createNode({ workspaceId: workspace!.id, parentId: null, kind: 'collection', name: 'C' });
        const query = 'x'.repeat(200 * 1024);
        const r = await store.createNode({
          workspaceId: workspace!.id,
          parentId: c.id,
          kind: 'request',
          name: 'Big',
          request: { query, variables: '', headers: '', operationName: null, description: '' },
        });
        expect(((await store.getNode(r.id))!.request as GraphqlRequest).query.length).toBe(query.length);
      } finally {
        await store.close();
      }
    });
  });
}
