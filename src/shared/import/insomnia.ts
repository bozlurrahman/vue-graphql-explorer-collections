// Insomnia exports: v4 (JSON, `__export_format: 4`) and v5 (YAML, `type: collection.insomnia.rest/5.0`; the YAML is
// parsed in index.ts). No DOM, no Vue.
//
// This module only reads Insomnia's shapes and returns `VendorRequest` objects; `toSavedRequest` (common.ts)
// applies the rules every vendor shares (COL-16). v4 and v5 hold the same request fields (a flat resource list in
// v4, a tree in v5), so one reader serves both.
// - v4: each workspace becomes a collection, request groups become folders, in Insomnia's order (`metaSortKey`).
//   v5: the file is one collection, `children` make folders, in `meta.sortKey` order.
// - An `application/graphql` body, or a JSON body with a `query` string, is a GraphQL request (no URL). Every other
//   request is a REST request: method, URL plus enabled `parameters`, headers, JSON / text / XML bodies, urlencoded
//   and multipart rows (files by name only), binary bodies (file name only). Unknown body types, gRPC and WebSocket
//   requests are skipped and listed.
// - `{{ _.name }}` becomes `{{name}}`. Template tags (`{% response ... %}`) cannot run here: they are counted.
// - Bearer, API key (header or query) and Basic auth as placeholders; other types are counted. A request without
//   its own auth takes its folder's (Insomnia's "inherit").
// - v5 after-response scripts that only store response values (`insomnia.environment.set('token',
//   insomnia.response.json().token)`) become post-response rules, as for Postman.
// - Environments: each sub environment, with the base environment's values under its own. Only a base
//   environment: that one. Nested values become dotted names (`api.url`).
import { LIMITS } from '../limits';
import type { PortableEnvironment, PortableNode } from '../types';
import {
  addSecretVariables,
  cleanName,
  cleanVariables,
  ImportError,
  ImportNotes,
  isObject,
  list,
  str,
  toSavedRequest,
  type ImportFormat,
  type ImportResult,
  type Json,
  type VendorAuth,
  type VendorBody,
  type VendorCapture,
} from './common';
import { scriptToCaptures } from './postman';

export function isInsomniaExport(data: unknown): data is Json {
  return (
    isObject(data) && data._type === 'export' && Number(data.__export_format) === 4 && Array.isArray(data.resources)
  );
}

/** `type` of an Insomnia v5 collection or design document file. */
export const INSOMNIA_V5_TYPE = /^(collection|spec)\.insomnia\.rest\/5\./;

