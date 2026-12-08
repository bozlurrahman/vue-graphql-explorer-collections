import { describe, expect, it } from 'vitest';
import { parsePath, readPath, valueText } from '../src/shared/response-path';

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
