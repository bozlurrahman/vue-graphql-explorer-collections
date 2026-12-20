// Postman collection v2.0 / v2.1 and Postman environment files. No DOM, no Vue.
//
// This module only reads Postman's shapes and returns `VendorRequest` objects; `toSavedRequest` (common.ts) applies
// the rules every vendor shares (COL-16).
// - Folders become folders, the collection becomes one collection. A `graphql` body, or a JSON body with a `query`
//   string, is a GraphQL request (no URL: the explorer sends it to its own endpoint). Every other request is a REST
//   request: method, URL (path variables `:id` filled from `url.variable`, or `{{id}}`; disabled query parameters
//   left out), headers, raw bodies with their language, urlencoded and form-data rows (files by name only), binary
//   bodies (file name only). Unknown body modes and methods are skipped and listed.
// - Auth (inherited from folders and the collection): Bearer, API key (header or query), Basic as placeholders;
//   other types are counted.
// - Post-response (`test`) scripts that only store response values (`pm.response.json()...`,
//   `pm.response.headers.get(...)`, `pm.response.code`) with `pm.environment.set(...)` become post-response rules.
//   Other scripts are counted, not imported. Saved example responses are not imported.
// - Collection variables become an environment named after the collection.
import { LIMITS } from '../limits';
import type { PortableEnvironment, PortableNode } from '../types';
import {
  addSecretVariables,
  cleanName,
  cleanVariables,
  ImportNotes,
  isObject,
  list,
  str,
  toSavedRequest,
  variablesText,
  type ImportResult,
  type Json,
  type VendorAuth,
  type VendorBody,
  type VendorCapture,
  type VendorRequest,
} from './common';

export function isPostmanCollection(data: unknown): data is Json {
  if (!isObject(data) || !isObject(data.info) || !Array.isArray(data.item)) return false;
  return /postman\.com\/json\/collection\/v2\./.test(str(data.info.schema));
}

export function isPostmanEnvironment(data: unknown): data is Json {
  return (
    isObject(data) &&
    Array.isArray(data.values) &&
    typeof data.name === 'string' &&
    (data._postman_variable_scope === 'environment' || data._postman_variable_scope === 'globals')
  );
}

/** Text from a Postman description (a string, or `{ content }`). */
function description(value: unknown): string {
  return typeof value === 'string' ? value : isObject(value) ? str(value.content) : '';
}

/** `auth.bearer` is a list of `{ key, value }` in v2.1 and an object in v2.0. */
function authParams(auth: Json, type: string): Record<string, string> {
  const raw = auth[type];
  if (Array.isArray(raw)) {
    return Object.fromEntries(raw.filter(isObject).map(p => [str(p.key), str(p.value)]));
  }
  return isObject(raw) ? Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, str(v)])) : {};
}

const AUTH_NAMES: Record<string, string> = {
  oauth1: 'OAuth 1',
  oauth2: 'OAuth 2',
  digest: 'Digest',
  awsv4: 'AWS Signature',
  hawk: 'Hawk',
  ntlm: 'NTLM',
  akamai: 'Akamai EdgeGrid',
  edgegrid: 'Akamai EdgeGrid',
  jwt: 'JWT',
  asap: 'ASAP',
};

/** Postman auth as vendor auth. `null` auth (absent) means "inherit"; the caller resolves that first. */
function vendorAuth(auth: Json | null): VendorAuth | null {
  if (!auth) return null;
  const type = str(auth.type);
  if (type === 'noauth' || !type) return { type: 'none' };
  const params = authParams(auth, type);
  if (type === 'bearer') return { type: 'bearer', token: params.token ?? '' };
  if (type === 'apikey') {
    return {
      type: 'apikey',
      key: params.key ?? '',
      value: params.value ?? '',
      in: params.in === 'query' ? 'query' : 'header',
    };
  }
  if (type === 'basic') return { type: 'basic' };
  return { type: 'other', name: AUTH_NAMES[type] ?? type.slice(0, 40) };
}

