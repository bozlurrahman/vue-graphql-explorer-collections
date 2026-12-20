// Input checks for the handler. Every value that reaches a store went through one of these functions, so stores
// can trust shapes and sizes. Errors carry a message for the client; they never echo values back.
import { headersForStorage } from '../shared/credentials';
import { LIMITS, VARIABLE_NAME } from '../shared/limits';
import { HTTP_BODY_TYPES, HTTP_METHODS, requestForStorage } from '../shared/requests';
import type {
  EnvironmentChanges,
  EnvironmentVariable,
  FormField,
  HttpBodyType,
  HttpMethod,
  HttpRequest,
  NodeChanges,
  NodeKind,
  PortableNode,
  ResponseCapture,
  SavedRequest,
} from '../shared/types';

export class InputError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'InputError';
    this.status = status;
  }
}

export { LIMITS };

const KINDS: NodeKind[] = ['collection', 'folder', 'request'];

type Json = Record<string, unknown>;

export function object(value: unknown, what = 'The body'): Json {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new InputError(`${what} must be an object.`);
  return value as Json;
}

function text(value: unknown, field: string, max: number, { required = false } = {}): string {
  if (value === undefined || value === null) {
    if (required) throw new InputError(`\`${field}\` is required.`);
    return '';
  }
  if (typeof value !== 'string') throw new InputError(`\`${field}\` must be a string.`);
  if (value.length > max) throw new InputError(`\`${field}\` is longer than ${max} characters.`);
  return value;
}

export function name(value: unknown, field = 'name'): string {
  const result = text(value, field, LIMITS.name, { required: true }).trim();
  if (!result) throw new InputError(`\`${field}\` must not be empty.`);
  return result;
}

export function id(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value || value.length > 100) throw new InputError(`\`${field}\` must be an id.`);
  return value;
}

export function optionalId(value: unknown, field: string): string | null {
  return value === null ? null : id(value, field);
}

export function version(value: unknown): number {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1)
    throw new InputError('`version` must be a positive integer.');
  return n;
}

function position(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new InputError('`position` must be a number.');
  return value;
}

export function kind(value: unknown): NodeKind {
  if (!KINDS.includes(value as NodeKind)) throw new InputError('`kind` must be collection, folder or request.');
  return value as NodeKind;
}

function captures(value: unknown): ResponseCapture[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value) || value.length > LIMITS.captures) {
    throw new InputError(`\`request.captures\` must be a list of at most ${LIMITS.captures} rules.`);
  }
  return value.map((item, i) => {
    const rule = object(item, `\`request.captures[${i}]\``);
    const variable = text(rule.variable, `request.captures[${i}].variable`, 100, { required: true });
    if (!VARIABLE_NAME.test(variable)) throw new InputError(`\`request.captures[${i}].variable\` is not a valid name.`);
    const path = text(rule.path, `request.captures[${i}].path`, LIMITS.path, { required: true });
    return { variable, path, secret: rule.secret === true };
  });
}

/** A saved request of either kind, with literal credentials removed (placeholder-only values stay). */
export function request(value: unknown): SavedRequest {
  const r = object(value, '`request`');
  if (r.type === 'http') return httpRequest(r);
  if (r.type !== undefined && r.type !== 'graphql') throw new InputError('`request.type` must be graphql or http.');
  const operationName = r.operationName === null || r.operationName === undefined ? null : r.operationName;
  const rules = captures(r.captures);
  return {
    ...(r.type === 'graphql' ? { type: 'graphql' as const } : {}),
    query: text(r.query, 'request.query', LIMITS.query),
    variables: text(r.variables, 'request.variables', LIMITS.variables),
    headers: headersForStorage(text(r.headers, 'request.headers', LIMITS.headers)),
    operationName: operationName === null ? null : text(operationName, 'request.operationName', LIMITS.name),
    description: text(r.description, 'request.description', LIMITS.description),
    ...(rules && rules.length ? { captures: rules } : {}),
  };
}

function formFields(value: unknown): FormField[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > LIMITS.formFields) {
    throw new InputError(`\`request.formFields\` must be a list of at most ${LIMITS.formFields} rows.`);
  }
  return value.map((item, i) => {
    const f = object(item, `\`request.formFields[${i}]\``);
    const type = f.type === undefined ? 'text' : f.type;
    if (type !== 'text' && type !== 'file') {
      throw new InputError(`\`request.formFields[${i}].type\` must be text or file.`);
    }
    return {
      key: text(f.key, `request.formFields[${i}].key`, LIMITS.formKey),
      value: text(f.value, `request.formFields[${i}].value`, type === 'file' ? LIMITS.name : LIMITS.value),
      type,
      enabled: f.enabled !== false,
    };
  });
}

