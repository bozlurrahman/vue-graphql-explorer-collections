import { describe, expect, it } from 'vitest';
import { buildExport, createTrees, exportFileName } from '../src/shared/export';
import { parseImport, scriptToCaptures } from '../src/shared/import';
import type { CollectionNode, NewNode } from '../src/shared/types';

const postman = {
  info: {
    name: 'Shop API',
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{token}}', type: 'string' }] },
  variable: [
    { key: 'shopId', value: '7' },
    { key: 'apiKey', value: 'k-123' },
    { key: 'bad name', value: 'x' },
  ],
  event: [{ listen: 'prerequest', script: { exec: ['console.log(1)'] } }],
  item: [
    {
      name: 'Auth',
      item: [
        {
          name: 'Login',
          request: {
            method: 'POST',
            auth: { type: 'noauth' },
            header: [
              { key: 'X-Client', value: 'web' },
              { key: 'Cookie', value: 'session=abc' },
              { key: 'X-Off', value: '1', disabled: true },
            ],
            body: {
              mode: 'graphql',
              graphql: { query: 'mutation { login { token } }', variables: '{"user": "{{user}}"}' },
            },
            url: { raw: '{{baseUrl}}/graphql' },
          },
          event: [
            {
              listen: 'test',
              script: {
                exec: [
                  'const body = pm.response.json();',
                  "pm.environment.set('token', body.data.login.token);",
                  'pm.collectionVariables.set("first", pm.response.json().data["items"][0].id);',
                ],
              },
            },
          ],
        },
      ],
    },
    {
      name: 'Products',
      request: {
        method: 'POST',
        header: [],
        body: {
          mode: 'raw',
          raw: '{"query":"query P($id: ID!) { product(id: $id) { name } }","variables":{"id":"1"},"operationName":"P"}',
        },
        description: 'All products',
      },
      event: [{ listen: 'test', script: { exec: ['pm.test("ok", () => pm.response.to.have.status(200));'] } }],
    },
    {
      name: 'Legacy token',
      request: {
        auth: { type: 'bearer', bearer: [{ key: 'token', value: 'literal-secret' }] },
        body: { mode: 'graphql', graphql: { query: '{ me { id } }' } },
      },
    },
    { name: 'Health', request: { method: 'GET', url: '{{baseUrl}}/health' } },
    { name: 'Basic', request: { auth: { type: 'basic' }, body: { mode: 'graphql', graphql: { query: '{ a }' } } } },
  ],
};

const insomnia = {
  _type: 'export',
  __export_format: 4,
  resources: [
    { _id: 'wrk_1', _type: 'workspace', parentId: null, name: 'Books' },
    { _id: 'fld_1', _type: 'request_group', parentId: 'wrk_1', name: 'Queries', metaSortKey: 2 },
    {
      _id: 'req_2',
      _type: 'request',
      parentId: 'fld_1',
      name: 'Book',
      metaSortKey: 2,
      body: {
        mimeType: 'application/graphql',
        text: '{"query":"{ book(id: \\"{{ _.bookId }}\\") { title } }","variables":{"a":1}}',
      },
      headers: [{ name: 'X-Trace', value: '{% uuid %}' }],
      authentication: { type: 'bearer', token: '{{ _.token }}' },
    },
    {
      _id: 'req_1',
      _type: 'request',
      parentId: 'fld_1',
      name: 'Books',
      metaSortKey: 1,
      body: { mimeType: 'application/graphql', text: '{"query":"{ books { title } }"}' },
      headers: [],
    },
    { _id: 'req_3', _type: 'request', parentId: 'wrk_1', name: 'REST', metaSortKey: 1, body: {}, method: 'GET' },
    {
      _id: 'env_b',
      _type: 'environment',
      parentId: 'wrk_1',
      name: 'Base Environment',
      data: { bookId: '1', api: { url: 'u' } },
    },
    {
      _id: 'env_d',
      _type: 'environment',
      parentId: 'env_b',
      name: 'Dev',
      data: { bookId: '2', token: 't' },
      metaSortKey: 1,
    },
  ],
};

