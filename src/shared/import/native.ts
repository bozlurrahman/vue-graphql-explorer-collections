// This package's own export format (`CollectionsExport`, versions 1 and 2): reading it back, with the same checks
// as the other importers, so a hand-edited file cannot bring in a literal credential or an oversized request.
// Version 2 holds REST requests (COL-12); version 1 files are read as before.
import { LIMITS, VARIABLE_NAME } from '../limits';
import { HTTP_BODY_TYPES, HTTP_METHODS } from '../requests';
import { parsePath } from '../response-path';
import type {
  HttpBodyType,
  HttpMethod,
  PortableEnvironment,
  PortableNode,
  ResponseCapture,
  SavedRequest,
} from '../types';
import {
  addSecretVariables,
  cleanName,
  cleanVariables,
  fileBaseName,
  fitRequest,
  formFieldsText,
  headersTextFromJson,
  ImportError,
  ImportNotes,
  isObject,
  list,
  str,
  type ImportResult,
  type Json,
  urlText,
} from './common';

export const EXPORT_FORMAT = 'vue-graphql-explorer-collections';
/** The newest version this package reads and writes. An export without REST requests is still written as 1. */
export const EXPORT_VERSION = 2;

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
    const rules = captures(r.captures);
    const common = {
      headers: headersTextFromJson(str(r.headers), notes),
      description: str(r.description),
      ...(rules.length ? { captures: rules } : {}),
    };
    let parsed: SavedRequest;
    if (r.type === 'http') {
      const method = str(r.method).toUpperCase();
      const bodyType = str(r.bodyType);
      const formFields = formFieldsText(
        list(r.formFields)
          .filter(isObject)
          .map(f => ({
            key: str(f.key),
            value: str(f.value),
            type: f.type === 'file' ? ('file' as const) : ('text' as const),
            enabled: f.enabled !== false,
          })),
        notes,
      );
      if (bodyType === 'binary' || formFields.some(f => f.type === 'file')) notes.fileRequests++;
      parsed = {
        type: 'http',
        method: HTTP_METHODS.includes(method as HttpMethod) ? (method as HttpMethod) : 'GET',
        url: urlText(str(r.url), notes),
        bodyType: HTTP_BODY_TYPES.includes(bodyType as HttpBodyType) ? (bodyType as HttpBodyType) : 'none',
        body: str(r.body),
        formFields,
        fileName: fileBaseName(str(r.fileName)),
        ...common,
      };
    } else {
      parsed = {
        query: str(r.query),
        variables: str(r.variables),
        operationName: typeof r.operationName === 'string' && r.operationName ? r.operationName : null,
        ...common,
      };
    }
    const request = fitRequest(parsed, notes);
    if (request) notes.countNode();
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
  if (version !== 1 && version !== 2) throw new ImportError('The file has no valid `version`.');
  const notes = new ImportNotes();
  const collections = list(data.collections)
    .filter(isObject)
    .map(c => node(c, true, 0, notes))
    .filter((n): n is PortableNode => !!n);
  const environments: PortableEnvironment[] = addSecretVariables(
    list(data.environments)
      .filter(isObject)
      .map(e => ({
        name: cleanName(e.name, 'Environment'),
        variables: cleanVariables(
          list(e.variables)
            .filter(isObject)
            .map(v => ({ key: str(v.key), value: v.value, secret: v.secret === true })),
          notes,
        ),
      })),
    notes,
    'Imported variables',
  );
  return { format: 'native', collections, environments, skipped: [], notes: notes.notes() };
}
