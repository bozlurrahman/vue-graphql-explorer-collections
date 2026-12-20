// Insomnia v4 export files (JSON, `__export_format: 4`). No DOM, no Vue.
//
// This module only reads Insomnia's shapes and returns `VendorRequest` objects; `toSavedRequest` (common.ts)
// applies the rules every vendor shares (COL-16).
// - Each workspace becomes a collection, request groups become folders, in Insomnia's order (`metaSortKey`).
// - An `application/graphql` body, or a JSON body with a `query` string, is a GraphQL request (no URL). Every other
//   request is a REST request: method, URL plus enabled `parameters`, headers, JSON / text / XML bodies, urlencoded
//   and multipart rows (files by name only), binary bodies (file name only). Unknown body types, gRPC and WebSocket
//   requests are skipped and listed.
// - `{{ _.name }}` becomes `{{name}}`. Template tags (`{% response ... %}`) cannot run here: they are counted.
// - Bearer, API key (header or query) and Basic auth as placeholders; other types are counted.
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
  type ImportResult,
  type Json,
  type VendorAuth,
  type VendorBody,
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

  function auth(r: Json): VendorAuth | null {
    const a = isObject(r.authentication) ? r.authentication : null;
    if (!a || a.disabled === true || !str(a.type) || a.type === 'none') return null;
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

  function request(r: Json, path: string): PortableNode | null {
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
        auth: auth(r),
        body: body(r),
        captures: [],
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
  const withSecrets = addSecretVariables(environments, notes, `${collections[0]?.name ?? 'Insomnia'} variables`);
  return { format: 'insomnia', collections, environments: withSecrets, skipped, notes: notes.notes() };
}
