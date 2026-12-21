// Environments of one collections plugin instance: the list, the active one, secret values, and the request hook
// that fills `{{name}}` placeholders. Part of the plugin state (`stateFor(api).environments`).
//
// Secret values never go to the adapter (or the server): the adapter gets the key with an empty value, and the
// value stays in this browser under the plugin's own storage (`api.storage`, key `secret-values`), like Postman's
// "current value". Nothing here logs values.
import { computed, ref, type Ref } from 'vue-demi';
import type { ExplorerPluginApi, ExplorerRequest } from 'vue-graphql-explorer/plugin';
import { dynamicNames, dynamicNamesDeep, fillPlaceholders, fillPlaceholdersDeep } from '../shared/placeholders';
import type { Environment, EnvironmentVariable } from '../shared/types';
import type { CollectionsAdapter } from './adapters/types';

/** Secret values by environment id, then by variable key. */
type SecretValues = Record<string, Record<string, string>>;

/** An environment as the editor holds it: secret values filled in from this browser. */
export interface EnvironmentDraft {
  id: string | null;
  name: string;
  variables: EnvironmentVariable[];
}

const KEY_PATTERN = /^[A-Za-z0-9_.-]+$/;
const SECRETS = 'secret-values';
const ACTIVE = 'active-environment';

/** Body types whose body is editor text, and the two with form rows. */
const TEXT_BODIES = new Set(['json', 'text', 'xml']);
const FORM_BODIES = new Set(['form-data', 'x-www-form-urlencoded']);

const formatNames = (names: string[]) => names.map(n => `{{${n}}}`).join(', ');

/** Problems with a draft, or null when it can be saved. Rows with an empty key are dropped on save. */
export function draftProblem(draft: EnvironmentDraft): string | null {
  if (!draft.name.trim()) return 'The environment needs a name.';
  const seen = new Set<string>();
  for (const v of draft.variables) {
    const key = v.key.trim();
    if (!key) continue;
    if (!KEY_PATTERN.test(key)) return `"${key}" is not a valid name: use letters, digits, "_", "-" and ".".`;
    if (seen.has(key)) return `"${key}" is defined twice.`;
    seen.add(key);
  }
  return null;
}

