// Insomnia v4 export files (JSON, `__export_format: 4`). No DOM, no Vue.
//
// - Each workspace becomes a collection, request groups become folders, in Insomnia's order (`metaSortKey`).
// - GraphQL requests (`application/graphql` body, or a JSON body with a `query` string) are imported; the rest is
//   skipped and listed. The URL is not kept.
// - `{{ _.name }}` becomes `{{name}}`. Template tags (`{% response ... %}`) cannot run here: they are counted.
// - Bearer and API-key auth become headers; credential headers with a literal value are left out.
// - Environments: each sub environment, with the base environment's values under its own. Only a base
//   environment: that one. Nested values become dotted names (`api.url`).
import { LIMITS } from '../limits';
import type { PortableEnvironment, PortableNode } from '../types';
import {
  cleanName,
  cleanVariables,
  fitRequest,
  graphqlFromJsonBody,
  headersText,
  ImportError,
  ImportNotes,
  isObject,
  list,
  str,
  type ImportResult,
  type Json,
} from './common';

export function isInsomniaExport(data: unknown): data is Json {
  return (
    isObject(data) && data._type === 'export' && Number(data.__export_format) === 4 && Array.isArray(data.resources)
  );
}

/** `{{ _.name }}` (Insomnia) as `{{name}}`. */
export function insomniaPlaceholders(text: string): string {
  return text.replace(/\{\{\s*_\.([A-Za-z0-9_.-]+)\s*\}\}/g, '{{$1}}');
}

const TEMPLATE_TAG = /\{%.*?%\}/s;

/** Flattens `{ api: { url: 'x' } }` to `api.url`. */
function flatten(data: Json, prefix = '', out: { key: string; value: unknown }[] = []) {
  for (const [key, value] of Object.entries(data)) {
    const name = prefix ? `${prefix}.${key}` : key;
    if (isObject(value)) flatten(value, name, out);
    else out.push({ key: name, value });
  }
  return out;
}

const bySortKey = (a: Json, b: Json) => Number(a.metaSortKey ?? 0) - Number(b.metaSortKey ?? 0);

export function importInsomnia(data: Json): ImportResult {
  const notes = new ImportNotes();
  const skipped: string[] = [];
  const resources = list(data.resources).filter(isObject);
  const children = new Map<string, Json[]>();
  for (const r of resources) {
    const parent = str(r.parentId);
    children.set(parent, [...(children.get(parent) ?? []), r]);
  }
  let templateTags = 0;
  const convert = (text: string) => {
    if (TEMPLATE_TAG.test(text)) templateTags++;
    return insomniaPlaceholders(text);
  };

  function request(r: Json, path: string): PortableNode | null {
    const name = cleanName(r.name);
    const body = isObject(r.body) ? r.body : {};
    const mime = str(body.mimeType).toLowerCase();
    const parts =
      mime === 'application/graphql' || mime.startsWith('application/json')
        ? graphqlFromJsonBody(str(body.text))
        : null;
    if (!parts || !parts.query.trim()) {
      skipped.push(`${path} / ${name}`);
      return null;
    }
    notes.countNode();
    const headers: { name: string; value: string }[] = [];
    const auth = isObject(r.authentication) ? r.authentication : null;
    if (auth && auth.disabled !== true && auth.type) {
      if (auth.type === 'bearer' && str(auth.token)) {
        headers.push({ name: 'Authorization', value: `${str(auth.prefix) || 'Bearer'} ${convert(str(auth.token))}` });
      } else if (auth.type === 'apikey' && str(auth.key) && (str(auth.addTo) || 'header') === 'header') {
        headers.push({ name: str(auth.key), value: convert(str(auth.value)) });
      } else if (auth.type !== 'none') {
        notes.unsupportedAuth++;
      }
    }
    for (const h of list(r.headers).filter(isObject)) {
      if (h.disabled === true) continue;
      headers.push({ name: str(h.name), value: convert(str(h.value)) });
    }
    const fitted = fitRequest(
      {
        query: convert(parts.query),
        variables: convert(parts.variables),
        headers: headersText(headers, notes),
        operationName: parts.operationName,
        description: str(r.description),
      },
      notes,
    );
    return fitted ? { kind: 'request', name, request: fitted } : null;
  }

  function below(parentId: string, path: string, depth: number): PortableNode[] {
    const out: PortableNode[] = [];
    for (const r of (children.get(parentId) ?? []).slice().sort(bySortKey)) {
      if (r._type === 'request_group') {
        const name = cleanName(r.name);
        if (depth > LIMITS.importDepth) {
          notes.other.push(`Folders deeper than ${LIMITS.importDepth} levels were left out ("${name}").`);
          continue;
        }
        notes.countNode();
        out.push({ kind: 'folder', name, children: below(str(r._id), `${path} / ${name}`, depth + 1) });
      } else if (r._type === 'request') {
        const node = request(r, path);
        if (node) out.push(node);
      } else if (r._type === 'grpc_request' || r._type === 'websocket_request') {
        skipped.push(`${path} / ${cleanName(r.name)}`);
      }
    }
    return out;
  }

  const workspaces = resources.filter(r => r._type === 'workspace');
  if (!workspaces.length) throw new ImportError('The Insomnia file has no workspace.');
  const collections: PortableNode[] = [];
  const environments: PortableEnvironment[] = [];
  for (const w of workspaces) {
    const name = cleanName(w.name, 'Insomnia collection');
    notes.countNode();
    collections.push({ kind: 'collection', name, children: below(str(w._id), name, 1) });

    const base = (children.get(str(w._id)) ?? []).find(r => r._type === 'environment');
    if (!base) continue;
    const baseData = isObject(base.data) ? flatten(base.data) : [];
    const subs = (children.get(str(base._id)) ?? []).filter(r => r._type === 'environment').sort(bySortKey);
    const prefix = workspaces.length > 1 ? `${name}: ` : '';
    const make = (envName: string, entries: { key: string; value: unknown }[]) => {
      // Own values first: `cleanVariables` keeps the first of each name.
      const variables = cleanVariables(
        entries.map(e => ({ key: e.key, value: typeof e.value === 'string' ? convert(e.value) : e.value })),
        notes,
      );
      if (variables.length) environments.push({ name: cleanName(prefix + envName), variables });
    };
    if (subs.length) {
      for (const sub of subs)
        make(cleanName(sub.name), [...(isObject(sub.data) ? flatten(sub.data) : []), ...baseData]);
    } else {
      make(cleanName(base.name, 'Base Environment'), baseData);
    }
  }
  if (templateTags) {
    notes.other.push(
      `${templateTags} ${templateTags === 1 ? 'value uses' : 'values use'} Insomnia template tags ({% ... %}), ` +
        'which do not run here; replace them with {{name}} placeholders.',
    );
  }
  return { format: 'insomnia', collections, environments, skipped, notes: notes.notes() };
}
