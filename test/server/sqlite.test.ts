import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, describe, expect, it } from 'vitest';
import { createStore } from '../../src/server/index';
import { loadDriver } from '../../src/server/store';
import { storeContract } from './store-contract';

storeContract('sqlite', () => createStore('sqlite::memory:'));

describe('sqlite store', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gx-sqlite-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('keeps data in the file, migrates once and keeps the first workspace', async () => {
    const file = join(dir, 'a.db');
    const first = await createStore(`sqlite:${file}`);
    const [workspace] = await first.listWorkspaces();
    await first.createNode({ workspaceId: workspace!.id, parentId: null, kind: 'collection', name: 'C' });
    await first.close();
    const again = await createStore(`sqlite:${file}`);
    expect(await again.listWorkspaces()).toEqual([workspace]);
    expect((await again.listNodes(workspace!.id)).map(n => n.name)).toEqual(['C']);
    await again.close();
    const db = new Database(file);
    expect(db.prepare('SELECT version FROM gx_schema').all()).toEqual([{ version: 1 }]);
    db.close();
  });

  it('refuses a database written by a newer version', async () => {
    const file = join(dir, 'newer.db');
    await (await createStore(`sqlite:${file}`)).close();
    const db = new Database(file);
    db.prepare('UPDATE gx_schema SET version = 99').run();
    db.close();
    await expect(createStore(`sqlite:${file}`)).rejects.toThrow(/version 99.*downgrades are not supported/);
  });

  it('names only the scheme for an unknown database URL', async () => {
    const err = (await createStore('oracle://user:hunter2@host').catch(e => e)) as Error;
    expect(err.message).toMatch(/Unknown database URL scheme "oracle"/);
    expect(err.message).not.toContain('hunter2');
  });
});

describe('optional drivers', () => {
  it('names the package to install when a driver is missing', async () => {
    await expect(loadDriver('gx-no-such-driver', 'The test store')).rejects.toThrow(
      'The test store needs the package `gx-no-such-driver`: npm install gx-no-such-driver',
    );
  });
});
