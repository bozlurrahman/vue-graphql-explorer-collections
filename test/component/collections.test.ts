// @vitest-environment happy-dom
// The collections plugin inside a real <GraphqlExplorer> (the published 0.3 beta). Runs on Vue 3 (`npm test`) and
// on Vue 2.7 (`npm run test:vue2`, which uses the explorer's Vue 2.7 build).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GraphqlExplorer } from 'vue-graphql-explorer';
import { flushPromises, mountComponent, vueMajor } from '#mount';
import { createCollectionsPlugin } from '../../src/index';

const introspection = {
  data: {
    __schema: {
      queryType: { name: 'Query' },
      mutationType: null,
      subscriptionType: null,
      types: [
        {
          kind: 'OBJECT',
          name: 'Query',
          fields: [
            {
              name: 'books',
              args: [],
              type: { kind: 'SCALAR', name: 'String', ofType: null },
              isDeprecated: false,
              deprecationReason: null,
            },
          ],
          inputFields: null,
          interfaces: [],
          enumValues: null,
          possibleTypes: null,
        },
        {
          kind: 'SCALAR',
          name: 'String',
          fields: null,
          inputFields: null,
          interfaces: null,
          enumValues: null,
          possibleTypes: null,
        },
      ],
      directives: [],
    },
  },
};

const fetcher = () =>
  vi.fn(async (params: { operationName?: string | null }) =>
    params.operationName === 'IntrospectionQuery' ? introspection : { data: { books: 'ok' } },
  );

async function settle() {
  for (let i = 0; i < 6; i++) await flushPromises();
}

let unmount: (() => void) | undefined;
beforeEach(() => localStorage.clear());
afterEach(() => {
  unmount?.();
  unmount = undefined;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

async function mountExplorer(plugin = createCollectionsPlugin({ storage: 'local' })) {
  const mounted = mountComponent(GraphqlExplorer, {
    url: '/graphql',
    fetcher: fetcher(),
    defaultQuery: 'query Books { books }',
    plugins: [plugin],
  });
  unmount = mounted.unmount;
  await settle();
  return mounted.wrapper;
}

type Wrapper = Awaited<ReturnType<typeof mountExplorer>>;

const queryEditor = (w: Wrapper) => w.find('.graphiql-query-editor textarea').element as unknown as HTMLTextAreaElement;
const headerEditor = (w: Wrapper) =>
  w.element.querySelectorAll('.graphiql-editor-tool textarea')[1] as unknown as HTMLTextAreaElement;

async function type(el: HTMLTextAreaElement | HTMLInputElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
}

async function pressCtrlS(w: Wrapper) {
  queryEditor(w).dispatchEvent(
    new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true }),
  );
  await settle();
}

const dialog = (title: string) =>
  document.body.querySelector(`.graphiql-dialog[aria-label="${title}"]`) as HTMLElement | null;

function clickButton(root: ParentNode, text: string) {
  const button = Array.from(root.querySelectorAll('button')).find(b => b.textContent?.trim() === text);
  if (!button) throw new Error(`No button "${text}"`);
  button.click();
}

const storedData = () =>
  JSON.parse(localStorage.getItem('graphiql:plugin:collections:local-data') ?? 'null') as {
    nodes: { name: string; kind: string; request?: { query: string; headers: string } }[];
  } | null;

const treeLabels = (w: Wrapper) =>
  Array.from(w.element.querySelectorAll('.graphiql-tree-label')).map(el => el.textContent?.trim());

async function openPanel(w: Wrapper) {
  if (!w.find('.gx-collections').exists()) await w.find('button[aria-label="Collections"]').trigger('click');
  await settle();
}