export function isInsomniaV5(data: unknown): data is Json {
  return isObject(data) && INSOMNIA_V5_TYPE.test(str(data.type));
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

const AUTH_NAMES: Record<string, string> = {
  oauth1: 'OAuth 1',
  oauth2: 'OAuth 2',
  digest: 'Digest',
  iam: 'AWS IAM',
  hawk: 'Hawk',
  ntlm: 'NTLM',
  asap: 'ASAP',
  netrc: 'Netrc',
};

const v4Order = (a: Json, b: Json) => Number(a.metaSortKey ?? 0) - Number(b.metaSortKey ?? 0);
const v5Order = (a: Json, b: Json) =>
  Number((isObject(a.meta) ? a.meta.sortKey : 0) ?? 0) - Number((isObject(b.meta) ? b.meta.sortKey : 0) ?? 0);

/** The request, folder and environment readers both versions share, with their notes. */
function createReader() {
  const notes = new ImportNotes();
  const skipped: string[] = [];
  const environments: PortableEnvironment[] = [];
  let templateTags = 0;
  const convert = (text: string) => {
    if (TEMPLATE_TAG.test(text)) templateTags++;
    return insomniaPlaceholders(text);
  };

  /** The item's own auth; `undefined` when it has none of its own (it inherits). */
  function ownAuth(r: Json): VendorAuth | null | undefined {
    const a = isObject(r.authentication) ? r.authentication : null;
    if (!a || !str(a.type) || a.type === 'inherit') return undefined;
    if (a.disabled === true || a.type === 'none') return null;
    if (a.type === 'bearer') return { type: 'bearer', token: convert(str(a.token)), prefix: str(a.prefix) };
    if (a.type === 'apikey') {
      return {
        type: 'apikey',
        key: str(a.key),
        value: convert(str(a.value)),
        in: str(a.addTo) === 'queryParams' ? 'query' : 'header',
      };
    }
    if (a.type === 'basic') return { type: 'basic' };
    return { type: 'other', name: AUTH_NAMES[str(a.type)] ?? str(a.type).slice(0, 40) };
  }

  /** Auth for the items below `r`: its own, or what it inherited. */
  function authBelow(r: Json, inherited: VendorAuth | null): VendorAuth | null {
    const own = ownAuth(r);
    return own === undefined ? inherited : own;
  }

  function body(r: Json): VendorBody {
    const b = isObject(r.body) ? r.body : {};
    const mime = str(b.mimeType).toLowerCase().split(';')[0]!.trim();
    const params = () =>
      list(b.params)
        .filter(isObject)
        .map(p => ({
          key: convert(str(p.name)),
          value: p.type === 'file' ? str(p.fileName) : convert(str(p.value)),
          type: p.type === 'file' ? ('file' as const) : ('text' as const),
          enabled: p.disabled !== true,
        }));
    if (mime === 'application/graphql') return { mode: 'raw', text: convert(str(b.text)), language: 'json' };
    if (mime === 'application/x-www-form-urlencoded') return { mode: 'urlencoded', fields: params() };
    if (mime === 'multipart/form-data') return { mode: 'formdata', fields: params() };
    if (str(b.fileName) && (!mime || mime === 'application/octet-stream'))
      return { mode: 'file', path: str(b.fileName) };
    if (!mime) return str(b.text) ? { mode: 'raw', text: convert(str(b.text)), language: '' } : { mode: 'none' };
    if (/[/+]json$/.test(mime)) return { mode: 'raw', text: convert(str(b.text)), language: 'json' };
    if (/[/+]xml$/.test(mime)) return { mode: 'raw', text: convert(str(b.text)), language: 'xml' };
    if (mime.startsWith('text/')) return { mode: 'raw', text: convert(str(b.text)), language: 'text' };
    return { mode: 'unknown' };
  }

  function url(r: Json): string {
    const base = convert(str(r.url));
    const query = list(r.parameters)
      .filter(isObject)
      .filter(p => p.disabled !== true && str(p.name))
      .map(p => `${convert(str(p.name))}=${convert(str(p.value))}`)
      .join('&');
    if (!query) return base;
    const hash = base.indexOf('#');
    const head = hash < 0 ? base : base.slice(0, hash);
    const glue = head.includes('?') ? '&' : '?';
    return head + glue + query + (hash < 0 ? '' : base.slice(hash));
  }

  /** v5 `scripts.afterResponse` as rules, when it only stores response values; otherwise counted. */
  function captures(r: Json): VendorCapture[] {
    const scripts = isObject(r.scripts) ? r.scripts : {};
    const after = str(scripts.afterResponse).trim();
    const before = str(scripts.preRequest).trim();
    if (before) notes.scripts++;
    if (!after) return [];
    const rules = scriptToCaptures(after.replace(/\binsomnia\./g, 'pm.').split('\n'));
    if (!rules) {
      notes.scripts++;
      return [];
    }
    return rules;
  }

  function request(r: Json, path: string, inherited: VendorAuth | null): PortableNode | null {
    const name = cleanName(r.name);
    const saved = toSavedRequest(
      {
        name,
        description: str(r.description),
        method: str(r.method) || 'GET',
        url: url(r),
        headers: list(r.headers)
          .filter(isObject)
          .map(h => ({ name: str(h.name), value: convert(str(h.value)), enabled: h.disabled !== true })),
        auth: authBelow(r, inherited),
        body: body(r),
        captures: captures(r),
      },
      notes,
    );
    if (saved === 'skip') {
      skipped.push(`${path} / ${name}`);
      return null;
    }
    notes.countNode();
    return saved ? { kind: 'request', name, request: saved } : null;
  }

  /** Adds an environment from its own entries, then the base entries (`cleanVariables` keeps the first of each). */
  function environment(name: string, entries: { key: string; value: unknown }[]) {
    const variables = cleanVariables(
      entries.map(e => ({ key: e.key, value: typeof e.value === 'string' ? convert(e.value) : e.value })),
      notes,
    );
    if (variables.length) environments.push({ name: cleanName(name), variables });
  }

  /** Base and sub environments: one per sub environment over the base values, or the base alone. */
  function environmentsFrom(base: Json, subs: Json[], prefix: string) {
    const baseData = isObject(base.data) ? flatten(base.data) : [];
    if (subs.length) {
      for (const sub of subs) {
        environment(prefix + cleanName(sub.name), [...(isObject(sub.data) ? flatten(sub.data) : []), ...baseData]);
      }
    } else {
      environment(prefix + cleanName(base.name, 'Base Environment'), baseData);
    }
  }

  function folderTooDeep(name: string, depth: number) {
    if (depth <= LIMITS.importDepth) return false;
    notes.other.push(`Folders deeper than ${LIMITS.importDepth} levels were left out ("${name}").`);
    return true;
  }

  function result(format: ImportFormat, collections: PortableNode[]): ImportResult {
    if (templateTags) {
      notes.other.push(
        `${templateTags} ${templateTags === 1 ? 'value uses' : 'values use'} Insomnia template tags ({% ... %}), ` +
          'which do not run here; replace them with {{name}} placeholders.',
      );
    }
    const withSecrets = addSecretVariables(environments, notes, `${collections[0]?.name ?? 'Insomnia'} variables`);
    return { format, collections, environments: withSecrets, skipped, notes: notes.notes() };
  }

  return { notes, skipped, request, authBelow, environmentsFrom, folderTooDeep, result };
}

export function importInsomnia(data: Json): ImportResult {
  const reader = createReader();
  const resources = list(data.resources).filter(isObject);
  const children = new Map<string, Json[]>();
  for (const r of resources) {
    const parent = str(r.parentId);
    children.set(parent, [...(children.get(parent) ?? []), r]);
  }

  function below(parentId: string, path: string, depth: number, auth: VendorAuth | null): PortableNode[] {
    const out: PortableNode[] = [];
    for (const r of (children.get(parentId) ?? []).slice().sort(v4Order)) {
      if (r._type === 'request_group') {
        const name = cleanName(r.name);
        if (reader.folderTooDeep(name, depth)) continue;
        reader.notes.countNode();
        out.push({
          kind: 'folder',
          name,
          children: below(str(r._id), `${path} / ${name}`, depth + 1, reader.authBelow(r, auth)),
        });
      } else if (r._type === 'request') {
        const node = reader.request(r, path, auth);
        if (node) out.push(node);
      } else if (r._type === 'grpc_request' || r._type === 'websocket_request') {
        reader.skipped.push(`${path} / ${cleanName(r.name)}`);
      }
    }
    return out;
  }

  const workspaces = resources.filter(r => r._type === 'workspace');
  if (!workspaces.length) throw new ImportError('The Insomnia file has no workspace.');
  const collections: PortableNode[] = [];
  for (const w of workspaces) {
    const name = cleanName(w.name, 'Insomnia collection');
    reader.notes.countNode();
    collections.push({ kind: 'collection', name, children: below(str(w._id), name, 1, null) });

    const base = (children.get(str(w._id)) ?? []).find(r => r._type === 'environment');
    if (!base) continue;
    const subs = (children.get(str(base._id)) ?? []).filter(r => r._type === 'environment').sort(v4Order);
    reader.environmentsFrom(base, subs, workspaces.length > 1 ? `${name}: ` : '');
  }
  return reader.result('insomnia', collections);
}

/** gRPC (`greq_`) and WebSocket (`ws-req_`) requests, by their `meta.id` prefix. */
const V5_SKIPPED = /^(greq_|ws-req_)/;

export function importInsomniaV5(data: Json): ImportResult {
  const reader = createReader();
  const name = cleanName(data.name, 'Insomnia collection');

  function below(items: unknown, path: string, depth: number, auth: VendorAuth | null): PortableNode[] {
    const out: PortableNode[] = [];
    for (const r of list(items).filter(isObject).sort(v5Order)) {
      const id = isObject(r.meta) ? str(r.meta.id) : '';
      if (Array.isArray(r.children)) {
        const folder = cleanName(r.name);
        if (reader.folderTooDeep(folder, depth)) continue;
        reader.notes.countNode();
        out.push({
          kind: 'folder',
          name: folder,
          children: below(r.children, `${path} / ${folder}`, depth + 1, reader.authBelow(r, auth)),
        });
      } else if (V5_SKIPPED.test(id) || 'protoMethodName' in r) {
        reader.skipped.push(`${path} / ${cleanName(r.name)}`);
      } else {
        const node = reader.request(r, path, auth);
        if (node) out.push(node);
      }
    }
    return out;
  }

  reader.notes.countNode();
  const collections: PortableNode[] = [
    { kind: 'collection', name, children: below(data.collection, name, 1, reader.authBelow(data, null)) },
  ];
  const envs = isObject(data.environments) ? data.environments : null;
  if (envs) reader.environmentsFrom(envs, list(envs.subEnvironments).filter(isObject).sort(v5Order), '');
  return reader.result('insomnia-v5', collections);
}
