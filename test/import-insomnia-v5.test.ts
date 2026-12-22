// Insomnia v5 import (COL-18): YAML, read by `parseImportAsync` with the `yaml` package loaded on demand, then the
// same reader as v4 and the COL-16 pipeline. The fixture is written by hand in Insomnia's v5 export format and holds
// fake values only.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { countByKind, parseImport, parseImportAsync } from '../src/shared/import';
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

describe('Insomnia v5 import', async () => {
  const text = fixture('insomnia-rest.v5.yaml');
  const result = await parseImportAsync(text);
  const byPath = requests(result.collections[0]!.children!);
  const http = (path: string) => byPath.get(path) as HttpRequest;

  it('reads the tree in sort order; gRPC is skipped', () => {
    expect(result.format).toBe('insomnia-v5');
    expect(result.collections.map(c => c.name)).toEqual(['Bookshop v5']);
    expect([...byPath.keys()]).toEqual([
      'Books / List books',
      'Books / Create book',
      'Books / Upload cover',
      'Login',
      'GraphQL books',
    ]);
    expect(result.skipped).toEqual(['Bookshop v5 / Stream prices']);
    expect(countByKind(result.collections)).toEqual({ graphql: 1, http: 4 });
  });

  it('maps URLs, folder auth, bodies and credentials like v4', () => {
    expect(http('Books / List books')).toMatchObject({ method: 'GET', url: '{{baseUrl}}/books?page=1' });
    // Inherited from the folder.
    expect(JSON.parse(http('Books / List books').headers)).toEqual({
      Authorization: 'Bearer {{token}}',
      Accept: 'application/json',
    });
    const create = http('Books / Create book');
    expect(create.body).toBe('{\n  "title": "Dune",\n  "author": "{{writer}}"\n}');
    expect(JSON.parse(create.headers)).toEqual({
      Authorization: 'Bearer {{token}}',
      'Content-Type': 'application/json',
      'X-Api-Key': '{{x_api_key}}',
    });
    // Own "No auth" beats the folder's.
    expect(JSON.parse(http('Books / Upload cover').headers || '{}')).toEqual({});
    expect(http('Books / Upload cover').formFields).toEqual([
      { key: 'caption', value: 'Front', type: 'text', enabled: true },
      { key: 'cover', value: 'cover.png', type: 'file', enabled: true },
    ]);
    expect(http('Login')).toMatchObject({ bodyType: 'x-www-form-urlencoded' });
    expect(JSON.parse(http('Login').headers)).toEqual({ Authorization: 'Basic {{basicAuth}}' });
    expect(http('Login').formFields[1]).toEqual({
      key: 'password',
      value: '{{password}}',
      type: 'text',
      enabled: true,
    });
    expect(byPath.get('GraphQL books') as GraphqlRequest).toMatchObject({
      query: 'query Books { books { id } }',
      operationName: 'Books',
    });
  });

  it('turns an after-response script into rules; other scripts are counted', () => {
    expect(http('Books / Create book').captures).toEqual([
      { variable: 'bookId', path: 'body.id', secret: true },
      { variable: 'requestId', path: 'headers.x-request-id', secret: true },
    ]);
    expect(result.notes).toEqual(expect.arrayContaining([expect.stringContaining('1 script was not imported')]));
  });

  it('reads environments: each sub environment over the base values; secrets stay out of the data', () => {
    expect(result.environments.map(e => e.name)).toEqual(['Staging']);
    expect(result.environments[0]!.variables).toEqual(
      expect.arrayContaining([
        { key: 'baseUrl', value: 'https://staging.example.test', secret: false },
        { key: 'writer', value: 'Herbert', secret: false },
        { key: 'x_api_key', value: '', secret: true },
      ]),
    );
    const out = JSON.stringify(result.collections);
    for (const secret of ['fake-v5-key', 'fake-v5-pass', 'fake-v5-basic', 'fake-v5-cookie', 'dave']) {
      expect(out).not.toContain(secret);
    }
    expect(JSON.stringify(result)).not.toContain('fake-v5-cookie');
  });

  it('asks for parseImportAsync from the sync reader, and reports broken YAML', async () => {
    expect(() => parseImport(text)).toThrow('read it with parseImportAsync');
    await expect(parseImportAsync('type: collection.insomnia.rest/5.0\nname: [unclosed')).rejects.toThrow(
      'The Insomnia v5 file is not valid YAML.',
    );
    // JSON still goes through the same function.
    await expect(parseImportAsync('{"log":{"version":"1.2","entries":[]}}')).rejects.toThrow('no requests');
  });

  it('refuses a YAML bomb (many aliases)', async () => {
    const bomb =
      'type: collection.insomnia.rest/5.0\na: &a ["x","x","x","x","x","x","x","x","x","x"]\n' +
      Array.from(
        { length: 8 },
        (_, i) =>
          `${String.fromCharCode(98 + i)}: &${String.fromCharCode(98 + i)} [` +
          Array(10)
            .fill(`*${String.fromCharCode(97 + i)}`)
            .join(',') +
          ']',
      ).join('\n');
    await expect(parseImportAsync(bomb)).rejects.toThrow('not valid YAML');
  });
});
