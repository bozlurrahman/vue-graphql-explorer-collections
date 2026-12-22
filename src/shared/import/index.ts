// `parseImport(text)`: reads a Postman collection or environment, an Insomnia v4 export, a HAR file or this
// package's own export; `parseImportAsync(text)` also reads Insomnia v5 YAML. Both return
// one shape (`ImportResult`) for the panel to show and apply. No DOM, no Vue: tested in Node.
// Every vendor goes through the same pipeline (`toSavedRequest` in common.ts, COL-16): a new vendor is one module
// with a `detect` check and a reader that returns `VendorRequest` objects, added to the list below.
import { ImportError, type ImportResult } from './common';
import { importHar, isHar } from './har';
import { importInsomnia, importInsomniaV5, isInsomniaExport, isInsomniaV5 } from './insomnia';
import { importNative, isNativeExport } from './native';
import {
  importPostmanCollection,
  importPostmanEnvironment,
  isPostmanCollection,
  isPostmanEnvironment,
} from './postman';

export {
  countByKind,
  countRequests,
  ImportError,
  withoutHttpRequests,
  type ImportFormat,
  type ImportResult,
} from './common';
export { EXPORT_FORMAT, EXPORT_VERSION } from './native';
export { scriptToCaptures } from './postman';
export { insomniaPlaceholders } from './insomnia';

/** Largest file the importer reads. */
export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;

/** The importer for parsed file data, or null for an unknown file. */
function importData(data: unknown): ImportResult | null {
  if (isNativeExport(data)) return importNative(data);
  if (isPostmanCollection(data)) return importPostmanCollection(data);
  if (isPostmanEnvironment(data)) return importPostmanEnvironment(data);
  if (isInsomniaExport(data)) return importInsomnia(data);
  if (isInsomniaV5(data)) return importInsomniaV5(data);
  if (isHar(data)) return importHar(data);
  return null;
}

const UNKNOWN =
  'Unknown file. Import a Postman collection (v2.1 or v2.0) or environment, an Insomnia export (v4 JSON or v5 ' +
  'YAML), a HAR file, or a collections export from this explorer.';

/** True when the text that is not JSON looks like an Insomnia v5 YAML file. */
function looksLikeInsomniaYaml(text: string): boolean {
  return /^\s*type:\s*["']?(collection|spec)\.insomnia\.rest\/5\./m.test(text);
}

function parseJson(text: string): { ok: true; data: unknown } | { ok: false } {
  try {
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

/**
 * Reads a JSON import file. Insomnia v5 files are YAML: read them with `parseImportAsync`, which loads a YAML
 * parser only when it needs one.
 */
export function parseImport(text: string): ImportResult {
  if (text.length > MAX_IMPORT_BYTES) throw new ImportError('The file is larger than 20 MB.');
  const json = parseJson(text);
  if (!json.ok) {
    if (looksLikeInsomniaYaml(text)) {
      throw new ImportError('This is an Insomnia v5 (YAML) file: read it with parseImportAsync.');
    }
    throw new ImportError('The file is not JSON.');
  }
  const result = importData(json.data);
  if (!result) throw new ImportError(UNKNOWN);
  return result;
}

/** Like `parseImport`, and also reads Insomnia v5 YAML files (the `yaml` package is loaded on first use). */
export async function parseImportAsync(text: string): Promise<ImportResult> {
  if (text.length > MAX_IMPORT_BYTES) throw new ImportError('The file is larger than 20 MB.');
  if (parseJson(text).ok || !looksLikeInsomniaYaml(text)) return parseImport(text);
  const { parse } = await import('yaml');
  let data: unknown;
  try {
    // Aliases can multiply a small file into a huge one: keep the default limit low.
    data = parse(text, { maxAliasCount: 100, prettyErrors: false });
  } catch {
    throw new ImportError('The Insomnia v5 file is not valid YAML.');
  }
  const result = importData(data);
  if (!result) throw new ImportError(UNKNOWN);
  return result;
}
