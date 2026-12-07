import { describe, expect, it } from 'vitest';
import { createCollectionsPlugin, createLocalAdapter } from '../src/index';

describe('createCollectionsPlugin', () => {
  it('builds an explorer plugin', () => {
    const plugin = createCollectionsPlugin({ storage: 'local' });
    expect(plugin.id).toBe('collections');
    expect(plugin.apiVersion).toBe(1);
    expect(plugin.icon).toMatch(/^<svg /);
    expect(plugin.panel).toBeTruthy();
    expect(typeof plugin.setup).toBe('function');
  });

  it('accepts a url or an adapter', () => {
    expect(() => createCollectionsPlugin({ url: '/explorer-collections' })).not.toThrow();
    const memory = new Map<string, unknown>();
    const adapter = createLocalAdapter({ get: k => (memory.get(k) as any) ?? null, set: (k, v) => !!memory.set(k, v) });
    expect(() => createCollectionsPlugin({ adapter })).not.toThrow();
  });

  it('needs exactly one storage option', () => {
    expect(() => createCollectionsPlugin({} as any)).toThrow(/exactly one/);
    expect(() => createCollectionsPlugin({ url: '  ' })).toThrow(/exactly one/);
    expect(() => createCollectionsPlugin({ url: '/x', storage: 'local' } as any)).toThrow(/exactly one/);
  });
});