export function createEnvironments(
  api: ExplorerPluginApi,
  adapter: CollectionsAdapter,
  workspaceId: Ref<string | null>,
  run: <T>(action: () => Promise<T>) => Promise<T | undefined>,
) {
  const list = ref<Environment[]>([]);
  const activeId = ref<string | null>(api.storage.get<string>(ACTIVE));
  const secrets = ref<SecretValues>(api.storage.get<SecretValues>(SECRETS) ?? {});
  /** The editor dialog. `selectId`: the environment to show first when it opens. */
  const editor = ref<{ open: boolean; selectId: string | null }>({ open: false, selectId: null });

  const sorted = computed(() => [...list.value].sort((a, b) => a.name.localeCompare(b.name)));
  const active = computed(() => list.value.find(e => e.id === activeId.value) ?? null);

  function setActive(id: string | null) {
    activeId.value = id;
    if (id) api.storage.set(ACTIVE, id);
    else api.storage.remove(ACTIVE);
  }

  function writeSecrets(next: SecretValues) {
    secrets.value = next;
    api.storage.set(SECRETS, next);
  }

  async function load() {
    const wid = workspaceId.value;
    list.value = wid ? await adapter.listEnvironments(wid) : [];
    // A removed environment (elsewhere, or in another tab) is no longer active.
    if (activeId.value && !list.value.some(e => e.id === activeId.value)) setActive(null);
  }

  /** The environment with secret values from this browser, for the editor. */
  function draftOf(env: Environment): EnvironmentDraft {
    const own = secrets.value[env.id] ?? {};
    return {
      id: env.id,
      name: env.name,
      variables: env.variables.map(v => ({ ...v, value: v.secret ? (own[v.key] ?? '') : v.value })),
    };
  }

  /** Creates or updates the environment. Returns it, or undefined when it failed (the error was shown). */
  async function save(draft: EnvironmentDraft): Promise<Environment | undefined> {
    const problem = draftProblem(draft);
    if (problem) throw new Error(problem);
    const wid = workspaceId.value;
    if (!wid) return undefined;
    const rows = draft.variables.map(v => ({ key: v.key.trim(), value: v.value, secret: v.secret })).filter(v => v.key);
    const variables = rows.map(v => ({ ...v, value: v.secret ? '' : v.value }));
    const name = draft.name.trim();
    const current = draft.id ? list.value.find(e => e.id === draft.id) : undefined;
    const saved = await run(() =>
      current
        ? adapter.updateEnvironment(current.id, current.version, { name, variables })
        : adapter.createEnvironment({ workspaceId: wid, name, variables }),
    );
    if (!saved) return undefined;
    list.value = [...list.value.filter(e => e.id !== saved.id), saved];
    const own = Object.fromEntries(rows.filter(v => v.secret && v.value !== '').map(v => [v.key, v.value]));
    const next = { ...secrets.value };
    if (Object.keys(own).length) next[saved.id] = own;
    else delete next[saved.id];
    writeSecrets(next);
    return saved;
  }

  /**
   * Stores values in the active environment (post-response rules). An existing variable keeps its secret flag; a new
   * one is added with `secret` from its entry. Secret values go to this browser only. Returns the environment, or
   * undefined when none is active or the save failed.
   */
  async function setValues(entries: { key: string; value: string; secret: boolean }[]) {
    const env = active.value;
    if (!env || !entries.length) return undefined;
    const variables = env.variables.map(v => ({ ...v }));
    const own = { ...(secrets.value[env.id] ?? {}) };
    let changed = false;
    for (const entry of entries) {
      let variable = variables.find(v => v.key === entry.key);
      if (!variable) {
        variable = { key: entry.key, value: '', secret: entry.secret };
        variables.push(variable);
        changed = true;
      }
      if (variable.secret) {
        own[entry.key] = entry.value;
      } else if (variable.value !== entry.value) {
        variable.value = entry.value;
        changed = true;
      }
    }
    writeSecrets({ ...secrets.value, [env.id]: own });
    if (!changed) return env;
    const saved = await run(() => adapter.updateEnvironment(env.id, env.version, { variables }));
    if (saved) list.value = list.value.map(e => (e.id === saved.id ? saved : e));
    return saved;
  }

  async function remove(id: string) {
    const env = list.value.find(e => e.id === id);
    if (!env) return false;
    const ok = await run(() => adapter.removeEnvironment(env.id, env.version).then(() => true));
    if (!ok) return false;
    list.value = list.value.filter(e => e.id !== id);
    const next = { ...secrets.value };
    delete next[id];
    writeSecrets(next);
    if (activeId.value === id) setActive(null);
    return true;
  }

  /** Values of the active environment. Secret variables without a value in this browser are left out. */
  function values(env: Environment): Map<string, string> {
    const own = secrets.value[env.id] ?? {};
    const out = new Map<string, string>();
    for (const v of env.variables) {
      const value = v.secret ? own[v.key] : v.value;
      if (value !== undefined && !(v.secret && value === '')) out.set(v.key, value);
    }
    return out;
  }

  /**
   * `requests.onBeforeRequest`: fills `{{name}}` placeholders. GraphQL: string values in variables and headers (keys
   * and the query text stay as they are). REST: also the URL, a text body (JSON, text, XML; raw text, so a
   * placeholder may stand anywhere, as in Postman) and the key and value of enabled form rows. An unknown name, or a
   * Postman dynamic variable such as `{{$guid}}`, stops the request with a message instead of sending the placeholder.
   */
  function fillRequest(request: ExplorerRequest): ExplorerRequest {
    const env = active.value;
    const known = env ? values(env) : new Map<string, string>();
    const missing = new Set<string>();
    const dynamic = new Set<string>();
    const text = (value: string) => {
      for (const name of dynamicNames(value)) dynamic.add(name);
      const filled = fillPlaceholders(value, known);
      for (const name of filled.missing) missing.add(name);
      return filled.text;
    };
    const deep = <T>(value: T): T => {
      for (const name of dynamicNamesDeep(value)) dynamic.add(name);
      const filled = fillPlaceholdersDeep(value, known);
      for (const name of filled.missing) missing.add(name);
      return filled.value;
    };

    let next: ExplorerRequest = { ...request, variables: deep(request.variables), headers: deep(request.headers) };
    if (request.kind === 'http') {
      const bodyType = request.bodyType ?? 'none';
      const body = TEXT_BODIES.has(bodyType) ? text(request.body ?? '') : request.body;
      const formFields = FORM_BODIES.has(bodyType)
        ? request.formFields?.map(field =>
            field.enabled
              ? { ...field, key: text(field.key), value: field.type === 'text' ? text(field.value) : field.value }
              : field,
          )
        : request.formFields;
      next = { ...next, url: text(request.url ?? ''), body, query: body ?? '', formFields };
    }

    if (dynamic.size) {
      const names = [...dynamic].map(n => `{{${n}}}`).join(', ');
      throw new Error(
        `${names} ${dynamic.size > 1 ? 'are Postman dynamic variables' : 'is a Postman dynamic variable'}, ` +
          'which this plugin does not fill. Put a value or an environment variable there. The request was not sent.',
      );
    }
    if (missing.size) {
      const names = [...missing];
      if (!env) {
        throw new Error(
          `This request uses ${formatNames(names)}, but no environment is selected. ` +
            'Pick one in the Environment section of the Collections panel. The request was not sent.',
        );
      }
      const secretOnly = names.filter(n => env.variables.some(v => v.key === n && v.secret));
      const unknown = names.filter(n => !secretOnly.includes(n));
      const parts = [
        unknown.length ? `${formatNames(unknown)} ${unknown.length > 1 ? 'are' : 'is'} not defined` : '',
        secretOnly.length
          ? `${formatNames(secretOnly)} ${secretOnly.length > 1 ? 'are secrets' : 'is a secret'} with no value in this browser`
          : '',
      ].filter(Boolean);
      throw new Error(`Environment "${env.name}": ${parts.join('; ')}. The request was not sent.`);
    }
    return next;
  }

  return { list, sorted, active, activeId, editor, setActive, load, draftOf, save, remove, setValues, fillRequest };
}
