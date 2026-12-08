// Postman collection v2.0 / v2.1 and Postman environment files. No DOM, no Vue.
//
// - Folders become folders, the collection becomes one collection. Requests with a GraphQL body (`mode: 'graphql'`)
//   or a JSON body with a `query` string are imported; the rest is skipped and listed. The URL is not kept: the
//   explorer sends every request to its own endpoint.
// - Headers and auth (Bearer, API key in a header; inherited from folders and the collection) become headers.
//   Credential headers with a literal value are left out; `Bearer {{token}}` stays.
// - Post-response (`test`) scripts that only store response values with `pm.environment.set(...)` become
//   post-response rules. Other scripts are counted, not imported.
// - Collection variables become an environment named after the collection.
import { LIMITS } from '../limits';
import type { PortableEnvironment, PortableNode, ResponseCapture } from '../types';
import {
  cleanName,
  cleanVariables,
  fitRequest,
  graphqlFromJsonBody,
  headersText,
  ImportNotes,
  isObject,
  list,
  str,
  variablesText,
  type ImportResult,
  type Json,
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

/** Auth as headers. `undefined` auth means "inherit"; `noauth` means none. */
function authHeaders(auth: Json | null, notes: ImportNotes): { name: string; value: string }[] {
  if (!auth) return [];
  const type = str(auth.type);
  if (type === 'noauth' || !type) return [];
  const params = authParams(auth, type);
  if (type === 'bearer') return params.token ? [{ name: 'Authorization', value: `Bearer ${params.token}` }] : [];
  if (type === 'apikey' && (params.in ?? 'header') === 'header' && params.key) {
    return [{ name: params.key, value: params.value ?? '' }];
  }
  notes.unsupportedAuth++;
  return [];
}

// pm.environment.set('name', pm.response.json().data.login.token)
// const body = pm.response.json(); pm.environment.set("token", body.data.login.token);
const JSON_ALIAS = /^(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*pm\.response\.json\(\)\s*;?$/;
const SET =
  /^pm\.(?:environment|collectionVariables|globals|variables)\.set\(\s*(['"])([A-Za-z0-9_.-]{1,100})\1\s*,\s*(pm\.response\.json\(\)|[A-Za-z_$][\w$]*)((?:\.[A-Za-z_$][\w$]*|\[\d+\]|\[(['"])[A-Za-z_$][\w$-]*\5\])+)\s*\)\s*;?$/;

/** Rules for a script that only stores response values, or null when the script does more. */
export function scriptToCaptures(lines: string[]): ResponseCapture[] | null {
  const aliases = new Set<string>();
  const captures: ResponseCapture[] = [];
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
    const [, , variable, source, access] = set;
    if (source !== 'pm.response.json()' && !aliases.has(source!)) return null;
    const path = access!.replace(/\[(['"])([^'"]+)\1\]/g, '.$2').replace(/^\./, '');
    captures.push({ variable: variable!, path, secret: true });
  }
  return captures.length ? captures : null;
}

function scriptLines(script: unknown): string[] {
  if (!isObject(script)) return [];
  const exec = script.exec;
  return (Array.isArray(exec) ? exec.map(str) : str(exec).split('\n')).filter(l => l.trim());
}

/** Rules from the item's `test` scripts; other scripts are counted. */
function captures(item: Json, notes: ImportNotes): ResponseCapture[] {
  const out: ResponseCapture[] = [];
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

function requestNode(item: Json, path: string, inherited: Json | null, notes: ImportNotes, skipped: string[]) {
  const name = cleanName(item.name);
  const request = isObject(item.request) ? item.request : null;
  const body = request && isObject(request.body) ? request.body : null;
  let parts: { query: string; variables: string; operationName: string | null } | null = null;
  if (body?.mode === 'graphql' && isObject(body.graphql)) {
    parts = { query: str(body.graphql.query), variables: variablesText(body.graphql.variables), operationName: null };
  } else if (body?.mode === 'raw') {
    parts = graphqlFromJsonBody(str(body.raw));
  }
  if (!request || !parts || !parts.query.trim()) {
    skipped.push(`${path} / ${name}`);
    return null;
  }
  notes.countNode();
  const auth = request.auth === undefined ? inherited : isObject(request.auth) ? request.auth : null;
  const headers = [
    ...authHeaders(auth, notes),
    ...list(request.header)
      .filter(isObject)
      .filter(h => h.disabled !== true)
      .map(h => ({ name: str(h.key), value: str(h.value) })),
  ];
  const rules = captures(item, notes);
  const fitted = fitRequest(
    {
      ...parts,
      headers: headersText(headers, notes),
      description: description(request.description) || description(item.description),
      ...(rules.length ? { captures: rules } : {}),
    },
    notes,
  );
  return fitted ? ({ kind: 'request', name, request: fitted } as PortableNode) : null;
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
    environments,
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
