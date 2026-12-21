// `{{name}}` placeholders, as Postman and Insomnia write them. No DOM, no Vue: used by the browser entry and by the
// import mappers (COL-07).

/** `{{name}}`, spaces inside the braces allowed. Names: letters, digits, `_`, `-` and `.`. */
const PLACEHOLDER = /\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g;

/** The names used in `text`, each once, in order of first use. */
export function placeholderNames(text: string): string[] {
  return [...new Set(Array.from(text.matchAll(PLACEHOLDER), m => m[1]!))];
}

/** Replaces every `{{name}}` that `values` knows. Unknown names stay as they are and are listed in `missing`. */
export function fillPlaceholders(
  text: string,
  values: ReadonlyMap<string, string>,
): { text: string; missing: string[] } {
  const missing = new Set<string>();
  const filled = text.replace(PLACEHOLDER, (whole, name: string) => {
    const value = values.get(name);
    if (value === undefined) {
      missing.add(name);
      return whole;
    }
    return value;
  });
  return { text: filled, missing: [...missing] };
}

/**
 * Replaces placeholders in every string inside a parsed JSON value (object values and array items; keys stay as
 * they are). Returns a copy; `missing` lists unknown names.
 */
export function fillPlaceholdersDeep<T>(
  value: T,
  values: ReadonlyMap<string, string>,
): { value: T; missing: string[] } {
  const missing = new Set<string>();
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') {
      const filled = fillPlaceholders(v, values);
      for (const name of filled.missing) missing.add(name);
      return filled.text;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return { value: walk(value) as T, missing: [...missing] };
}

// Authorization schemes that may stand before a placeholder ("Bearer {{token}}"). Anything else next to a
// placeholder could be (part of) a secret.
const SCHEMES = new Set(['bearer', 'basic', 'token', 'digest', 'apikey', 'jwt']);

/**
 * True when a header value holds no literal secret: one or more placeholders, optionally after an authorization
 * scheme word. `{{token}}` and `Bearer {{token}}` are; `Bearer abc` and `abc{{token}}` are not.
 */
export function isPlaceholderOnly(value: unknown): boolean {
  if (typeof value !== 'string' || !placeholderNames(value).length) return false;
  const rest = value.replace(PLACEHOLDER, ' ').trim().toLowerCase();
  return rest === '' || SCHEMES.has(rest);
}

/** `{{$name}}`: Postman's dynamic variables (`{{$guid}}`, `{{$timestamp}}`), which this package does not fill. */
const DYNAMIC = /\{\{\s*(\$[A-Za-z0-9_.-]*)\s*\}\}/g;

/** The dynamic variable names (with `$`) used in `text`, each once. */
export function dynamicNames(text: string): string[] {
  return [...new Set(Array.from(text.matchAll(DYNAMIC), m => m[1]!))];
}

/** `dynamicNames` for every string inside a parsed JSON value (object values and array items). */
export function dynamicNamesDeep(value: unknown): string[] {
  const out = new Set<string>();
  const walk = (v: unknown): void => {
    if (typeof v === 'string') for (const name of dynamicNames(v)) out.add(name);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(value);
  return [...out];
}
