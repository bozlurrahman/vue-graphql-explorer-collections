// Types for rest-api.mjs, for the component tests.
import type { IncomingMessage, ServerResponse } from 'node:http';

export interface DemoBook {
  id: string;
  title: string;
  author: string;
  year: number | null;
}

export function signedIn(tokens: Map<string, string>, headers: IncomingMessage['headers']): string | undefined;

export function createRestApi(options: {
  books: DemoBook[];
  tokens: Map<string, string>;
}): (req: IncomingMessage, res: ServerResponse) => Promise<void>;