/** A REST request (COL-12). */
function httpRequest(r: Json): HttpRequest {
  const method = r.method === undefined ? 'GET' : r.method;
  if (!HTTP_METHODS.includes(method as HttpMethod)) {
    throw new InputError(`\`request.method\` must be one of ${HTTP_METHODS.join(', ')}.`);
  }
  const bodyType = r.bodyType === undefined ? 'none' : r.bodyType;
  if (!HTTP_BODY_TYPES.includes(bodyType as HttpBodyType)) {
    throw new InputError(`\`request.bodyType\` must be one of ${HTTP_BODY_TYPES.join(', ')}.`);
  }
  const rules = captures(r.captures);
  return requestForStorage({
    type: 'http',
    method: method as HttpMethod,
    url: text(r.url, 'request.url', LIMITS.url),
    headers: text(r.headers, 'request.headers', LIMITS.headers),
    bodyType: bodyType as HttpBodyType,
    body: text(r.body, 'request.body', LIMITS.query),
    formFields: formFields(r.formFields),
    fileName: text(r.fileName, 'request.fileName', LIMITS.name),
    description: text(r.description, 'request.description', LIMITS.description),
    ...(rules && rules.length ? { captures: rules } : {}),
  });
}

export interface NodeInput {
  workspaceId: string;
  parentId: string | null;
  kind: NodeKind;
  name: string;
  position?: number;
  request?: SavedRequest;
}

export function newNode(body: unknown): NodeInput {
  const b = object(body);
  const k = kind(b.kind);
  const input: NodeInput = {
    workspaceId: id(b.workspaceId, 'workspaceId'),
    parentId: b.parentId === undefined ? null : optionalId(b.parentId, 'parentId'),
    kind: k,
    name: name(b.name),
  };
  if (b.position !== undefined) input.position = position(b.position);
  if (k === 'request') input.request = request(b.request ?? {});
  return input;
}

export function nodeChanges(body: unknown): NodeChanges {
  const b = object(body);
  const changes: NodeChanges = {};
  if (b.name !== undefined) changes.name = name(b.name);
  if (b.parentId !== undefined) changes.parentId = optionalId(b.parentId, 'parentId');
  if (b.position !== undefined) changes.position = position(b.position);
  if (b.request !== undefined) changes.request = request(b.request);
  return changes;
}

/** Environment variables, with secret values blanked: secret values stay in the browser. */
export function variables(value: unknown): EnvironmentVariable[] {
  if (!Array.isArray(value) || value.length > LIMITS.environmentVariables) {
    throw new InputError(`\`variables\` must be a list of at most ${LIMITS.environmentVariables} entries.`);
  }
  const seen = new Set<string>();
  return value.map((item, i) => {
    const v = object(item, `\`variables[${i}]\``);
    const key = text(v.key, `variables[${i}].key`, 100, { required: true });
    if (!VARIABLE_NAME.test(key)) throw new InputError(`\`variables[${i}].key\` is not a valid name.`);
    if (seen.has(key)) throw new InputError(`\`variables\` has the name "${key}" twice.`);
    seen.add(key);
    const secret = v.secret === true;
    const val = text(v.value, `variables[${i}].value`, LIMITS.value);
    return { key, value: secret ? '' : val, secret };
  });
}

export function environmentChanges(body: unknown): EnvironmentChanges {
  const b = object(body);
  const changes: EnvironmentChanges = {};
  if (b.name !== undefined) changes.name = name(b.name);
  if (b.variables !== undefined) changes.variables = variables(b.variables);
  return changes;
}

/** Collections to import (`POST /import`): the whole tree is checked before anything is stored. */
export function portableTrees(value: unknown): PortableNode[] {
  if (!Array.isArray(value)) throw new InputError('`collections` must be a list.');
  let count = 0;
  const walk = (item: unknown, at: string, depth: number, top: boolean): PortableNode => {
    if (++count > LIMITS.importNodes) {
      throw new InputError(`An import holds at most ${LIMITS.importNodes} items.`, 413);
    }
    const b = object(item, `\`${at}\``);
    const k = top ? 'collection' : kind(b.kind);
    if (!top && k === 'collection') throw new InputError(`\`${at}\`: a collection sits at the top only.`);
    const n = name(b.name, `${at}.name`);
    if (k === 'request') return { kind: k, name: n, request: request(b.request ?? {}) };
    if (depth > LIMITS.importDepth) throw new InputError(`Folders go at most ${LIMITS.importDepth} levels deep.`);
    if (b.children !== undefined && !Array.isArray(b.children)) {
      throw new InputError(`\`${at}.children\` must be a list.`);
    }
    const children = ((b.children as unknown[] | undefined) ?? []).map((c, i) =>
      walk(c, `${at}.children[${i}]`, depth + 1, false),
    );
    return { kind: k, name: n, children };
  };
  return value.map((item, i) => walk(item, `collections[${i}]`, 0, true));
}