describe(`collections plugin on Vue ${vueMajor}`, () => {
  it('saves a tab as a new request with Ctrl+S, without credential headers', async () => {
    const w = await mountExplorer();

    await type(headerEditor(w), '{"Authorization": "Bearer secret", "X-Tenant": "a"}');
    await pressCtrlS(w);

    const save = dialog('Save request')!;
    expect(save).not.toBeNull();
    expect((save.querySelector('input') as HTMLInputElement).value).toBe('Books');
    expect(save.textContent).toContain('Credential headers');
    clickButton(save, 'Save');
    await settle();

    expect(dialog('Save request')).toBeNull();
    const data = storedData()!;
    expect(data.nodes.map(n => [n.kind, n.name])).toEqual([
      ['collection', 'My collection'],
      ['request', 'Books'],
    ]);
    expect(data.nodes[1]!.request!.query).toBe('query Books { books }');
    expect(data.nodes[1]!.request!.headers).toContain('X-Tenant');
    expect(JSON.stringify(localStorage)).not.toContain('Bearer secret');
    expect(w.element.querySelector('.graphiql-notice')?.textContent).toContain('Credential headers were not saved');

    await openPanel(w);
    expect(treeLabels(w)).toEqual(['My collection', 'Books']);
  });

  it('shows the Save button after the Execute button while the panel is open', async () => {
    const w = await mountExplorer();
    const save = () => w.find('.graphiql-toolbar button[aria-label="Save request (Ctrl+S)"]');
    expect(save().exists()).toBe(false);

    await openPanel(w);
    expect(save().exists()).toBe(true);
    const labels = Array.from(w.find('.graphiql-toolbar').element.querySelectorAll('button')).map(
      b => b.getAttribute('aria-label') ?? b.className,
    );
    expect(labels.indexOf('Save request (Ctrl+S)')).toBe(labels.findIndex(x => /execute-btn/.test(x)) + 1);

    await save().trigger('click');
    await settle();
    expect(dialog('Save request')).not.toBeNull();
    clickButton(dialog('Save request')!, 'Cancel');
    await settle();

    await w.find('button[aria-label="Collections"]').trigger('click'); // close the panel
    await settle();
    expect(save().exists()).toBe(false);
  });

  it('marks unsaved changes and saves them in place', async () => {
    const w = await mountExplorer();
    await pressCtrlS(w);
    clickButton(dialog('Save request')!, 'Save');
    await settle();
    const badge = () => w.element.querySelector('.graphiql-tab-active .graphiql-tab-badge')?.textContent ?? null;
    expect(badge()).toBeNull();

    await type(queryEditor(w), 'query Books { books books2: books }');
    expect(badge()).toBe('•');

    await pressCtrlS(w); // the tab has a saved request: no dialog, update in place
    expect(dialog('Save request')).toBeNull();
    expect(badge()).toBeNull();
    expect(storedData()!.nodes[1]!.request!.query).toBe('query Books { books books2: books }');
  });

  it('opens a saved request, focusing the tab that already holds it', async () => {
    const w = await mountExplorer();
    await pressCtrlS(w);
    clickButton(dialog('Save request')!, 'Save');
    await settle();
    await openPanel(w);

    // A second tab with other text; opening the saved request goes back to the first tab.
    await w.find('.graphiql-tab-add').trigger('click');
    await settle();
    await type(queryEditor(w), 'query Other { books }');
    expect(w.element.querySelectorAll('.graphiql-tab')).toHaveLength(2);

    const row = Array.from(w.element.querySelectorAll('.graphiql-tree-row')).find(r =>
      r.textContent?.includes('Books'),
    )!;
    (row as HTMLElement).click();
    await settle();
    expect(w.element.querySelectorAll('.graphiql-tab')).toHaveLength(2);
    expect(queryEditor(w).value).toBe('query Books { books }');

    // After the tab is closed, opening the request opens a new tab with its text.
    const activeClose = w.element.querySelector('.graphiql-tab-active .graphiql-tab-close') as HTMLElement;
    activeClose.click();
    await settle();
    (
      Array.from(w.element.querySelectorAll('.graphiql-tree-row')).find(r =>
        r.textContent?.includes('Books'),
      ) as HTMLElement
    ).click();
    await settle();
    expect(w.element.querySelectorAll('.graphiql-tab')).toHaveLength(2);
    expect(queryEditor(w).value).toBe('query Books { books }');
  });

  it('creates, renames, moves, duplicates and deletes from the panel', async () => {
    const w = await mountExplorer();
    await openPanel(w);
    expect(w.find('.gx-empty').text()).toContain('No collections yet');

    const newCollection = async (name: string) => {
      await w.find('button[aria-label="New collection"]').trigger('click');
      await settle();
      await type(dialog('New collection')!.querySelector('input')!, name);
      clickButton(dialog('New collection')!, 'Save');
      await settle();
    };
    await newCollection('Books');
    await newCollection('Admin');
    expect(treeLabels(w)).toEqual(['Books', 'Admin']);

    const menuFor = async (label: string) => {
      const row = Array.from(w.element.querySelectorAll('.graphiql-tree-row')).find(
        r => r.querySelector('.graphiql-tree-label')?.textContent?.trim() === label,
      )!;
      (row.querySelector('.gx-more') as HTMLElement).click();
      await settle();
      return w.element.querySelector('.gx-menu') as HTMLElement;
    };

    clickButton(await menuFor('Books'), 'New folder');
    await settle();
    await type(dialog('New folder')!.querySelector('input')!, 'Drafts');
    clickButton(dialog('New folder')!, 'Save');
    await settle();
    expect(treeLabels(w)).toEqual(['Books', 'Drafts', 'Admin']);

    clickButton(await menuFor('Drafts'), 'Rename');
    await settle();
    await type(dialog('Rename')!.querySelector('input')!, 'Old');
    clickButton(dialog('Rename')!, 'Save');
    await settle();
    expect(treeLabels(w)).toEqual(['Books', 'Old', 'Admin']);

    clickButton(await menuFor('Old'), 'Move to…');
    await settle();
    const select = dialog('Move to')!.querySelector('select') as HTMLSelectElement;
    expect(Array.from(select.options).map(o => o.textContent?.trim())).toEqual(['Admin']);
    clickButton(dialog('Move to')!, 'Move');
    await settle();
    expect(treeLabels(w)).toEqual(['Books', 'Admin', 'Old']);

    clickButton(await menuFor('Admin'), 'Duplicate');
    await settle();
    expect(treeLabels(w)).toEqual(['Books', 'Admin', 'Old', 'Admin copy']); // the copy starts closed
    expect(storedData()!.nodes.filter(n => n.name === 'Old')).toHaveLength(2); // children are copied too

    clickButton(await menuFor('Admin copy'), 'Delete');
    await settle();
    expect(dialog('Delete')!.textContent).toContain('and the 1 item in it');
    clickButton(dialog('Delete')!, 'Delete');
    await settle();
    expect(treeLabels(w)).toEqual(['Books', 'Admin', 'Old']);

    // Search keeps the ancestors of a match.
    await type(w.find('.gx-search').element as unknown as HTMLInputElement, 'old');
    expect(treeLabels(w)).toEqual(['Admin', 'Old']);
  });

  it('switches off on its own when the server url is used before 0.1.0', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const w = await mountExplorer(createCollectionsPlugin({ url: '/explorer-collections' }));
    await w.find('button[aria-label="Collections"]').trigger('click');
    await settle();
    expect(w.find('.graphiql-plugin-error').text()).toContain('Server storage');
    expect(w.find('.graphiql-toolbar button[aria-label="Save request (Ctrl+S)"]').exists()).toBe(false);
  });
});