// pm.environment.set('name', pm.response.json().data.login.token)
// const body = pm.response.json(); pm.environment.set("token", body.data.login.token);
// pm.environment.set('requestId', pm.response.headers.get('X-Request-Id'));
// pm.environment.set('status', pm.response.code);
const JSON_ALIAS = /^(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*pm\.response\.json\(\)\s*;?$/;
const SET =
  /^pm\.(?:environment|collectionVariables|globals|variables)\.set\(\s*(['"])([A-Za-z0-9_.-]{1,100})\1\s*,\s*(.+?)\s*\)\s*;?$/;
const JSON_VALUE =
  /^(pm\.response\.json\(\)|[A-Za-z_$][\w$]*)((?:\.[A-Za-z_$][\w$]*|\[\d+\]|\[(['"])[A-Za-z_$][\w$-]*\3\])+)$/;
const HEADER_VALUE = /^pm\.response\.headers\.get\(\s*(['"])([A-Za-z0-9!#$%&'*+.^_`|~-]{1,100})\1\s*\)$/;
const STATUS_VALUE = /^pm\.response\.(?:code|status)$/;

/** Rules for a script that only stores response values, or null when the script does more. */
export function scriptToCaptures(lines: string[]): VendorCapture[] | null {
  const aliases = new Set<string>();
  const captures: VendorCapture[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('//')) continue;
    const alias = JSON_ALIAS.exec(line);
    if (alias) {
      aliases.add(alias[1]!);
      continue;
    }
    const set = SET.exec(line);
    if (!set) return null;
    const [, , variable, value] = set;
    const header = HEADER_VALUE.exec(value!);
    if (header) {
      captures.push({ variable: variable!, from: 'header', path: header[2]!, secret: true });
      continue;
    }
    if (STATUS_VALUE.test(value!)) {
      captures.push({ variable: variable!, from: 'status', path: '', secret: true });
      continue;
    }
    const json = JSON_VALUE.exec(value!);
    if (!json) return null;
    const [, source, access] = json;
    if (source !== 'pm.response.json()' && !aliases.has(source!)) return null;
    const path = access!.replace(/\[(['"])([^'"]+)\1\]/g, '.$2').replace(/^\./, '');
    captures.push({ variable: variable!, from: 'body', path, secret: true });
  }
  return captures.length ? captures : null;
}

function scriptLines(script: unknown): string[] {
  if (!isObject(script)) return [];
  const exec = script.exec;
  return (Array.isArray(exec) ? exec.map(str) : str(exec).split('\n')).filter(l => l.trim());
}

/** Rules from the item's `test` scripts; other scripts are counted. */
function captures(item: Json, notes: ImportNotes): VendorCapture[] {
  const out: VendorCapture[] = [];
  for (const event of list(item.event)) {
    if (!isObject(event)) continue;
    const lines = scriptLines(event.script);
    if (!lines.length) continue;
    const rules = event.listen === 'test' ? scriptToCaptures(lines) : null;
    if (rules) out.push(...rules);
    else notes.scripts++;
  }
  return out;
}

/** Folder and collection scripts are not imported (rules belong to requests). */
function countScripts(item: Json, notes: ImportNotes) {
  for (const event of list(item.event)) if (isObject(event) && scriptLines(event.script).length) notes.scripts++;
}

/** A Postman URL (a string in v2.0, an object in v2.1) as text: path variables filled, disabled parameters left out. */
export function postmanUrl(url: unknown): string {
  if (typeof url === 'string') return url;
  if (!isObject(url)) return '';
  const raw = str(url.raw);
  const hashAt = raw.indexOf('#');
  const hash = hashAt < 0 ? '' : raw.slice(hashAt);
  const noHash = hashAt < 0 ? raw : raw.slice(0, hashAt);
  const queryAt = noHash.indexOf('?');
  let base: string;
  if (raw) {
    base = queryAt < 0 ? noHash : noHash.slice(0, queryAt);
  } else {
    const host = Array.isArray(url.host) ? url.host.map(str).join('.') : str(url.host);
    const path = Array.isArray(url.path) ? url.path.map(str).join('/') : str(url.path).replace(/^\//, '');
    base =
      (str(url.protocol) ? `${str(url.protocol)}://` : '') +
      host +
      (str(url.port) ? `:${str(url.port)}` : '') +
      (path ? `/${path}` : '');
  }
  // Path variables: `/users/:id` with `{ key: 'id', value: '7' }` gives `/users/7`; no value gives `{{id}}`.
  const values = new Map(
    list(url.variable)
      .filter(isObject)
      .map(v => [str(v.key), typeof v.value === 'string' ? v.value : ''] as const),
  );
  base = base.replace(/\/:([A-Za-z_][\w-]*)(?=\/|$)/g, (_all, name: string) => {
    if (!values.has(name)) return `/:${name}`;
    return `/${values.get(name) || `{{${name}}}`}`;
  });
  let query: string;
  if (Array.isArray(url.query)) {
    query = url.query
      .filter(isObject)
      .filter(q => q.disabled !== true && str(q.key))
      .map(q => (q.value === null || q.value === undefined ? str(q.key) : `${str(q.key)}=${str(q.value)}`))
      .join('&');
  } else {
    query = queryAt < 0 ? '' : noHash.slice(queryAt + 1);
  }
  return base + (query ? `?${query}` : '') + hash;
}

function rawLanguage(body: Json): 'json' | 'xml' | 'text' | '' {
  const options = isObject(body.options) && isObject(body.options.raw) ? body.options.raw : {};
  const language = str(options.language).toLowerCase();
  if (language === 'json' || language === 'xml' || language === 'text') return language;
  if (language === 'html' || language === 'javascript') return 'text';
  return '';
}

function vendorBody(body: Json | null): VendorBody {
  if (!body || body.disabled === true) return { mode: 'none' };
  const mode = str(body.mode);
  if (mode === 'raw') return { mode: 'raw', text: str(body.raw), language: rawLanguage(body) };
  if (mode === 'graphql' && isObject(body.graphql)) {
    return {
      mode: 'graphql',
      query: str(body.graphql.query),
      variables: variablesText(body.graphql.variables),
      operationName: null,
    };
  }
  if (mode === 'urlencoded') {
    return {
      mode: 'urlencoded',
      fields: list(body.urlencoded)
        .filter(isObject)
        .map(f => ({ key: str(f.key), value: str(f.value), enabled: f.disabled !== true })),
    };
  }
  if (mode === 'formdata') {
    return {
      mode: 'formdata',
      fields: list(body.formdata)
        .filter(isObject)
        .map(f => {
          const file = f.type === 'file';
          const src = Array.isArray(f.src) ? str(f.src[0]) : str(f.src);
          return {
            key: str(f.key),
            value: file ? src : str(f.value),
            type: file ? ('file' as const) : ('text' as const),
            enabled: f.disabled !== true,
          };
        }),
    };
  }
  if (mode === 'file') return { mode: 'file', path: isObject(body.file) ? str(body.file.src) : '' };
  if (!mode) return { mode: 'none' };
  return { mode: 'unknown' };
}

function requestNode(item: Json, path: string, inherited: Json | null, notes: ImportNotes, skipped: string[]) {
  const name = cleanName(item.name);
  const request = isObject(item.request)
    ? item.request
    : typeof item.request === 'string'
      ? { url: item.request }
      : null;
  if (!request) {
    skipped.push(`${path} / ${name}`);
    return null;
  }
  const auth = request.auth === undefined ? inherited : isObject(request.auth) ? request.auth : null;
  const source: VendorRequest = {
    name,
    description: description(request.description) || description(item.description),
    method: str(request.method) || 'GET',
    url: postmanUrl(request.url),
    headers: list(request.header)
      .filter(isObject)
      .map(h => ({ name: str(h.key), value: str(h.value), enabled: h.disabled !== true })),
    auth: vendorAuth(auth),
    body: vendorBody(isObject(request.body) ? request.body : null),
    captures: captures(item, notes),
  };
  const saved = toSavedRequest(source, notes);
  if (saved === 'skip') {
    skipped.push(`${path} / ${name}`);
    return null;
  }
  notes.countNode();
  return saved ? ({ kind: 'request', name, request: saved } as PortableNode) : null;
}

function items(
  source: unknown[],
  path: string,
  inherited: Json | null,
  depth: number,
  notes: ImportNotes,
  skipped: string[],
): PortableNode[] {
  const out: PortableNode[] = [];
  for (const item of source) {
    if (!isObject(item)) continue;
    if (Array.isArray(item.item)) {
      const name = cleanName(item.name);
      if (depth > LIMITS.importDepth) {
        notes.other.push(`Folders deeper than ${LIMITS.importDepth} levels were left out ("${name}").`);
        continue;
      }
      notes.countNode();
      countScripts(item, notes);
      const auth = item.auth === undefined ? inherited : isObject(item.auth) ? item.auth : null;
      const children = items(item.item, `${path} / ${name}`, auth, depth + 1, notes, skipped);
      out.push({ kind: 'folder', name, children });
      continue;
    }
    const node = requestNode(item, path, inherited, notes, skipped);
    if (node) out.push(node);
  }
  return out;
}

export function importPostmanCollection(data: Json): ImportResult {
  const notes = new ImportNotes();
  const skipped: string[] = [];
  const info = data.info as Json;
  const name = cleanName(info.name, 'Postman collection');
  notes.countNode();
  countScripts(data, notes);
  const auth = isObject(data.auth) ? data.auth : null;
  const children = items(data.item as unknown[], name, auth, 1, notes, skipped);
  const environments: PortableEnvironment[] = [];
  const variables = cleanVariables(
    list(data.variable)
      .filter(isObject)
      .filter(v => v.disabled !== true)
      .map(v => ({ key: str(v.key), value: v.value, secret: v.type === 'secret' })),
    notes,
  );
  if (variables.length) environments.push({ name: cleanName(`${name} variables`), variables });
  return {
    format: 'postman',
    collections: [{ kind: 'collection', name, children }],
    environments: addSecretVariables(environments, notes, `${name} variables`),
    skipped,
    notes: notes.notes(),
  };
}

export function importPostmanEnvironment(data: Json): ImportResult {
  const notes = new ImportNotes();
  const variables = cleanVariables(
    list(data.values)
      .filter(isObject)
      .filter(v => v.enabled !== false)
      .map(v => ({ key: str(v.key), value: v.value, secret: v.type === 'secret' })),
    notes,
  );
  return {
    format: 'postman-environment',
    collections: [],
    environments: [{ name: cleanName(data.name, 'Postman environment'), variables }],
    skipped: [],
    notes: notes.notes(),
  };
}