describe('Postman import', () => {
  const result = parseImport(JSON.stringify(postman));

  it('keeps folders and GraphQL requests, skips the rest', () => {
    expect(result.format).toBe('postman');
    const [collection] = result.collections;
    expect(collection!.name).toBe('Shop API');
    expect(collection!.children!.map(c => [c.kind, c.name])).toEqual([
      ['folder', 'Auth'],
      ['request', 'Products'],
      ['request', 'Legacy token'],
      ['request', 'Basic'],
    ]);
    expect(result.skipped).toEqual(['Shop API / Health']);
  });

  it('maps bodies, headers, inherited auth and simple test scripts', () => {
    const [auth, products, legacy] = result.collections[0]!.children!;
    const login = auth!.children![0]!.request!;
    expect(login.query).toBe('mutation { login { token } }');
    expect(login.variables).toBe('{"user": "{{user}}"}');
    expect(JSON.parse(login.headers)).toEqual({ 'X-Client': 'web' }); // noauth; Cookie left out; disabled left out
    expect(login.captures).toEqual([
      { variable: 'token', path: 'data.login.token', secret: true },
      { variable: 'first', path: 'data.items[0].id', secret: true },
    ]);
    expect(products!.request).toMatchObject({
      query: 'query P($id: ID!) { product(id: $id) { name } }',
      operationName: 'P',
      description: 'All products',
    });
    expect(JSON.parse(products!.request!.variables)).toEqual({ id: '1' });
    expect(JSON.parse(products!.request!.headers)).toEqual({ Authorization: 'Bearer {{token}}' }); // from the collection
    expect(products!.request!.captures).toBeUndefined();
    expect(legacy!.request!.headers).toBe(''); // literal bearer token left out
  });

  it('turns collection variables into an environment, credential-like names secret', () => {
    expect(result.environments).toEqual([
      {
        name: 'Shop API variables',
        variables: [
          { key: 'shopId', value: '7', secret: false },
          { key: 'apiKey', value: 'k-123', secret: true },
        ],
      },
    ]);
  });

  it('says what it left out, without values', () => {
    const text = result.notes.join('\n');
    expect(text).toContain('2 credential headers were left out');
    expect(text).toContain('1 request uses an auth type other than Bearer or API key');
    expect(text).toContain('2 scripts were not imported');
    expect(text).toContain('bad name');
    expect(text).not.toMatch(/literal-secret|session=abc|k-123/);
  });

  it('reads a Postman environment file', () => {
    const env = parseImport(
      JSON.stringify({
        name: 'Prod',
        _postman_variable_scope: 'environment',
        values: [
          { key: 'baseUrl', value: 'https://x', type: 'default', enabled: true },
          { key: 'pass', value: 'p', type: 'secret', enabled: true },
          { key: 'off', value: '1', enabled: false },
        ],
      }),
    );
    expect(env.format).toBe('postman-environment');
    expect(env.environments).toEqual([
      {
        name: 'Prod',
        variables: [
          { key: 'baseUrl', value: 'https://x', secret: false },
          { key: 'pass', value: 'p', secret: true },
        ],
      },
    ]);
  });

  it('converts only scripts that just store response values', () => {
    expect(scriptToCaptures(["pm.environment.set('a', pm.response.json().data.a)"])).toEqual([
      { variable: 'a', path: 'data.a', secret: true },
    ]);
    expect(scriptToCaptures(["pm.environment.set('a', other.data.a)"])).toBeNull();
    expect(scriptToCaptures(["if (x) pm.environment.set('a', pm.response.json().a)"])).toBeNull();
    expect(scriptToCaptures(['// only a comment'])).toBeNull();
  });
});

describe('Insomnia import', () => {
  const result = parseImport(JSON.stringify(insomnia));

  it('keeps workspaces, folders and GraphQL requests in Insomnia order', () => {
    expect(result.format).toBe('insomnia');
    const [books] = result.collections;
    expect(books!.name).toBe('Books');
    const folder = books!.children![0]!;
    expect(folder.name).toBe('Queries');
    expect(folder.children!.map(c => c.name)).toEqual(['Books', 'Book']);
    expect(result.skipped).toEqual(['Books / REST']);
  });

  it('converts placeholders and auth', () => {
    const book = result.collections[0]!.children![0]!.children![1]!.request!;
    expect(book.query).toBe('{ book(id: "{{bookId}}") { title } }');
    expect(JSON.parse(book.variables)).toEqual({ a: 1 });
    expect(JSON.parse(book.headers)).toEqual({ Authorization: 'Bearer {{token}}', 'X-Trace': '{% uuid %}' });
    expect(result.notes.join('\n')).toContain('1 value uses Insomnia template tags');
  });

  it('merges the base environment under each sub environment', () => {
    expect(result.environments).toEqual([
      {
        name: 'Dev',
        variables: [
          { key: 'bookId', value: '2', secret: false },
          { key: 'token', value: 't', secret: true },
          { key: 'api.url', value: 'u', secret: false },
        ],
      },
    ]);
  });
});

