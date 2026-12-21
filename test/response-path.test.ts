import { describe, expect, it } from 'vitest';
import { parsePath, readPath, restPath, restResponseRoot, valueText } from '../src/shared/response-path';

const result = { data: { login: { token: 'abc', user: { id: 7 } }, items: [{ id: 'x' }, { id: 'y' }], empty: null } };

describe('response paths', () => {
  it('parses dots and indexes', () => {
    expect(parsePath('data.items[1].id')).toEqual(['data', 'items', '1', 'id']);
    expect(parsePath(' data.items.1.id ')).toEqual(['data', 'items', '1', 'id']);
    expect(parsePath('')).toBeNull();
    expect(parsePath('data..x')).toBeNull();
    expect(parsePath('data.a b')).toBeNull();
    expect(parsePath('data["x"]')).toBeNull();
  });

  it('reads values and reports missing ones', () => {
    expect(readPath(result, 'data.login.token')).toEqual({ found: true, value: 'abc' });
    expect(readPath(result, 'data.items[1].id')).toEqual({ found: true, value: 'y' });
    expect(readPath(result, 'data.login.user')).toEqual({ found: true, value: { id: 7 } });
    expect(readPath(result, 'data.empty')).toEqual({ found: true, value: null });
    expect(readPath(result, 'data.login.missing')).toEqual({ found: false });
    expect(readPath(result, 'data.empty.x')).toEqual({ found: false });
    expect(readPath(result, 'data.login.token.length')).toEqual({ found: false });
    expect(readPath(result, 'data.login.constructor')).toEqual({ found: false });
  });

  it('turns values into environment text', () => {
    expect(valueText('abc')).toBe('abc');
    expect(valueText(7)).toBe('7');
    expect(valueText({ id: 7 })).toBe('{"id":7}');
    expect(valueText(null)).toBe('null');
  });
});

describe('REST response paths', () => {
  const root = restResponseRoot({
    status: 201,
    responseHeaders: { 'x-request-id': 'r-1', 'content-type': 'application/json' },
    result: { token: 't-1', items: [{ id: 3 }] },
  });

  it('reads status, headers and body', () => {
    expect(readPath(root, 'status')).toEqual({ found: true, value: 201 });
    expect(readPath(root, restPath('headers.x-request-id'))).toEqual({ found: true, value: 'r-1' });
    expect(readPath(root, 'body.token')).toEqual({ found: true, value: 't-1' });
    expect(readPath(root, 'body.items[0].id')).toEqual({ found: true, value: 3 });
    expect(readPath(root, 'data.token')).toEqual({ found: false });
  });

  it('reads header names in any case', () => {
    expect(restPath('headers.X-Request-Id')).toBe('headers.x-request-id');
    expect(readPath(root, restPath('headers.X-Request-Id'))).toEqual({ found: true, value: 'r-1' });
    expect(restPath('body.Token')).toBe('body.Token');
    expect(restPath('not..valid')).toBe('not..valid');
  });

  it('reads a text body as a whole', () => {
    const text = restResponseRoot({ status: 200, result: 'plain' });
    expect(readPath(text, 'body')).toEqual({ found: true, value: 'plain' });
    expect(readPath(text, 'headers.x')).toEqual({ found: false });
  });
});
