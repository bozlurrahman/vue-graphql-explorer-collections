// `parseImport(text)`: reads a Postman collection or environment, an Insomnia v4 export or this package's own
// export, and returns one shape (`ImportResult`) for the panel to show and apply. No DOM, no Vue: tested in Node.
// Every vendor goes through the same pipeline (`toSavedRequest` in common.ts, COL-16): a new vendor is one module
// with a `detect` check and a reader that returns `VendorRequest` objects, added to the list below.
import { ImportError, type ImportResult } from './common';
import { importInsomnia, isInsomniaExport } from './insomnia';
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

export function parseImport(text: string): ImportResult {
  if (text.length > MAX_IMPORT_BYTES) throw new ImportError('The file is larger than 20 MB.');
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    if (/^\s*(_type|type):\s*/m.test(text)) {
      throw new ImportError('This looks like an Insomnia v5 (YAML) file. Export as Insomnia v4 (JSON) instead.');
    }
    throw new ImportError('The file is not JSON.');
  }
  if (isNativeExport(data)) return importNative(data);
  if (isPostmanCollection(data)) return importPostmanCollection(data);
  if (isPostmanEnvironment(data)) return importPostmanEnvironment(data);
  if (isInsomniaExport(data)) return importInsomnia(data);
  throw new ImportError(
    'Unknown file. Import a Postman collection (v2.1 or v2.0) or environment, an Insomnia v4 export, or a ' +
      'collections export from this explorer.',
  );
}
