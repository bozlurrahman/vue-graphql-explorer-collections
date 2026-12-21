// @vitest-environment happy-dom
// The collections plugin inside a real <GraphqlExplorer> (the published 0.4 release). Runs on Vue 3 (`npm test`) and
// on Vue 2.7 (`npm run test:vue2`, which uses the explorer's Vue 2.7 build).
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GraphqlExplorer } from 'vue-graphql-explorer';
import { flushPromises, mountComponent, vueMajor } from '#mount';
import { createCollectionsPlugin } from '../../src/index';
import { createCollectionsHandler, createStore, type CollectionStore } from '../../src/server/index';
import type { GraphqlRequest } from '../../src/shared/types';
import { handlerFetch } from '../server/handler-fetch';
import { createRestApi, type DemoBook } from '../../playground/server/rest-api.mjs';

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

/** What the next requests return (not the introspection). */
let nextResult: unknown = { data: { books: 'ok' } };
const fetcher = () =>
  vi.fn(async (params: { operationName?: string | null }) =>
    params.operationName === 'IntrospectionQuery' ? introspection : nextResult,
  );

async function settle() {
  for (let i = 0; i < 6; i++) await flushPromises();
}

let unmount: (() => void) | undefined;
let lastFetcher: ReturnType<typeof fetcher>;
beforeEach(() => {
  localStorage.clear();
  nextResult = { data: { books: 'ok' } };
});
afterEach(() => {
  unmount?.();
  unmount = undefined;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function mountExplorer(plugin = createCollectionsPlugin({ storage: 'local' }), headers?: Record<string, string>) {
  const mounted = mountComponent(GraphqlExplorer, {
    url: '/graphql',
    ...(headers ? { headers } : {}),
    fetcher: (lastFetcher = fetcher()),
    defaultQuery: 'query Books { books }',
    plugins: [plugin],
  });
  unmount = mounted.unmount;
  await settle();
  return mounted.wrapper;
}

type Wrapper = Awaited<ReturnType<typeof mountExplorer>>;

const variablesEditor = (w: Wrapper) =>
  w.element.querySelectorAll('.graphiql-editor-tool textarea')[0] as unknown as HTMLTextAreaElement;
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

/** The add-tab button opens a menu (the plugin turns REST tabs on): pick the kind. */
async function addTab(w: Wrapper, kind: 'GraphQL' | 'REST') {
  await w.find('.graphiql-tab-add').trigger('click');
  await settle();
  const option = Array.from(document.querySelectorAll<HTMLElement>('.graphiql-tab-add-option')).find(o =>
    o.textContent?.includes(kind),
  );
  if (!option) throw new Error('No add-tab menu');
  option.click();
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
    expect(save.textContent).toContain('Credentials are not saved');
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
    await addTab(w, 'GraphQL');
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

  const postmanFile = JSON.stringify({
    info: { name: 'Shop', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
    item: [
      {
        name: 'Auth',
        item: [
          {
            name: 'Login',
            request: {
              header: [{ key: 'Authorization', value: 'Bearer literal-token' }],
              body: { mode: 'graphql', graphql: { query: 'mutation { login }' } },
            },
          },
        ],
      },
      { name: 'Health', request: { method: 'GET' } },
    ],
    variable: [
      { key: 'shop', value: '7' },
      { key: 'token', value: 'imported-secret' },
    ],
  });

  /** Pastes `text` into the import dialog and presses Import. Returns the dialog text before the import. */
  async function importText(w: Wrapper, text: string, button = 'Import') {
    await openPanel(w);
    await w.find('button[aria-label="Import"]').trigger('click');
    await settle();
    const box = dialog('Import')!;
    await type(box.querySelector('textarea')!, text);
    await settle();
    const preview = box.textContent ?? '';
    clickButton(box, button);
    await settle();
    return preview;
  }

  it('imports a Postman collection and exports without secrets', async () => {
    const w = await mountExplorer();
    const preview = await importText(w, postmanFile);
    expect(preview).toContain('Postman collection: 1 collection, 2 requests (1 GraphQL, 1 REST), 1 environment.');
    expect(preview).not.toContain('Left out');
    expect(preview).toContain('1 credential value was replaced by placeholders ({{token}})');
    expect(dialog('Import')).toBeNull();
    expect(treeLabels(w)).toEqual(['Shop', 'Auth', 'Health']);
    expect(storedData()!.nodes.map(n => n.name)).toEqual(['Shop', 'Auth', 'Login', 'Health']);
    expect(storedData()!.nodes.find(n => n.name === 'Login')!.request!.headers).toContain('Bearer {{token}}');
    expect(storedData()!.nodes.find(n => n.name === 'Health')!.request).toMatchObject({
      type: 'http',
      method: 'GET',
    });
    expect(JSON.stringify(storedData())).not.toContain('literal-token');
    // The credential-like variable is secret: its value is in this browser only, not in the collections data.
    expect(localStorage.getItem('graphiql:plugin:collections:local-data')).not.toContain('imported-secret');
    expect(localStorage.getItem('graphiql:plugin:collections:secret-values')).toContain('imported-secret');
    expect(w.element.querySelector('section[aria-label="Environment"]')!.textContent).toContain('Shop variables');

    // Export all: the file has the tree and the environment, without the secret value.
    let blob: Blob | undefined;
    vi.spyOn(URL, 'createObjectURL').mockImplementation(b => ((blob = b as Blob), 'blob:x'));
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const clicked = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      expect(this.download).toBe('My-collections.collections.json');
    });
    await w.find('button[aria-label="Export all"]').trigger('click');
    expect(clicked).toHaveBeenCalledTimes(1);
    const file = JSON.parse(await blob!.text());
    expect(file.version).toBe(2);
    expect(file.collections[0].children[0].children[0].name).toBe('Login');
    expect(file.collections[0].children[1].request).toMatchObject({ type: 'http', method: 'GET' });
    expect(file.environments[0].variables).toEqual([
      { key: 'shop', value: '7', secret: false },
      { key: 'token', value: '', secret: true },
    ]);

    // Importing the export again adds a second copy and a second environment name.
    const again = await importText(w, JSON.stringify(file));
    expect(again).toContain('Collections export: 1 collection, 2 requests (1 GraphQL, 1 REST), 1 environment.');
    expect(treeLabels(w).filter(l => l === 'Shop')).toHaveLength(2);
    expect(w.element.querySelector('section[aria-label="Environment"]')!.textContent).toContain('Shop variables 2');
  });

  it('shows why a file cannot be imported', async () => {
    const w = await mountExplorer();
    await openPanel(w);
    await w.find('button[aria-label="Import"]').trigger('click');
    await settle();
    await type(dialog('Import')!.querySelector('textarea')!, '{"nope": true}');
    expect(dialog('Import')!.querySelector('[role="alert"]')!.textContent).toContain('Unknown file');
    expect(
      Array.from(dialog('Import')!.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Import')!.disabled,
    ).toBe(true);
  });

  it('says so when the picked file cannot be read, and the panel keeps working', async () => {
    const w = await mountExplorer();
    await openPanel(w);
    await w.find('button[aria-label="Import"]').trigger('click');
    await settle();
    const input = dialog('Import')!.querySelector<HTMLInputElement>('input[type="file"]')!;
    const gone = { name: 'gone.json', text: () => Promise.reject(new Error('The file is gone.')) };
    Object.defineProperty(input, 'files', { configurable: true, value: [gone] });
    input.dispatchEvent(new Event('change'));
    await settle();
    expect(dialog('Import')!.querySelector('[role="alert"]')!.textContent).toContain('Could not read gone.json');
    expect(w.element.querySelector('section[aria-label="API"]')).not.toBeNull();
  });

  it('reorders and moves items by dragging, and with Move up / Move down', async () => {
    const w = await mountExplorer();
    const file = {
      format: 'vue-graphql-explorer-collections',
      version: 1,
      collections: [
        {
          name: 'A',
          children: [
            { kind: 'request', name: 'one', request: { query: '{ a }' } },
            { kind: 'request', name: 'two', request: { query: '{ b }' } },
            { kind: 'folder', name: 'F', children: [] },
          ],
        },
        { name: 'B', children: [] },
      ],
    };
    await importText(w, JSON.stringify(file));
    expect(treeLabels(w)).toEqual(['A', 'one', 'two', 'F', 'B']);

    const row = (label: string) =>
      Array.from(w.element.querySelectorAll<HTMLElement>('[role="treeitem"]')).find(
        r => r.querySelector('.graphiql-tree-label')?.textContent?.trim() === label,
      )!;
    const pointer = (type: string, target: EventTarget, y: number) =>
      target.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          button: 0,
          pointerId: 1,
          pointerType: 'mouse',
          clientX: 10,
          clientY: y,
        }),
      );
    /** Drags `from` onto `to` at `offset` (0 top of the row, 1 bottom), as a browser would send it. */
    async function dragTo(from: string, to: string, offset: number, finish: 'drop' | 'escape' = 'drop') {
      const source = row(from);
      const target = row(to);
      vi.spyOn(target, 'getBoundingClientRect').mockReturnValue({
        top: 100,
        height: 20,
        bottom: 120,
        left: 0,
        right: 200,
        width: 200,
        x: 0,
        y: 100,
      } as DOMRect);
      const fromPoint = vi
        .spyOn(document, 'elementFromPoint')
        .mockReturnValue(target.querySelector('.graphiql-tree-label'));
      pointer('pointerdown', source.querySelector('.graphiql-tree-label')!, 50);
      pointer('pointermove', document, 100 + offset * 20);
      await settle();
      const indicator = w.element.querySelector('.gx-drop')?.className ?? null;
      const label = w.element.querySelector('.gx-drag-label')?.textContent?.trim() ?? null;
      if (finish === 'escape') {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      }
      pointer('pointerup', document, 100 + offset * 20);
      source.click(); // the click after the release must not open the request
      fromPoint.mockRestore();
      await settle();
      return { indicator, label };
    }

    // "two" above "one".
    const first = await dragTo('two', 'one', 0.1);
    expect(first).toEqual({ indicator: 'gx-drop gx-drop-before', label: 'two' });
    expect(treeLabels(w)).toEqual(['A', 'two', 'one', 'F', 'B']);
    expect(w.element.querySelectorAll('.graphiql-tab')).toHaveLength(1); // no tab opened by the drag's click

    // "one" into the folder F (middle of the row), then F into B.
    expect((await dragTo('one', 'F', 0.5)).indicator).toBe('gx-drop gx-drop-inside');
    expect(storedData()!.nodes.find(n => n.name === 'one')).toBeDefined();
    await dragTo('F', 'B', 0.5);
    const data = storedData()!.nodes as unknown as { id: string; name: string; parentId: string | null }[];
    const id = (name: string) => data.find(n => n.name === name)!.id;
    expect(data.find(n => n.name === 'F')!.parentId).toBe(id('B'));
    expect(data.find(n => n.name === 'one')!.parentId).toBe(id('F'));

    // Not allowed: a request onto the top level. No indicator, nothing changes. Escape cancels.
    const before = JSON.stringify(storedData());
    expect((await dragTo('two', 'B', 0.1)).indicator).toBeNull();
    expect((await dragTo('B', 'A', 0.1, 'escape')).indicator).toBe('gx-drop gx-drop-before');
    expect(JSON.stringify(storedData())).toBe(before);

    // Keyboard way: the row menu.
    const menuFor = async (label: string) => {
      (row(label).querySelector('.gx-more') as HTMLElement).click();
      await settle();
      return w.element.querySelector('.gx-menu') as HTMLElement;
    };
    const items = (menu: HTMLElement) => Array.from(menu.querySelectorAll('button')).map(b => b.textContent?.trim());
    expect(items(await menuFor('A'))).toContain('Move down');
    expect(items(await menuFor('A'))).not.toContain('Move up');
    clickButton(await menuFor('B'), 'Move up');
    await settle();
    expect(treeLabels(w).filter(l => l === 'A' || l === 'B')).toEqual(['B', 'A']);
  });

  describe('REST requests (COL-13)', () => {
    const urlInput = (w: Wrapper) => w.find('.graphiql-url-input').element as unknown as HTMLInputElement;
    const methodSelect = (w: Wrapper) => w.find('.graphiql-url-method').element as unknown as HTMLSelectElement;
    async function choose(el: HTMLSelectElement, value: string) {
      el.value = value;
      el.dispatchEvent(new Event('change', { bubbles: true }));
      await settle();
    }
    const savedRequest = (i = 1) => storedData()!.nodes[i]!.request as unknown as Record<string, unknown>;

    it('saves a REST tab without literal credentials and shows its method in the tree', async () => {
      const w = await mountExplorer();
      await addTab(w, 'REST');
      await choose(methodSelect(w), 'POST');
      await type(urlInput(w), 'https://api.example.com/books?api_key=live-123&page=2&token={{token}}');
      await choose(w.find('.graphiql-body-type').element as unknown as HTMLSelectElement, 'json');
      await type(queryEditor(w), '{"title":"{{title}}"}');
      await type(headerEditor(w), '{"Authorization":"Bearer abc","Accept":"application/json"}');

      await pressCtrlS(w);
      const save = dialog('Save request')!;
      expect((save.querySelector('input') as HTMLInputElement).value).toBe('POST /books');
      expect(save.textContent).toContain('Credentials are not saved');
      (save.querySelector('input') as HTMLInputElement).value = 'Add book';
      save.querySelector('input')!.dispatchEvent(new Event('input'));
      clickButton(save, 'Save');
      await settle();

      expect(savedRequest()).toEqual({
        type: 'http',
        method: 'POST',
        url: 'https://api.example.com/books?page=2&token={{token}}',
        headers: '{\n  "Accept": "application/json"\n}',
        bodyType: 'json',
        body: '{"title":"{{title}}"}',
        formFields: [],
        fileName: '',
        description: '',
      });
      expect(JSON.stringify(storedData())).not.toContain('live-123');
      expect(JSON.stringify(storedData())).not.toContain('Bearer abc');

      await openPanel(w);
      const row = Array.from(w.element.querySelectorAll('.graphiql-tree-row')).find(r =>
        r.textContent?.includes('Add book'),
      )!;
      expect(row.querySelector('.graphiql-tree-hint')?.textContent).toBe('POST');
    });

    it('marks a changed REST tab and saves it in place', async () => {
      const w = await mountExplorer();
      await addTab(w, 'REST');
      await type(urlInput(w), '/rest/books');
      await pressCtrlS(w);
      clickButton(dialog('Save request')!, 'Save');
      await settle();
      const badge = () => w.element.querySelector('.graphiql-tab-active .graphiql-tab-badge')?.textContent ?? null;
      expect(badge()).toBeNull();

      await choose(methodSelect(w), 'DELETE');
      expect(badge()).toBe('•');
      await pressCtrlS(w);
      expect(dialog('Save request')).toBeNull();
      expect(badge()).toBeNull();
      expect(savedRequest()).toMatchObject({ type: 'http', method: 'DELETE', url: '/rest/books' });
    });

    it('opens a saved REST request in a REST tab and asks for files again', async () => {
      const w = await mountExplorer();
      await addTab(w, 'REST');
      await choose(methodSelect(w), 'POST');
      await type(urlInput(w), '/upload');
      await choose(w.find('.graphiql-body-type').element as unknown as HTMLSelectElement, 'form-data');
      await w.find('.graphiql-form-add').trigger('click');
      await settle();
      await type(
        w.find('.graphiql-form-fields input[aria-label="Key"]').element as unknown as HTMLInputElement,
        'avatar',
      );
      await choose(w.find('.graphiql-form-type').element as unknown as HTMLSelectElement, 'file');
      await pressCtrlS(w);
      clickButton(dialog('Save request')!, 'Save');
      await settle();
      expect(savedRequest()).toMatchObject({
        bodyType: 'form-data',
        formFields: [{ key: 'avatar', value: '', type: 'file', enabled: true }],
      });

      // Close the tab, then open the request from the tree.
      (w.element.querySelector('.graphiql-tab-active .graphiql-tab-close') as HTMLElement).click();
      await settle();
      await openPanel(w);
      (
        Array.from(w.element.querySelectorAll('.graphiql-tree-row')).find(r =>
          r.textContent?.includes('POST /upload'),
        ) as HTMLElement
      ).click();
      await settle();
      expect(w.find('.graphiql-tab-active').text()).toContain('POST /upload');
      expect(methodSelect(w).value).toBe('POST');
      expect(urlInput(w).value).toBe('/upload');
      expect(w.element.querySelector('.graphiql-form-fields input[aria-label="Key"]')).not.toBeNull();
      expect(document.body.textContent).toContain('choose the file for avatar again');
    });
  });

  describe('server storage (url)', () => {
    let store: CollectionStore;
    let seen: (string | undefined)[];
    beforeEach(async () => {
      store = await createStore('sqlite::memory:');
      seen = [];
      const handler = createCollectionsHandler({
        store,
        basePath: '/explorer-collections',
        authorize: req => {
          seen.push(req.headers['x-host-auth'] as string | undefined);
          return req.headers['x-host-auth'] === 'yes';
        },
      });
      vi.stubGlobal('fetch', handlerFetch(handler));
    });
    afterEach(async () => {
      vi.unstubAllGlobals();
      await store.close();
    });

    it('saves through the server handler with the host headers, and resolves a conflict', async () => {
      const w = await mountExplorer(createCollectionsPlugin({ url: '/explorer-collections/' }), {
        'x-host-auth': 'yes',
      });
      const [workspace] = await store.listWorkspaces();
      await type(headerEditor(w), '{"Authorization": "Bearer secret", "X-Tenant": "a"}');
      await pressCtrlS(w);
      clickButton(dialog('Save request')!, 'Save');
      await settle();
      expect(seen.length).toBeGreaterThan(0);
      expect(seen.every(v => v === 'yes')).toBe(true);
      const saved = (await store.listNodes(workspace!.id)).find(n => n.kind === 'request')!;
      expect(saved.request!.headers).not.toContain('secret');

      // A teammate saves the same request; Ctrl+S here then asks.
      await store.updateNode(saved.id, saved.version, {
        request: { ...(saved.request as GraphqlRequest), query: '{ theirs }' },
      });
      await type(queryEditor(w), 'query Mine { books }');
      await pressCtrlS(w);
      const conflictDialog = dialog('Changed elsewhere')!;
      expect(conflictDialog.textContent).toContain('Someone else saved "Books"');
      clickButton(conflictDialog, 'Overwrite');
      await settle();
      expect(((await store.getNode(saved.id))!.request as GraphqlRequest).query).toBe('query Mine { books }');
      expect((await store.getNode(saved.id))!.version).toBe(3);

      // Load the saved version instead.
      const now = (await store.getNode(saved.id))!;
      await store.updateNode(now.id, now.version, {
        request: { ...(now.request as GraphqlRequest), query: '{ theirs }' },
      });
      await type(queryEditor(w), 'query Mine2 { books }');
      await pressCtrlS(w);
      clickButton(dialog('Changed elsewhere')!, 'Load saved version');
      await settle();
      expect(queryEditor(w).value).toBe('{ theirs }');

      // Deleted meanwhile: save as new.
      const last = (await store.getNode(saved.id))!;
      await store.removeNode(last.id, last.version);
      await type(queryEditor(w), 'query Again { books }');
      await pressCtrlS(w);
      clickButton(dialog('Deleted elsewhere')!, 'Save as new…');
      await settle();
      expect(dialog('Save request')).not.toBeNull();
    });

    it('imports through the server, one call per collection', async () => {
      const w = await mountExplorer(createCollectionsPlugin({ url: '/explorer-collections' }), {
        'x-host-auth': 'yes',
      });
      const fetchSpy = vi.fn(globalThis.fetch);
      vi.stubGlobal('fetch', fetchSpy);
      await importText(w, postmanFile);
      const imports = fetchSpy.mock.calls.filter(([url]) => String(url).endsWith('/import'));
      expect(imports).toHaveLength(1);
      const [workspace] = await store.listWorkspaces();
      expect((await store.listNodes(workspace!.id)).map(n => n.name)).toEqual(['Shop', 'Auth', 'Login', 'Health']);
      const health = (await store.listNodes(workspace!.id)).find(n => n.name === 'Health')!;
      expect(health.request).toMatchObject({ type: 'http', method: 'GET' });
      const [env] = await store.listEnvironments(workspace!.id);
      expect(env!.variables).toEqual([
        { key: 'shop', value: '7', secret: false },
        { key: 'token', value: '', secret: true },
      ]);
      expect(treeLabels(w)).toEqual(['Shop', 'Auth', 'Health']);
    });

    it('imports GraphQL requests only into a server from before REST requests', async () => {
      const w = await mountExplorer(createCollectionsPlugin({ url: '/explorer-collections' }), {
        'x-host-auth': 'yes',
      });
      // A 0.1.x server has no `GET /info`.
      const current = globalThis.fetch;
      vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
        String(input).endsWith('/info')
          ? Promise.resolve(new Response('{"error":"Not found."}', { status: 404 }))
          : current(input, init),
      );
      const preview = await importText(w, postmanFile, 'Import GraphQL requests only');
      expect(preview).toContain('This collections server stores GraphQL requests only.');
      expect(preview).toContain('Left out (1):');
      expect(preview).toContain('Shop / Health');
      const [workspace] = await store.listWorkspaces();
      expect((await store.listNodes(workspace!.id)).map(n => n.name)).toEqual(['Shop', 'Auth', 'Login']);
    });

    it('refuses to save a REST tab to a server from before REST requests', async () => {
      const w = await mountExplorer(createCollectionsPlugin({ url: '/explorer-collections' }), {
        'x-host-auth': 'yes',
      });
      const current = globalThis.fetch;
      vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
        String(input).endsWith('/info')
          ? Promise.resolve(new Response('{"error":"Not found."}', { status: 404 }))
          : current(input, init),
      );
      await addTab(w, 'REST');
      await pressCtrlS(w);
      expect(dialog('Save request')).toBeNull();
      expect(document.body.textContent).toContain('This collections server stores GraphQL requests only.');
    });

    it('says so when the server allows no workspace', async () => {
      const w = await mountExplorer(createCollectionsPlugin({ url: '/explorer-collections' }), {
        'x-host-auth': 'no',
      });
      await openPanel(w);
      await settle();
      expect(w.find('.gx-error').text()).toBe('No collections workspace is open to you.');
    });
  });

  describe('environments', () => {
    const envSection = (w: Wrapper) => w.element.querySelector('section[aria-label="Environment"]') as HTMLElement;
    /** Rows of the panel's Environment section; the active one starts with `*`. Opens the panel. */
    async function envRows(w: Wrapper) {
      await openPanel(w);
      return Array.from(envSection(w).querySelectorAll('.gx-env-row')).map(
        b => `${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}${b.querySelector('.gx-env-name')?.textContent}`,
      );
    }
    async function activeEnv(w: Wrapper) {
      const active = (await envRows(w)).find(r => r.startsWith('*'))?.slice(1);
      return !active || active === 'No environment' ? '' : active;
    }
    async function chooseEnv(w: Wrapper, name: string) {
      await openPanel(w);
      Array.from(envSection(w).querySelectorAll<HTMLElement>('.gx-env-row'))
        .find(b => b.querySelector('.gx-env-name')?.textContent === name)!
        .click();
      await settle();
    }
    const responseText = (w: Wrapper) =>
      (w.find('.graphiql-response textarea').element as unknown as HTMLTextAreaElement).value;
    /** Requests sent, without the schema introspection. */
    const sent = () =>
      (
        lastFetcher.mock.calls as unknown as [{ operationName?: string; variables?: unknown }, { headers?: unknown }?][]
      ).filter(([params]) => params.operationName !== 'IntrospectionQuery');

    async function change(el: HTMLInputElement | HTMLSelectElement, value: string) {
      el.value = value;
      el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
      await settle();
    }

    async function check(el: HTMLInputElement) {
      el.click();
      await settle();
    }

    /** Fills the open editor dialog's rows. */
    async function fillRows(rows: [string, string, boolean?][]) {
      const box = dialog('Environments')!;
      for (let i = 0; i < rows.length; i++) {
        if (box.querySelectorAll('tbody tr').length <= i) {
          clickButton(box, 'Add variable');
          await settle();
        }
        const tr = box.querySelectorAll('tbody tr')[i]!;
        const [key, value, secret] = rows[i]!;
        await change(tr.querySelector('input[aria-label="Variable name"]') as HTMLInputElement, key);
        await change(tr.querySelector('input[aria-label="Value"]') as HTMLInputElement, value);
        if (secret) await check(tr.querySelector('input[aria-label="Secret"]') as HTMLInputElement);
      }
    }

    async function createEnvironment(w: Wrapper, name: string, rows: [string, string, boolean?][]) {
      await openPanel(w);
      (envSection(w).querySelector('button[aria-label="New environment"]') as HTMLElement).click();
      await settle();
      const box = dialog('Environments')!;
      expect(box).not.toBeNull();
      expect((box.querySelector('select') as HTMLSelectElement).value).toBe('__new__');
      await change(box.querySelector('input[placeholder="Development"]') as HTMLInputElement, name);
      await fillRows(rows);
      clickButton(box, 'Save');
      await settle();
      return box;
    }

    it('fills {{name}} in variables and headers from the active environment', async () => {
      const w = await mountExplorer();
      expect(await activeEnv(w)).toBe('');

      await createEnvironment(w, 'Dev', [
        ['id', '42'],
        ['token', 'dev-secret', true],
      ]);
      clickButton(dialog('Environments')!, 'Close');
      await settle();
      // The first environment becomes active.
      expect(await envRows(w)).toEqual(['No environment', '*Dev']);

      await type(variablesEditor(w), '{"id": "{{id}}"}');
      await type(headerEditor(w), '{"Authorization": "Bearer {{ token }}", "X-Id": "n-{{id}}"}');
      await w.find('.execute-btn').trigger('click');
      await settle();

      const [params, opts] = sent()[0]!;
      expect(params.variables).toEqual({ id: '42' });
      expect(opts?.headers).toMatchObject({ Authorization: 'Bearer dev-secret', 'X-Id': 'n-42' });

      // The secret value is only in the plugin's browser storage, never in the environment data.
      const data = localStorage.getItem('graphiql:plugin:collections:local-data')!;
      expect(data).toContain('"key":"token"');
      expect(data).not.toContain('dev-secret');
      expect(localStorage.getItem('graphiql:plugin:collections:secret-values')).toContain('dev-secret');
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i)!;
        if (!key.startsWith('graphiql:plugin:collections:secret-values')) {
          expect(localStorage.getItem(key)).not.toContain('dev-secret');
        }
      }

      // Saving the request keeps the placeholder credential header, which holds no secret.
      await pressCtrlS(w);
      const save = dialog('Save request')!;
      expect(save.textContent).not.toContain('Credential headers');
      clickButton(save, 'Save');
      await settle();
      expect(storedData()!.nodes[1]!.request!.headers).toContain('Bearer {{ token }}');
    });

    it('stops a request with an unknown name, a secret without value, or no environment', async () => {
      const w = await mountExplorer();
      await type(variablesEditor(w), '{"id": "{{id}}"}');
      await w.find('.execute-btn').trigger('click');
      await settle();
      expect(sent()).toHaveLength(0);
      expect(responseText(w)).toContain('uses {{id}}, but no environment is selected');

      await createEnvironment(w, 'Staging', [['other', 'x']]);
      clickButton(dialog('Environments')!, 'Close');
      await settle();
      await w.find('.execute-btn').trigger('click');
      await settle();
      expect(sent()).toHaveLength(0);
      expect(responseText(w)).toBe('Environment "Staging": {{id}} is not defined. The request was not sent.');

      // A secret whose value is not in this browser (as after a load from the server) also stops the request.
      const data = JSON.parse(localStorage.getItem('graphiql:plugin:collections:local-data')!);
      data.environments[0].variables.push({ key: 'id', value: '', secret: true });
      localStorage.setItem('graphiql:plugin:collections:local-data', JSON.stringify(data));
      unmount!();
      const again = await mountExplorer();
      await type(variablesEditor(again), '{"id": "{{id}}"}');
      await again.find('.execute-btn').trigger('click');
      await settle();
      expect(sent()).toHaveLength(0);
      expect(responseText(again)).toContain('{{id}} is a secret with no value in this browser');
    });

    it('edits, switches and deletes environments', async () => {
      const w = await mountExplorer();
      await createEnvironment(w, 'Dev', [['id', '1']]);
      // A duplicate name is refused with a message.
      await fillRows([
        ['id', '1'],
        ['id', '2'],
      ]);
      clickButton(dialog('Environments')!, 'Save');
      await settle();
      expect(dialog('Environments')!.querySelector('[role="alert"]')?.textContent).toContain('"id" is defined twice');
      clickButton(dialog('Environments')!, 'Close');
      await settle();

      await createEnvironment(w, 'Prod', [['id', '2']]);
      clickButton(dialog('Environments')!, 'Close');
      await settle();
      expect(await activeEnv(w)).toBe('Dev'); // still the first one
      await chooseEnv(w, 'Prod');
      expect(localStorage.getItem('graphiql:plugin:collections:active-environment')).not.toBeNull();

      await type(variablesEditor(w), '{"id": "{{id}}"}');
      await w.find('.execute-btn').trigger('click');
      await settle();
      expect(sent()[0]![0].variables).toEqual({ id: '2' });

      // Delete the active one: asks once more, then no environment is active.
      (envSection(w).querySelector('button[aria-label="Edit Prod"]') as HTMLElement).click();
      await settle();
      const box = dialog('Environments')!;
      expect((box.querySelector('input[placeholder="Development"]') as HTMLInputElement).value).toBe('Prod');
      clickButton(box, 'Delete');
      await settle();
      clickButton(box, 'Confirm delete');
      await settle();
      expect(await envRows(w)).toEqual(['*No environment', 'Dev']);
    });

    it('shows API and Environment sections; the environment one switches, collapses and resizes', async () => {
      const w = await mountExplorer();
      await createEnvironment(w, 'Dev', [['id', '1']]);
      await createEnvironment(w, 'Prod', [['id', '2']]);
      clickButton(dialog('Environments')!, 'Close');
      await settle();
      await openPanel(w);

      const panel = w.element.querySelector('.gx-collections') as HTMLElement;
      expect(panel.querySelector('section[aria-label="API"] strong')?.textContent).toBe('API');
      const section = () => panel.querySelector('section[aria-label="Environment"]') as HTMLElement;
      const rows = () =>
        Array.from(section().querySelectorAll('.gx-env-row')).map(
          b => `${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}${b.querySelector('.gx-env-name')?.textContent}`,
        );
      expect(rows()).toEqual(['No environment', '*Dev', 'Prod']);

      // Choosing in the section makes it the active environment.
      Array.from(section().querySelectorAll<HTMLElement>('.gx-env-row'))
        .find(b => b.textContent?.includes('Prod'))!
        .click();
      await settle();
      expect(rows()).toEqual(['No environment', 'Dev', '*Prod']);
      expect(await activeEnv(w)).toBe('Prod');

      // The edit button opens the dialog on that environment; + opens a new one.
      (section().querySelector('button[aria-label="Edit Dev"]') as HTMLElement).click();
      await settle();
      expect(
        (dialog('Environments')!.querySelector('input[placeholder="Development"]') as HTMLInputElement).value,
      ).toBe('Dev');
      clickButton(dialog('Environments')!, 'Close');
      await settle();
      (section().querySelector('button[aria-label="New environment"]') as HTMLElement).click();
      await settle();
      expect((dialog('Environments')!.querySelector('select') as HTMLSelectElement).value).toBe('__new__');
      clickButton(dialog('Environments')!, 'Close');
      await settle();

      // Collapse with the chevron: kept after a remount.
      const layout = () => JSON.parse(localStorage.getItem('graphiql:plugin:collections:layout') ?? 'null');
      (section().querySelector('button[aria-label="Hide environments"]') as HTMLElement).click();
      await settle();
      expect(section().querySelector('.gx-env-list')).toBeNull();
      expect(layout()).toEqual({ height: 0.35, collapsed: true });
      (section().querySelector('button[aria-label="Show environments"]') as HTMLElement).click();
      await settle();

      // Drag the bar: the panel is 500px high from y=100; moving the bar to y=400 leaves 200px (0.4).
      vi.spyOn(panel, 'getBoundingClientRect').mockReturnValue({
        top: 100,
        bottom: 600,
        height: 500,
        left: 0,
        right: 300,
        width: 300,
        x: 0,
        y: 100,
        toJSON: () => ({}),
      } as DOMRect);
      const bar = section().querySelector('.gx-env-bar') as HTMLElement;
      vi.spyOn(bar, 'getBoundingClientRect').mockReturnValue({ top: 425 } as DOMRect);
      const mouse = (target: EventTarget, type: string, clientY: number, buttons = 1) =>
        target.dispatchEvent(new MouseEvent(type, { clientY, buttons, button: 0, bubbles: true, cancelable: true }));
      mouse(bar, 'mousedown', 425);
      mouse(document, 'mousemove', 400);
      mouse(document, 'mouseup', 400, 0);
      await settle();
      expect(layout()).toEqual({ height: 0.4, collapsed: false });
      expect(section().style.flex).toMatch(/^0 0 40(\.00)?%$/);

      // Dragging it to the bottom collapses it.
      mouse(bar, 'mousedown', 400);
      mouse(document, 'mousemove', 590);
      mouse(document, 'mouseup', 590, 0);
      await settle();
      expect(layout()).toEqual({ height: 0.4, collapsed: true });

      // A remount keeps the layout.
      unmount!();
      const again = await mountExplorer();
      await openPanel(again);
      const s2 = again.element.querySelector('section[aria-label="Environment"]') as HTMLElement;
      expect(s2.querySelector('button[aria-label="Show environments"]')).not.toBeNull();
      (s2.querySelector('button[aria-label="Show environments"]') as HTMLElement).click();
      await settle();
      expect(s2.style.flex).toMatch(/^0 0 40(\.00)?%$/);
    });

    it('stores a value from the response in the active environment (post-response rule)', async () => {
      const w = await mountExplorer();
      await createEnvironment(w, 'Dev', [['host', 'dev']]);
      clickButton(dialog('Environments')!, 'Close');
      await settle();
      await openPanel(w);

      // The button sits in the toolbar while the panel is open and edits the active tab's rules.
      await w
        .find('.graphiql-toolbar button[aria-label="Post-response: store values in the environment"]')
        .trigger('click');
      await settle();
      const box = dialog('Post-response')!;
      expect(box).not.toBeNull();
      await change(box.querySelector('input[aria-label="Variable"]') as HTMLInputElement, 'token');
      await change(box.querySelector('input[aria-label="Response path"]') as HTMLInputElement, 'data..login');
      clickButton(box, 'Apply');
      await settle();
      expect(box.querySelector('[role="alert"]')?.textContent).toContain('not a valid response path');
      await change(box.querySelector('input[aria-label="Response path"]') as HTMLInputElement, 'data.login.token');
      clickButton(box, 'Apply');
      await settle();
      expect(dialog('Post-response')).toBeNull();

      // Login: the token lands in the environment, as a secret (the box was checked by default).
      nextResult = { data: { login: { token: 'tok-123' } } };
      await type(queryEditor(w), 'mutation Login { login }');
      await w.find('.execute-btn').trigger('click');
      await settle();
      const notices = Array.from(w.element.querySelectorAll('.graphiql-notice'))
        .map(n => n.textContent)
        .join(' ');
      expect(notices).toContain('Stored {{token}} in "Dev".');
      expect(notices).not.toContain('tok-123');
      const data = localStorage.getItem('graphiql:plugin:collections:local-data')!;
      expect(data).toContain('"key":"token"');
      expect(data).not.toContain('tok-123');
      expect(localStorage.getItem('graphiql:plugin:collections:secret-values')).toContain('tok-123');

      // The rule is saved with the request.
      await pressCtrlS(w);
      clickButton(dialog('Save request')!, 'Save');
      await settle();
      expect(storedData()!.nodes[1]!.request).toMatchObject({
        captures: [{ variable: 'token', path: 'data.login.token', secret: true }],
      });

      // Another request uses the token.
      nextResult = { data: { books: 'ok' } };
      await addTab(w, 'GraphQL');
      await type(headerEditor(w), '{"Authorization": "Bearer {{token}}"}');
      await w.find('.execute-btn').trigger('click');
      await settle();
      const calls = sent();
      expect(calls[calls.length - 1]![1]?.headers).toMatchObject({ Authorization: 'Bearer tok-123' });
    });

    describe('REST requests (COL-14)', () => {
      const urlInput = (w: Wrapper) => w.find('.graphiql-url-input').element as unknown as HTMLInputElement;
      const methodSelect = (w: Wrapper) => w.find('.graphiql-url-method').element as unknown as HTMLSelectElement;
      const bodyType = (w: Wrapper) => w.find('.graphiql-body-type').element as unknown as HTMLSelectElement;
      /** The REST calls the explorer made with `fetch`. */
      function stubFetch(status = 200, body: unknown = { ok: true }, headers: Record<string, string> = {}) {
        const fetchMock = vi.fn(
          async (_url: string, _init?: RequestInit) =>
            new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } }),
        );
        vi.stubGlobal('fetch', fetchMock);
        return fetchMock;
      }
      async function devEnvironment(w: Wrapper) {
        await createEnvironment(w, 'Dev', [
          ['base', 'https://api.example.com'],
          ['id', '7'],
          ['name', 'ann'],
          ['key', 'k-secret', true],
        ]);
        clickButton(dialog('Environments')!, 'Close');
        await settle();
      }
      const notices = (w: Wrapper) =>
        Array.from(w.element.querySelectorAll('.graphiql-notice'))
          .map(n => n.textContent)
          .join(' ');

      it('fills {{name}} in the URL, headers, body and form rows', async () => {
        const fetchMock = stubFetch();
        const w = await mountExplorer();
        await devEnvironment(w);
        await addTab(w, 'REST');
        await change(methodSelect(w), 'POST');
        await type(urlInput(w), '{{base}}/books/{{id}}?q={{ name }}');
        await change(bodyType(w), 'json');
        await type(queryEditor(w), '{"id": {{id}}, "who": "{{name}}"}');
        await type(headerEditor(w), '{"X-Id": "n-{{id}}", "X-Api-Key": "{{key}}"}');
        await w.find('.execute-btn').trigger('click');
        await settle();

        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0]!;
        expect(url).toBe('https://api.example.com/books/7?q=ann');
        expect(init?.body).toBe('{"id": 7, "who": "ann"}');
        expect(init?.headers).toMatchObject({ 'X-Id': 'n-7', 'X-Api-Key': 'k-secret' });

        // Form rows: key and value of enabled text rows.
        await change(bodyType(w), 'x-www-form-urlencoded');
        const form = () => w.element.querySelector('.graphiql-form-fields') as HTMLElement;
        if (!form().querySelector('input[aria-label="Key"]')) {
          clickButton(form(), 'Add field');
          await settle();
        }
        await change(form().querySelector('input[aria-label="Key"]') as HTMLInputElement, 'user_{{id}}');
        await change(form().querySelector('input[aria-label="Value"]') as HTMLInputElement, '{{name}}');
        await w.find('.execute-btn').trigger('click');
        await settle();
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(String(fetchMock.mock.calls[1]![1]?.body)).toBe('user_7=ann');
      });

      it('stops on an unknown name or a Postman dynamic variable', async () => {
        const fetchMock = stubFetch();
        const w = await mountExplorer();
        await devEnvironment(w);
        await addTab(w, 'REST');
        await type(urlInput(w), '{{base}}/books/{{missing}}');
        await w.find('.execute-btn').trigger('click');
        await settle();
        expect(fetchMock).not.toHaveBeenCalled();
        expect(responseText(w)).toBe('Environment "Dev": {{missing}} is not defined. The request was not sent.');

        await type(urlInput(w), '{{base}}/books/{{$guid}}');
        await w.find('.execute-btn').trigger('click');
        await settle();
        expect(fetchMock).not.toHaveBeenCalled();
        expect(responseText(w)).toContain('{{$guid}} is a Postman dynamic variable');

        // A placeholder in the body of a GET (body type none) is not read.
        await type(urlInput(w), '{{base}}/books');
        await w.find('.execute-btn').trigger('click');
        await settle();
        expect(fetchMock).toHaveBeenCalledTimes(1);
      });

      it('stores values from the status, headers and body (post-response rules)', async () => {
        const fetchMock = stubFetch(201, { token: 'tok-9', user: { id: 4 } }, { 'x-request-id': 'r-5' });
        const w = await mountExplorer();
        await devEnvironment(w);
        await addTab(w, 'REST');
        await change(methodSelect(w), 'POST');
        await type(urlInput(w), '{{base}}/login');

        await openPanel(w);
        await w
          .find('.graphiql-toolbar button[aria-label="Post-response: store values in the environment"]')
          .trigger('click');
        await settle();
        const box = dialog('Post-response')!;
        expect(box.textContent).toContain('A path starts at');
        expect((box.querySelector('input[aria-label="Response path"]') as HTMLInputElement).placeholder).toBe(
          'body.token',
        );
        const rules: [string, string, boolean][] = [
          ['token', 'body.token', true],
          ['rid', 'headers.X-Request-Id', false],
          ['code', 'status', false],
          ['uid', 'body.user.id', false],
        ];
        for (let i = 0; i < rules.length; i++) {
          if (i) {
            clickButton(box, 'Add rule');
            await settle();
          }
          const tr = box.querySelectorAll('tbody tr')[i]!;
          const [variable, path, secret] = rules[i]!;
          await change(tr.querySelector('input[aria-label="Variable"]') as HTMLInputElement, variable);
          await change(tr.querySelector('input[aria-label="Response path"]') as HTMLInputElement, path);
          const flag = tr.querySelector('input[aria-label="Secret"]') as HTMLInputElement;
          if (flag.checked !== secret) await check(flag);
        }
        clickButton(box, 'Apply');
        await settle();
        expect(dialog('Post-response')).toBeNull();

        await w.find('.execute-btn').trigger('click');
        await settle();
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(notices(w)).toContain('Stored {{token}}, {{rid}}, {{code}}, {{uid}} in "Dev".');
        expect(notices(w)).not.toContain('tok-9');
        const data = localStorage.getItem('graphiql:plugin:collections:local-data')!;
        expect(data).toContain('"key":"rid","value":"r-5"');
        expect(data).toContain('"key":"code","value":"201"');
        expect(data).toContain('"key":"uid","value":"4"');
        expect(data).not.toContain('tok-9');
        expect(localStorage.getItem('graphiql:plugin:collections:secret-values')).toContain('tok-9');

        // The next request uses the token.
        await type(urlInput(w), '{{base}}/me');
        await change(methodSelect(w), 'GET');
        await type(headerEditor(w), '{"Authorization": "Bearer {{token}}"}');
        await w.find('.execute-btn').trigger('click');
        await settle();
        expect(fetchMock.mock.calls[1]![1]?.headers).toMatchObject({ Authorization: 'Bearer tok-9' });
      });
    });

    describe('imported REST requests against the demo REST API (COL-16)', () => {
      let server: Server;
      let base = '';
      const books: DemoBook[] = [{ id: '1', title: 'Refactoring', author: 'Martin Fowler', year: 1999 }];
      beforeAll(async () => {
        server = createServer(createRestApi({ books, tokens: new Map() }));
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
        base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
      });
      afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));

      /** Waits for real network I/O (the demo server), not only for promises. */
      async function until(check: () => boolean, what: string) {
        for (let i = 0; i < 100; i++) {
          await settle();
          if (check()) return;
          await new Promise(resolve => setTimeout(resolve, 20));
        }
        throw new Error(`Timed out waiting for ${what}`);
      }
      const notices = (w: Wrapper) =>
        Array.from(w.element.querySelectorAll('.graphiql-notice'))
          .map(n => n.textContent)
          .join(' ');
      async function openRow(w: Wrapper, label: string) {
        await openPanel(w);
        const row = Array.from(w.element.querySelectorAll('.graphiql-tree-row')).find(
          r => r.querySelector('.graphiql-tree-label')?.textContent?.trim() === label,
        ) as HTMLElement | undefined;
        expect(row, label).toBeTruthy();
        row!.click();
        await settle();
      }
      async function send(w: Wrapper) {
        const before = responseText(w);
        await w.find('.execute-btn').trigger('click');
        await until(() => !w.find('.graphiql-spinner').exists() && responseText(w) !== before, 'the response');
        return responseText(w);
      }

      const postman = () =>
        JSON.stringify({
          info: { name: 'Demo REST', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
          item: [
            {
              name: 'Login',
              request: {
                method: 'POST',
                url: '{{baseUrl}}/login',
                body: {
                  mode: 'raw',
                  raw: '{"name": "{{user}}", "password": "demo"}',
                  options: { raw: { language: 'json' } },
                },
              },
              event: [
                {
                  listen: 'test',
                  script: {
                    exec: [
                      'const body = pm.response.json();',
                      'pm.environment.set("token", body.token);',
                      "pm.environment.set('requestId', pm.response.headers.get('X-Request-Id'));",
                      'pm.environment.set("loginStatus", pm.response.code);',
                    ],
                  },
                },
              ],
            },
            {
              name: 'Add book',
              request: {
                method: 'POST',
                url: '{{baseUrl}}/books',
                auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{token}}', type: 'string' }] },
                body: {
                  mode: 'raw',
                  raw: '{"title": "Imported", "author": "{{user}}", "year": 2026}',
                  options: { raw: { language: 'json' } },
                },
              },
            },
            {
              name: 'Get book',
              request: {
                method: 'GET',
                url: {
                  raw: '{{baseUrl}}/books/:bookId',
                  host: ['{{baseUrl}}'],
                  path: ['books', ':bookId'],
                  variable: [{ key: 'bookId', value: '1' }],
                },
              },
            },
            {
              name: 'Upload note',
              request: {
                method: 'POST',
                url: '{{baseUrl}}/upload',
                body: {
                  mode: 'urlencoded',
                  urlencoded: [
                    { key: 'note', value: 'by {{user}}' },
                    { key: 'off', value: 'x', disabled: true },
                  ],
                },
              },
            },
          ],
          variable: [
            { key: 'baseUrl', value: base },
            { key: 'user', value: 'ann' },
          ],
        });

      it('imports a Postman collection, opens its REST requests and sends them', async () => {
        const w = await mountExplorer();
        const preview = await importText(w, postman());
        expect(preview).toContain('Postman collection: 1 collection, 4 requests, 1 environment.');
        expect(treeLabels(w)).toEqual(['Demo REST', 'Login', 'Add book', 'Get book', 'Upload note']);
        if ((await activeEnv(w)) !== 'Demo REST variables') await chooseEnv(w, 'Demo REST variables');

        // Login: the script became rules on the body, a header and the status.
        await openRow(w, 'Login');
        expect(w.find('.graphiql-tab-active').text()).toContain('POST {{baseUrl}}/login');
        const login = JSON.parse(await send(w));
        expect(login.user).toEqual({ name: 'ann' });
        await until(() => notices(w).includes('Stored'), 'the post-response notice');
        expect(notices(w)).toContain('Stored {{token}}, {{requestId}}, {{loginStatus}} in "Demo REST variables".');
        expect(notices(w)).not.toContain(login.token);
        // The import marks captured variables secret: all three values stay in this browser.
        const secrets = JSON.parse(localStorage.getItem('graphiql:plugin:collections:secret-values')!);
        expect(Object.values(secrets)[0]).toEqual({
          token: login.token,
          requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
          loginStatus: '200',
        });
        expect(localStorage.getItem('graphiql:plugin:collections:local-data')).not.toContain(login.token);

        // Bearer auth from the import, with the stored token.
        await openRow(w, 'Add book');
        expect(JSON.parse(await send(w))).toEqual({ id: '2', title: 'Imported', author: 'ann', year: 2026 });
        expect(books).toHaveLength(2);

        // Path variable filled at import.
        await openRow(w, 'Get book');
        expect(JSON.parse(await send(w))).toMatchObject({ id: '1', title: 'Refactoring' });

        // URL-encoded rows: placeholders filled, the disabled row not sent.
        await openRow(w, 'Upload note');
        expect(JSON.parse(await send(w))).toEqual({
          kind: 'x-www-form-urlencoded',
          fields: [{ key: 'note', type: 'text', length: 'by ann'.length }],
        });
      });
    });

    it('reports a missing path and a missing environment', async () => {
      const w = await mountExplorer();
      await openPanel(w);
      await w
        .find('.graphiql-toolbar button[aria-label="Post-response: store values in the environment"]')
        .trigger('click');
      await settle();
      const box = dialog('Post-response')!;
      await change(box.querySelector('input[aria-label="Variable"]') as HTMLInputElement, 'token');
      await change(box.querySelector('input[aria-label="Response path"]') as HTMLInputElement, 'data.login.token');
      clickButton(box, 'Apply');
      await settle();

      await w.find('.execute-btn').trigger('click');
      await settle();
      expect(w.element.querySelector('.graphiql-notice')?.textContent).toContain(
        'no environment is selected, so {{token}} was not stored',
      );

      await createEnvironment(w, 'Dev', [['host', 'dev']]);
      clickButton(dialog('Environments')!, 'Close');
      await settle();
      await w.find('.execute-btn').trigger('click');
      await settle();
      expect(
        Array.from(w.element.querySelectorAll('.graphiql-notice'))
          .map(n => n.textContent)
          .join(' '),
      ).toContain('Not in the response: data.login.token.');
    });
  });
});
