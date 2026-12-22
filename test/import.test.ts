import { describe, expect, it } from 'vitest';
import { buildExport, createTrees, exportFileName } from '../src/shared/export';
import { parseImport, scriptToCaptures } from '../src/shared/import';
import type { CollectionNode, GraphqlRequest, NewNode } from '../src/shared/types';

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

  it('keeps folders, GraphQL and REST requests', () => {
    expect(result.format).toBe('postman');
    const [collection] = result.collections;
    expect(collection!.name).toBe('Shop API');
    expect(collection!.children!.map(c => [c.kind, c.name])).toEqual([
      ['folder', 'Auth'],
      ['request', 'Products'],
      ['request', 'Legacy token'],
      ['request', 'Health'],
      ['request', 'Basic'],
    ]);
    expect(result.skipped).toEqual([]);
    const health = collection!.children![3]!.request!;
    expect(health).toMatchObject({ type: 'http', method: 'GET', url: '{{baseUrl}}/health', bodyType: 'none' });
    // Inherited Bearer auth from the collection, as for GraphQL.
    expect(JSON.parse(health.headers)).toEqual({ Authorization: 'Bearer {{token}}' });
  });

  it('maps bodies, headers, inherited auth and simple test scripts', () => {
    const [auth, products, legacy] = result.collections[0]!.children!;
    const login = auth!.children![0]!.request as GraphqlRequest;
    expect(login.query).toBe('mutation { login { token } }');
    expect(login.variables).toBe('{"user": "{{user}}"}');
    // noauth; the literal Cookie becomes a placeholder; disabled left out.
    expect(JSON.parse(login.headers)).toEqual({ 'X-Client': 'web', Cookie: '{{cookie}}' });
    expect(login.captures).toEqual([
      { variable: 'token', path: 'data.login.token', secret: true },
      { variable: 'first', path: 'data.items[0].id', secret: true },
    ]);
    expect(products!.request).toMatchObject({
      query: 'query P($id: ID!) { product(id: $id) { name } }',
      operationName: 'P',
      description: 'All products',
    });
    expect(JSON.parse((products!.request as GraphqlRequest).variables)).toEqual({ id: '1' });
    expect(JSON.parse(products!.request!.headers)).toEqual({ Authorization: 'Bearer {{token}}' }); // from the collection
    expect(products!.request!.captures).toBeUndefined();
    // The literal bearer token becomes a placeholder.
    expect(JSON.parse(legacy!.request!.headers)).toEqual({ Authorization: 'Bearer {{token}}' });
    const basic = result.collections[0]!.children![4]!.request!;
    expect(JSON.parse(basic.headers)).toEqual({ Authorization: 'Basic {{basicAuth}}' });
  });

  it('turns collection variables into an environment, credential-like names secret', () => {
    expect(result.environments).toEqual([
      {
        name: 'Shop API variables',
        variables: [
          { key: 'shopId', value: '7', secret: false },
          { key: 'apiKey', value: 'k-123', secret: true },
          // Placeholders made for literal credentials and Basic auth: empty secret variables.
          { key: 'cookie', value: '', secret: true },
          { key: 'token', value: '', secret: true },
          { key: 'basicAuth', value: '', secret: true },
        ],
      },
    ]);
  });

  it('says what it left out, without values', () => {
    const text = result.notes.join('\n');
    expect(text).toContain('2 credential values were replaced by placeholders ({{cookie}}, {{token}})');
    expect(text).toContain('1 request uses Basic auth');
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
      { variable: 'a', from: 'body', path: 'data.a', secret: true },
    ]);
    expect(
      scriptToCaptures([
        "pm.environment.set('rid', pm.response.headers.get('X-Request-Id'));",
        "pm.environment.set('code', pm.response.code);",
      ]),
    ).toEqual([
      { variable: 'rid', from: 'header', path: 'X-Request-Id', secret: true },
      { variable: 'code', from: 'status', path: '', secret: true },
    ]);
    expect(scriptToCaptures(["pm.environment.set('a', other.data.a)"])).toBeNull();
    expect(scriptToCaptures(["if (x) pm.environment.set('a', pm.response.json().a)"])).toBeNull();
    expect(scriptToCaptures(['// only a comment'])).toBeNull();
  });
});

describe('Insomnia import', () => {
  const result = parseImport(JSON.stringify(insomnia));

  it('keeps workspaces, folders, GraphQL and REST requests in Insomnia order', () => {
    expect(result.format).toBe('insomnia');
    const [books] = result.collections;
    expect(books!.name).toBe('Books');
    expect(books!.children!.map(c => c.name)).toEqual(['REST', 'Queries']);
    expect(books!.children![0]!.request).toMatchObject({ type: 'http', method: 'GET', bodyType: 'none' });
    const folder = books!.children![1]!;
    expect(folder.children!.map(c => c.name)).toEqual(['Books', 'Book']);
    expect(result.skipped).toEqual([]);
  });

  it('converts placeholders and auth', () => {
    const book = result.collections[0]!.children![1]!.children![1]!.request as GraphqlRequest;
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
    expect(JSON.parse(back.collections[0]!.children![0]!.request!.headers)).toEqual({ Cookie: '{{cookie}}' });
    expect(back.notes.join()).toContain('1 credential value was replaced by placeholders ({{cookie}})');
    expect(back.environments).toEqual([
      { name: 'Imported variables', variables: [{ key: 'cookie', value: '', secret: true }] },
    ]);
    expect(() => parseImport(JSON.stringify({ format: 'vue-graphql-explorer-collections', version: 3 }))).toThrow(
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
    expect(() => parseImport('type: collection.insomnia.rest/5.0\nname: x')).toThrow(/parseImportAsync/);
    expect(() => parseImport('{"a": 1}')).toThrow(/Unknown file/);
  });
});
