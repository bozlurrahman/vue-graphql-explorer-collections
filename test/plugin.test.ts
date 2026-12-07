import { describe, expect, it } from 'vitest';
import { createCollectionsPlugin } from '../src/index';

describe('createCollectionsPlugin', () => {
  it('builds a plugin for the server adapter', () => {
    const plugin = createCollectionsPlugin({ url: ' /explorer-collections ' });
    expect(plugin.id).toBe('collections');
    expect(plugin.apiVersion).toBe(1);
    expect(plugin.icon).toMatch(/^<svg /);
    expect(plugin.panel).toBeTruthy();
    expect(plugin.options).toEqual({ url: '/explorer-collections' });
    expect(Object.isFrozen(plugin.options)).toBe(true);
  });

  it('builds a plugin for the local adapter', () => {
    expect(createCollectionsPlugin({ storage: 'local' }).options).toEqual({ storage: 'local' });
  });

  it('needs exactly one of url or storage', () => {
    expect(() => createCollectionsPlugin({} as any)).toThrow(/exactly one/);
    expect(() => createCollectionsPlugin({ url: '  ' })).toThrow(/exactly one/);
    expect(() => createCollectionsPlugin({ url: '/x', storage: 'local' } as any)).toThrow(/exactly one/);
  });
});
