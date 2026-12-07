// @vitest-environment happy-dom
// Shared component tests: the same file runs on Vue 3 (`npm test`, VTU v2) and on Vue 2.7 (`npm run test:vue2`,
// VTU v1); `#mount` is the per-version adapter.
import { afterEach, describe, expect, it } from 'vitest';
import { version } from 'vue';
import { mountComponent, vueMajor } from '#mount';
import CollectionsPanel from '../../src/browser/components/CollectionsPanel.vue';

let unmount: (() => void) | undefined;

afterEach(() => {
  unmount?.();
  unmount = undefined;
});

describe(`CollectionsPanel (Vue ${vueMajor})`, () => {
  it('runs on the expected Vue version', () => {
    expect(version.startsWith(`${vueMajor}.`)).toBe(true);
  });

  it('shows the empty state', () => {
    const mounted = mountComponent(CollectionsPanel, {});
    unmount = mounted.unmount;
    expect(mounted.wrapper.find('.gx-collections-title').text()).toBe('Collections');
    expect(mounted.wrapper.find('.gx-collections-empty').text()).toBe('No collections yet.');
  });
});
