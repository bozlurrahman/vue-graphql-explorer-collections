// REST requests through the import (COL-16): the same pipeline for every vendor. The fixtures in
// test/fixtures/import/ follow each vendor's export format (Postman collection v2.1, Insomnia v4) and hold fake
// values only.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildExport } from '../src/shared/export';
import { countByKind, parseImport, withoutHttpRequests } from '../src/shared/import';
import { postmanUrl } from '../src/shared/import/postman';
import { isCredentialParam, queryParams, requestForStorage, urlForStorage } from '../src/shared/requests';
import type { CollectionNode, HttpRequest, PortableNode } from '../src/shared/types';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/import/${name}`, import.meta.url), 'utf8');

/** `Folder / Request` paths to their requests. */
function requests(nodes: PortableNode[], path = ''): Map<string, PortableNode['request']> {
  const out = new Map<string, PortableNode['request']>();
  for (const node of nodes) {
    const here = path ? `${path} / ${node.name}` : node.name;
    if (node.kind === 'request') out.set(here, node.request);
    else for (const [k, v] of requests(node.children ?? [], here)) out.set(k, v);
  }
  return out;
}

const SECRETS =
  /fake-(key-123|form-token|pass|query-key|signature|oauth|literal-token|form-pass)|alice|Users\\\\bob|carol/;

describe('Postman v2.1 REST import', () => {
  const text = fixture('postman-rest.v21.json');
  const result = parseImport(text);
  const byPath = requests(result.collections[0]!.children!);
  const http = (path: string) => byPath.get(path) as HttpRequest;

  it('keeps REST and GraphQL requests in one tree; only unknown methods are skipped', () => {
    expect([...byPath.keys()]).toEqual([
      'Books / List books',
      'Books / Get book',
      'Books / Create book',
      'Books / Upload cover',
      'Books / Replace file',
      'Login (form)',
      'Search (query key)',
      'Profile (OAuth 2)',
      'GraphQL books',
      'Legacy XML',
    ]);
    expect(result.skipped).toEqual(['Books REST / Purge cache']);
    expect(countByKind(result.collections)).toEqual({ graphql: 1, http: 9 });
  });

  it('maps the URL: query without disabled parameters, path variables filled or as placeholders', () => {
    expect(http('Books / List books')).toMatchObject({
      method: 'GET',
      url: '{{baseUrl}}/books?page=1&size=20',
      bodyType: 'none',
      description: 'All books, paged',
    });
    expect(http('Books / Get book').url).toBe('{{baseUrl}}/books/42/chapters/{{chapter}}');
    expect(postmanUrl({ protocol: 'https', host: ['api', 'example', 'test'], port: '8443', path: ['v1', 'x'] })).toBe(
      'https://api.example.test:8443/v1/x',
    );
    expect(postmanUrl('{{baseUrl}}/plain?x=1')).toBe('{{baseUrl}}/plain?x=1');
  });

  it('maps every body type; files keep only their base name', () => {
    expect(http('Books / Create book')).toMatchObject({
      method: 'POST',
      bodyType: 'json',
      body: '{\n  "title": "{{title}}",\n  "year": {{year}}\n}',
    });
    expect(http('Books / Upload cover')).toMatchObject({
      bodyType: 'form-data',
      formFields: [
        { key: 'title', value: 'Cover', type: 'text', enabled: true },
        { key: 'cover', value: 'cover.png', type: 'file', enabled: true },
        { key: 'access_token', value: '{{access_token}}', type: 'text', enabled: true },
        { key: 'note', value: 'off', type: 'text', enabled: false },
      ],
    });
    expect(http('Books / Replace file')).toMatchObject({ method: 'PUT', bodyType: 'binary', fileName: 'book.pdf' });
    expect(http('Login (form)')).toMatchObject({
      bodyType: 'x-www-form-urlencoded',
      formFields: [
        { key: 'grant_type', value: 'client_credentials', type: 'text', enabled: true },
        { key: 'client_secret', value: '{{clientSecret}}', type: 'text', enabled: true },
      ],
    });
    // No language: from the Content-Type header.
    expect(http('Legacy XML')).toMatchObject({ bodyType: 'xml', body: '<book id="1"/>' });
  });

  it('turns auth and literal credentials into placeholders, with empty secret variables', () => {
    // Inherited API key in a header, with a literal value.
    expect(JSON.parse(http('Books / List books').headers)).toEqual({
      'X-API-Key': '{{x_api_key}}',
      Accept: 'application/json',
    });
    expect(http('Books / Upload cover').headers).toBe(''); // noauth
    expect(JSON.parse(http('Login (form)').headers)).toEqual({ Authorization: 'Basic {{basicAuth}}' });
    // API key in the query; a literal `sig` parameter becomes a placeholder too.
    expect(http('Search (query key)').url).toBe('{{baseUrl}}/search?q=dune&sig={{sig}}&api_key={{api_key}}');
    expect(JSON.parse(byPath.get('GraphQL books')!.headers)).toEqual({ 'X-API-Key': '{{x_api_key}}' });
    expect(result.environments).toEqual([
      {
        name: 'Books REST variables',
        variables: [
          { key: 'baseUrl', value: 'https://books.example.test', secret: false },
          { key: 'x_api_key', value: '', secret: true },
          { key: 'access_token', value: '', secret: true },
          { key: 'basicAuth', value: '', secret: true },
          { key: 'sig', value: '', secret: true },
          { key: 'api_key', value: '', secret: true },
        ],
      },
    ]);
  });

  it('turns response scripts into body, header and status rules', () => {
    expect(http('Books / Create book').captures).toEqual([
      { variable: 'bookId', path: 'body.id', secret: true },
      { variable: 'requestId', path: 'headers.x-request-id', secret: true },
      { variable: 'lastStatus', path: 'status', secret: true },
    ]);
  });

  it('says what changed, by names and counts only', () => {
    const notes = result.notes.join('\n');
    expect(notes).toContain('9 credential values were replaced by placeholders');
    expect(notes).toContain('1 request uses Basic auth');
    expect(notes).toContain('1 request lost its OAuth 2 auth');
    expect(notes).toContain('1 request uses dynamic variables such as {{$guid}}');
    expect(notes).toContain('2 requests have file fields');
    expect(JSON.stringify(result)).not.toMatch(SECRETS);
  });

  it('round trip: export and import again gives the same tree', () => {
    let n = 0;
    const nodes: CollectionNode[] = [];
    const walk = (node: PortableNode, parentId: string | null) => {
      const id = `n${n++}`;
      nodes.push({
        id,
        workspaceId: 'w',
        parentId,
        kind: node.kind,
        name: node.name,
        position: n,
        version: 1,
        updatedAt: '',
        ...(node.request ? { request: node.request } : {}),
      });
      for (const child of node.children ?? []) walk(child, id);
    };
    for (const c of result.collections) walk(c, null);
    const file = buildExport(nodes, []);
    expect(file.version).toBe(2);
    const back = parseImport(JSON.stringify(file));
    expect(back.collections).toEqual(result.collections);
    expect(back.skipped).toEqual([]);
  });

  it('leaves REST requests out for a storage that holds GraphQL only', () => {
    const { collections, dropped } = withoutHttpRequests(result.collections);
    expect(countByKind(collections)).toEqual({ graphql: 1, http: 0 });
    expect(dropped).toHaveLength(9);
    expect(dropped[0]).toBe('Books REST / Books / List books');
  });
});

describe('Insomnia v4 REST import', () => {
  const result = parseImport(fixture('insomnia-rest.v4.json'));
  const byPath = requests(result.collections[0]!.children!);
  const http = (path: string) => byPath.get(path) as HttpRequest;

  it('keeps REST and GraphQL requests; unknown body types and gRPC are skipped', () => {
    expect([...byPath.keys()]).toEqual([
      'Books / List books',
      'Books / Create book',
      'Books / Upload cover',
      'Books / Replace file',
      'Login',
      'Search',
      'XML',
      'GraphQL',
    ]);
    expect(result.skipped).toEqual(['Books REST / EDN', 'Books REST / Stream']);
    expect(byPath.get('GraphQL')).toMatchObject({ query: '{ books { title } }' });
  });

  it('applies the same rules as for Postman', () => {
    expect(http('Books / List books')).toMatchObject({ method: 'GET', url: '{{baseUrl}}/books?page=1' });
    expect(JSON.parse(http('Books / List books').headers)).toEqual({
      Authorization: 'Bearer {{token}}',
      Accept: 'application/json',
    });
    // A literal token becomes the same placeholder.
    expect(JSON.parse(http('Books / Create book').headers)).toMatchObject({ Authorization: 'Bearer {{token}}' });
    expect(http('Books / Create book')).toMatchObject({ bodyType: 'json', body: '{"title": "{{title}}"}' });
    expect(http('Books / Upload cover').formFields).toEqual([
      { key: 'title', value: 'Cover', type: 'text', enabled: true },
      { key: 'cover', value: 'cover.jpg', type: 'file', enabled: true },
    ]);
    expect(http('Books / Replace file')).toMatchObject({ bodyType: 'binary', fileName: 'book.pdf' });
    expect(JSON.parse(http('Login').headers)).toEqual({ Authorization: 'Basic {{basicAuth}}' });
    expect(http('Login').formFields[1]).toEqual({
      key: 'password',
      value: '{{password}}',
      type: 'text',
      enabled: true,
    });
    expect(http('Search').url).toBe('{{baseUrl}}/search?q=dune&api_key={{apiKey}}');
    expect(http('XML')).toMatchObject({ bodyType: 'xml', headers: '' });
    expect(result.notes.join('\n')).toContain('1 request lost its Digest auth');
    expect(result.environments[0]!.variables.map(v => [v.key, v.secret])).toEqual([
      ['baseUrl', false],
      ['token', true],
      ['basicAuth', true],
      ['password', true],
    ]);
    expect(JSON.stringify(result)).not.toMatch(SECRETS);
  });
});

describe('credential rule for REST requests (COL-12)', () => {
  it('knows credential-like parameter names by whole words', () => {
    for (const name of ['api_key', 'apiKey', 'X-API-Key', 'access_token', 'key', 'client_secret', 'password', 'sig']) {
      expect(isCredentialParam(name), name).toBe(true);
    }
    for (const name of ['author', 'keyword', 'page', 'monkey', 'q', 'sort_key_order']) {
      expect(isCredentialParam(name), name).toBe(false);
    }
  });

  it('reads query parameters of URLs with placeholders', () => {
    expect(queryParams('{{base}}/x?a=1&b=%20c&d#h').map(p => [p.key, p.value])).toEqual([
      ['a', '1'],
      ['b', ' c'],
      ['d', ''],
    ]);
  });

  it('removes literal credentials on save, keeps placeholders and the rest of the URL', () => {
    expect(urlForStorage('{{b}}/x?token=abc&page=2&api_key={{k}}#top')).toBe('{{b}}/x?page=2&api_key={{k}}#top');
    expect(urlForStorage('{{b}}/x?api_key=abc')).toBe('{{b}}/x');
    const request: HttpRequest = {
      type: 'http',
      method: 'POST',
      url: '/x',
      headers: '{"Cookie": "a=b"}',
      bodyType: 'form-data',
      body: '',
      formFields: [
        { key: 'password', value: 'p', type: 'text', enabled: true },
        { key: 'password_file', value: 'p.txt', type: 'file', enabled: true },
      ],
      fileName: '',
      description: '',
    };
    expect(requestForStorage(request)).toEqual({
      ...request,
      headers: '',
      formFields: [{ key: 'password_file', value: 'p.txt', type: 'file', enabled: true }],
    });
  });
});
