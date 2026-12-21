import { describe, expect, it } from 'vitest';
import {
  dynamicNames,
  dynamicNamesDeep,
  fillPlaceholders,
  fillPlaceholdersDeep,
  isPlaceholderOnly,
  placeholderNames,
} from '../src/shared/placeholders';
import { headersToSave } from '../src/browser/state';

const values = new Map([
  ['host', 'api.example.com'],
  ['id', '42'],
]);

describe('placeholders', () => {
  it('lists names once, spaces inside the braces allowed', () => {
    expect(placeholderNames('{{ host }}/{{id}}/{{host}} {{not valid}} {single}')).toEqual(['host', 'id']);
  });

  it('fills known names and reports unknown ones', () => {
    expect(fillPlaceholders('https://{{host}}/books/{{ id }}?t={{token}}', values)).toEqual({
      text: 'https://api.example.com/books/42?t={{token}}',
      missing: ['token'],
    });
  });

  it('fills string values deep inside JSON, not keys or other types', () => {
    const input = { '{{id}}': '{{id}}', list: ['{{host}}', 3, null], nested: { flag: true, user: 'u-{{id}}' } };
    const { value, missing } = fillPlaceholdersDeep(input, values);
    expect(value).toEqual({ '{{id}}': '42', list: ['api.example.com', 3, null], nested: { flag: true, user: 'u-42' } });
    expect(missing).toEqual([]);
    expect(input.nested.user).toBe('u-{{id}}'); // a copy
    expect(fillPlaceholdersDeep(undefined, values)).toEqual({ value: undefined, missing: [] });
  });

  it('tells placeholder-only header values from literal secrets', () => {
    expect(isPlaceholderOnly('{{token}}')).toBe(true);
    expect(isPlaceholderOnly('Bearer {{ token }}')).toBe(true);
    expect(isPlaceholderOnly('{{user}}:{{password}}')).toBe(false);
    expect(isPlaceholderOnly('Bearer abc')).toBe(false);
    expect(isPlaceholderOnly('abc{{token}}')).toBe(false);
    expect(isPlaceholderOnly('Bearer abc {{token}}')).toBe(false);
    expect(isPlaceholderOnly(42)).toBe(false);
  });
});

describe('headersToSave', () => {
  it('keeps credential headers that hold only a placeholder', () => {
    const text = '{"Authorization": "Bearer {{token}}", "X-Tenant": "a"}';
    expect(headersToSave(text)).toBe(text);
  });

  it('drops credential headers with literal values and keeps the rest in order', () => {
    const out = headersToSave('{"Authorization": "Bearer abc", "X-Api-Key": "{{key}}", "X-Tenant": "a"}');
    expect(JSON.parse(out)).toEqual({ 'X-Api-Key': '{{key}}', 'X-Tenant': 'a' });
    expect(Object.keys(JSON.parse(out))).toEqual(['X-Api-Key', 'X-Tenant']);
  });

  it('drops text that is not a JSON object', () => {
    expect(headersToSave('not json')).toBe('');
    expect(headersToSave('[1]')).toBe('');
    expect(headersToSave('{"Cookie": "a=b"}')).toBe('');
  });
});

describe('dynamic variables', () => {
  it('finds Postman dynamic variables, which are not placeholders', () => {
    expect(dynamicNames('id-{{$guid}}-{{ $timestamp }}-{{$guid}}-{{name}}')).toEqual(['$guid', '$timestamp']);
    expect(placeholderNames('{{$guid}}')).toEqual([]);
    expect(dynamicNamesDeep({ a: ['{{$randomInt}}'], b: { c: 'x' }, d: 3 })).toEqual(['$randomInt']);
  });
});
