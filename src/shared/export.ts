// Export to this package's own format, and creating an imported tree through any `createNode` (adapter or store).
// No DOM, no Vue. An export never holds a secret value or a literal credential (header, URL query parameter, form
// field). Version 2 only when the file holds a REST request, so older plugins still read GraphQL-only exports.
import { EXPORT_FORMAT } from './import/native';
import { isHttpRequest, requestForStorage } from './requests';
import type {
  CollectionNode,
  CollectionsExport,
  Environment,
  GraphqlRequest,
  NewNode,
  PortableEnvironment,
  PortableNode,
} from './types';

const byPosition = (a: CollectionNode, b: CollectionNode) => a.position - b.position || a.name.localeCompare(b.name);

/** The subtrees at `rootIds` (all collections when absent) and the environments, as an export file. */
export function buildExport(
  nodes: CollectionNode[],
  environments: Environment[],
  rootIds?: string[],
  now = new Date(),
): CollectionsExport {
  const children = new Map<string | null, CollectionNode[]>();
  for (const n of nodes) children.set(n.parentId, [...(children.get(n.parentId) ?? []), n]);
  for (const list of children.values()) list.sort(byPosition);

  let hasHttp = false;
  const portable = (node: CollectionNode): PortableNode => {
    if (node.kind === 'request') {
      const r = node.request;
      const captures = r?.captures?.length ? { captures: r.captures.map(c => ({ ...c })) } : {};
      if (isHttpRequest(r)) {
        hasHttp = true;
        const request = requestForStorage({ ...r, formFields: r.formFields.map(f => ({ ...f })), ...captures });
        if (!request.captures) delete request.captures;
        return { kind: 'request', name: node.name, request };
      }
      const g = r as GraphqlRequest | undefined;
      return {
        kind: 'request',
        name: node.name,
        request: requestForStorage({
          query: g?.query ?? '',
          variables: g?.variables ?? '',
          headers: g?.headers ?? '',
          operationName: g?.operationName ?? null,
          description: g?.description ?? '',
          ...captures,
        }),
      };
    }
    return { kind: node.kind, name: node.name, children: (children.get(node.id) ?? []).map(portable) };
  };

  const byId = new Map(nodes.map(n => [n.id, n]));
  const roots = rootIds
    ? rootIds.map(id => byId.get(id)).filter((n): n is CollectionNode => !!n)
    : (children.get(null) ?? []);
  const collections = roots.map(n => ({ ...portable(n), kind: 'collection' as const }));
  return {
    format: EXPORT_FORMAT,
    version: hasHttp ? 2 : 1,
    exportedAt: now.toISOString(),
    collections,
    environments: environments
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((e): PortableEnvironment => ({
        name: e.name,
        variables: e.variables.map(v => ({ key: v.key, value: v.secret ? '' : v.value, secret: v.secret })),
      })),
  };
}

/** A file name for an export: letters, digits, `-` and `_` from `name`, then `.collections.json`. */
export function exportFileName(name: string): string {
  const base = name
    .normalize('NFKD')
    .replace(/[^\w-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${base || 'collections'}.collections.json`;
}

/**
 * Creates `collections` with everything below them, depth first, in order. Returns the created nodes. When a
 * create fails, the collections created so far are removed (best effort) and the error is thrown again.
 */
export async function createTrees(
  workspaceId: string,
  collections: PortableNode[],
  createNode: (input: NewNode) => Promise<CollectionNode>,
  removeNode: (id: string, version: number) => Promise<void>,
): Promise<CollectionNode[]> {
  const created: CollectionNode[] = [];
  const walk = async (node: PortableNode, parentId: string | null) => {
    const saved = await createNode({
      workspaceId,
      parentId,
      kind: node.kind,
      name: node.name,
      ...(node.kind === 'request' ? { request: node.request } : {}),
    });
    created.push(saved);
    if (node.kind !== 'request') for (const child of node.children ?? []) await walk(child, saved.id);
  };
  try {
    for (const collection of collections) await walk({ ...collection, kind: 'collection' }, null);
  } catch (error) {
    for (const node of created.filter(n => n.parentId === null)) {
      await removeNode(node.id, node.version).catch(() => undefined);
    }
    throw error;
  }
  return created;
}
