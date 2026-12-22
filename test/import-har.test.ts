// HAR import (COL-18): a DevTools recording through the COL-16 pipeline. The fixture follows Chrome's "Save all as
// HAR" shape and holds fake values only.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { countByKind, parseImport } from '../src/shared/import';
import type { GraphqlRequest, HttpRequest, PortableNode } from '../src/shared/types';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/import/${name}`, import.meta.url), 'utf8');

function requests(nodes: PortableNode[], path = ''): Map<string, PortableNode['request']> {
  const out = new Map<string, PortableNode['request']>();
  for (const node of nodes) {
    const here = path ? `${path} / ${node.name}` : node.name;
    if (node.kind === 'request') out.set(here, node.request);
    else for (const [k, v] of requests(node.children ?? [], here)) out.set(k, v);
  }
  return out;
}

describe('HAR import', () => {
  const text = fixture('chrome.har');
  const result = parseImport(text);
  const byPath = requests(result.collections[0]?.children ?? []);
  const http = (path: string) => byPath.get(path) as HttpRequest;

  it('imports the API calls only, one folder per host, repeated requests once', () => {
    expect(result.format).toBe('har');
    expect(result.collections.map(c => c.name)).toEqual(['HAR https://app.example.test/']);
    expect([...byPath.keys()]).toEqual([
      'api.example.test / GET /books',
      'api.example.test / POST /books',
      'api.example.test / POST /graphql',
      'api.example.test / POST /books/42/cover',
      'api.example.test / POST /oauth/token',
      'api.example.test / PUT /books/42/file',
      'cdn.example.test / GET /v1/config.json',
    ]);
    expect(countByKind(result.collections)).toEqual({ graphql: 1, http: 6 });
    expect(result.skipped).toEqual([]);
    expect(result.notes).toEqual(
      expect.arrayContaining([
        expect.stringContaining('3 page loads were left out'),
        '1 CORS preflight request was left out.',
        '1 repeated request was imported once.',
        expect.stringContaining('1 request with other URLs'),
        expect.stringContaining('Cookies of 1 request were left out'),
        expect.stringContaining('Headers the browser sets itself'),
      ]),
    );
  });

  it('drops cookies and browser headers; credentials become placeholders', () => {
    const list = http('api.example.test / GET /books');
    expect(list).toMatchObject({ method: 'GET', url: 'https://api.example.test/books?page=1&api_key={{api_key}}' });
    expect(JSON.parse(list.headers)).toEqual({ Accept: 'application/json' });
    const create = http('api.example.test / POST /books');
    expect(JSON.parse(create.headers)).toEqual({
      Authorization: 'Bearer {{token}}',
      'Content-Type': 'application/json',
      'X-Trace': 't-1',
    });
    expect(create).toMatchObject({ bodyType: 'json', body: '{"title":"Dune","author":"Herbert"}' });
    expect(result.environments).toEqual([
      {
        name: 'HAR https://app.example.test/ variables',
        variables: [
          { key: 'api_key', value: '', secret: true },
          { key: 'token', value: '', secret: true },
          { key: 'password', value: '', secret: true },
        ],
      },
    ]);
  });

  it('maps bodies: GraphQL, multipart with files by name, URL-encoded, binary', () => {
    expect(byPath.get('api.example.test / POST /graphql') as GraphqlRequest).toMatchObject({
      query: 'query Books { books { id } }',
      operationName: 'Books',
      variables: '{\n  "first": 2\n}',
    });
    expect(http('api.example.test / POST /books/42/cover')).toMatchObject({
      bodyType: 'form-data',
      formFields: [
        { key: 'caption', value: 'Front', type: 'text', enabled: true },
        { key: 'cover', value: 'cover.png', type: 'file', enabled: true },
      ],
    });
    expect(http('api.example.test / POST /oauth/token').formFields).toEqual([
      { key: 'grant_type', value: 'password', type: 'text', enabled: true },
      { key: 'username', value: 'demo', type: 'text', enabled: true },
      { key: 'password', value: '{{password}}', type: 'text', enabled: true },
    ]);
    expect(http('api.example.test / PUT /books/42/file')).toMatchObject({ bodyType: 'binary', fileName: '' });
  });

  it('keeps no secret, cookie, response or local path from the file', () => {
    const out = JSON.stringify(result);
    for (const secret of [
      'fake-query-key',
      'fake-cookie',
      'fake-literal-token',
      'fake-form-pass',
      'fake-response-data',
      'bob',
    ]) {
      expect(out).not.toContain(secret);
    }
  });

  it('without resource types, leaves out responses that are page loads', () => {
    const har = JSON.parse(text);
    for (const e of har.log.entries) delete e._resourceType;
    const plain = parseImport(JSON.stringify(har));
    const names = [...requests(plain.collections[0]!.children!).keys()];
    expect(names).not.toContain('app.example.test / GET /');
    expect(names).not.toContain('app.example.test / GET /main.js');
    expect(names).toContain('api.example.test / GET /books');
    expect(plain.notes).toEqual(expect.arrayContaining([expect.stringContaining('3 page loads were left out')]));
  });

  it('refuses a HAR without requests', () => {
    expect(() => parseImport('{"log":{"version":"1.2","entries":[]}}')).toThrow('The HAR file has no requests.');
  });
});
