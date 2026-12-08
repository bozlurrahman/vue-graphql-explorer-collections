// This package's own export format (`CollectionsExport`, version 1): reading it back, with the same checks as the
// other importers, so a hand-edited file cannot bring in a credential header or an oversized request.
import { headersForStorage } from '../credentials';
import { LIMITS, VARIABLE_NAME } from '../limits';
import { parsePath } from '../response-path';
import type { PortableEnvironment, PortableNode, ResponseCapture } from '../types';
import {
  cleanName,
  cleanVariables,
  fitRequest,
  ImportError,
  ImportNotes,
  isObject,
  list,
  str,
  type ImportResult,
  type Json,
} from './common';

export const EXPORT_FORMAT = 'vue-graphql-explorer-collections';
export const EXPORT_VERSION = 1;

export function isNativeExport(data: unknown): data is Json {
  return isObject(data) && data.format === EXPORT_FORMAT;
}

function captures(value: unknown): ResponseCapture[] {
  return list(value)
    .filter(isObject)
    .map(c => ({ variable: str(c.variable), path: str(c.path), secret: c.secret === true }))
    .filter(c => VARIABLE_NAME.test(c.variable) && c.path.length <= LIMITS.path && parsePath(c.path))
    .slice(0, LIMITS.captures);
}

function node(value: Json, top: boolean, depth: number, notes: ImportNotes): PortableNode | null {
  const kind = top ? 'collection' : value.kind === 'request' ? 'request' : 'folder';
  const name = cleanName(value.name);
  if (kind === 'request') {
    const r = isObject(value.request) ? value.request : {};
    const before = str(r.headers);
    const headers = headersForStorage(before);
    if (headers !== before) notes.credentialHeaders++;
    const rules = captures(r.captures);
    notes.countNode();
    const request = fitRequest(
      {
        query: str(r.query),
        variables: str(r.variables),
        headers,
        operationName: typeof r.operationName === 'string' && r.operationName ? r.operationName : null,
        description: str(r.description),
        ...(rules.length ? { captures: rules } : {}),
      },
      notes,
    );
    return request ? { kind, name, request } : null;
  }
  if (depth > LIMITS.importDepth) {
    notes.other.push(`Folders deeper than ${LIMITS.importDepth} levels were left out ("${name}").`);
    return null;
  }
  notes.countNode();
  const children = list(value.children)
    .filter(isObject)
    .map(child => node(child, false, depth + 1, notes))
    .filter((n): n is PortableNode => !!n);
  return { kind, name, children };
}

export function importNative(data: Json): ImportResult {
  const version = Number(data.version);
  if (version > EXPORT_VERSION) {
    throw new ImportError('This file was exported by a newer version of vue-graphql-explorer-collections.');
  }
  if (version !== EXPORT_VERSION) throw new ImportError('The file has no valid `version`.');
  const notes = new ImportNotes();
  const collections = list(data.collections)
    .filter(isObject)
    .map(c => node(c, true, 0, notes))
    .filter((n): n is PortableNode => !!n);
  const environments: PortableEnvironment[] = list(data.environments)
    .filter(isObject)
    .map(e => ({
      name: cleanName(e.name, 'Environment'),
      variables: cleanVariables(
        list(e.variables)
          .filter(isObject)
          .map(v => ({ key: str(v.key), value: v.value, secret: v.secret === true })),
        notes,
      ),
    }));
  return { format: 'native', collections, environments, skipped: [], notes: notes.notes() };
}