describe('own format', () => {
  const nodes: CollectionNode[] = [
    {
      id: 'c',
      workspaceId: 'w',
      parentId: null,
      kind: 'collection',
      name: 'C',
      position: 0,
      version: 1,
      updatedAt: '',
    },
    { id: 'f', workspaceId: 'w', parentId: 'c', kind: 'folder', name: 'F', position: 1, version: 1, updatedAt: '' },
    {
      id: 'r',
      workspaceId: 'w',
      parentId: 'c',
      kind: 'request',
      name: 'R',
      position: 0,
      version: 3,
      updatedAt: '',
      request: {
        query: '{ a }',
        variables: '',
        headers: '{"Authorization": "Bearer {{token}}", "X-Api-Key": "abc"}',
        operationName: null,
        description: 'd',
        captures: [{ variable: 'token', path: 'data.t', secret: true }],
      },
    },
    {
      id: 'c2',
      workspaceId: 'w',
      parentId: null,
      kind: 'collection',
      name: 'Other',
      position: 1,
      version: 1,
      updatedAt: '',
    },
  ];
  const environments = [
    {
      id: 'e',
      workspaceId: 'w',
      name: 'Dev',
      version: 1,
      variables: [
        { key: 'url', value: 'u', secret: false },
        { key: 'token', value: 'should-not-be-here', secret: true },
      ],
    },
  ];

  it('exports in order, without ids, secret values or literal credential headers', () => {
    const data = buildExport(nodes, environments, undefined, new Date('2026-12-08T00:00:00Z'));
    expect(data).toMatchObject({
      format: 'vue-graphql-explorer-collections',
      version: 1,
      exportedAt: '2026-12-08T00:00:00.000Z',
    });
    expect(data.collections.map(c => c.name)).toEqual(['C', 'Other']);
    expect(data.collections[0]!.children!.map(c => c.name)).toEqual(['R', 'F']);
    const text = JSON.stringify(data);
    expect(text).not.toMatch(/should-not-be-here|"abc"|"id"|version":3/);
    expect(JSON.parse(data.collections[0]!.children![0]!.request!.headers)).toEqual({
      Authorization: 'Bearer {{token}}',
    });
    expect(buildExport(nodes, [], ['c2']).collections.map(c => c.name)).toEqual(['Other']);
  });

  it('reads its own export back', () => {
    const data = buildExport(nodes, environments);
    const back = parseImport(JSON.stringify(data));
    expect(back.format).toBe('native');
    expect(back.collections).toEqual(data.collections);
    expect(back.environments).toEqual(data.environments);
    expect(back.notes).toEqual([]);
  });

  it('checks a hand-edited file like the others', () => {
    const back = parseImport(
      JSON.stringify({
        format: 'vue-graphql-explorer-collections',
        version: 1,
        collections: [
          {
            kind: 'request',
            name: 'Top',
            children: [{ kind: 'request', name: 'R', request: { query: 'q', headers: '{"Cookie": "a=b"}' } }],
          },
        ],
      }),
    );
    expect(back.collections[0]!.kind).toBe('collection');
    expect(back.collections[0]!.children![0]!.request!.headers).toBe('');
    expect(back.notes.join()).toContain('1 credential header was left out');
    expect(() => parseImport(JSON.stringify({ format: 'vue-graphql-explorer-collections', version: 2 }))).toThrow(
      /newer version/,
    );
  });

  it('names export files safely', () => {
    expect(exportFileName('Shop API / v2')).toBe('Shop-API-v2.collections.json');
    expect(exportFileName('…')).toBe('collections.collections.json');
  });

  it('creates imported trees in order, and removes them when a create fails', async () => {
    const made: CollectionNode[] = [];
    const removed: string[] = [];
    let fail = false;
    const create = async (input: NewNode) => {
      if (fail && input.name === 'R') throw new Error('down');
      const node = { ...input, id: `n${made.length}`, position: 0, version: 1, updatedAt: '' } as CollectionNode;
      made.push(node);
      return node;
    };
    const tree = buildExport(nodes, []).collections;
    const created = await createTrees('w', tree, create, async id => void removed.push(id));
    expect(created.map(n => [n.name, n.parentId])).toEqual([
      ['C', null],
      ['R', 'n0'],
      ['F', 'n0'],
      ['Other', null],
    ]);
    fail = true;
    await expect(createTrees('w', tree, create, async id => void removed.push(id))).rejects.toThrow('down');
    expect(removed).toEqual(['n4']);
  });
});

describe('parseImport', () => {
  it('names what it cannot read', () => {
    expect(() => parseImport('not json')).toThrow('The file is not JSON.');
    expect(() => parseImport('type: collection.insomnia.rest/5.0\nname: x')).toThrow(/Insomnia v5/);
    expect(() => parseImport('{"a": 1}')).toThrow(/Unknown file/);
  });
});
