// Node entry: `vue-graphql-explorer-collections/server`. No Vue, no DOM.
// COL-01 scaffold: option checks only. Routes and stores come in COL-05 (docs/PLAN.md, "Server part").
import type { IncomingMessage, ServerResponse } from 'node:http';

export type * from '../shared/types';

export type CollectionsAction = 'read' | 'write';

export interface CollectionsHandlerOptions {
  /** Decides who may read or write a workspace. Required: the handler never runs open. */
  authorize: (
    req: IncomingMessage,
    action: CollectionsAction,
    workspaceId: string | null,
  ) => boolean | Promise<boolean>;
}

export type CollectionsHandler = (req: IncomingMessage, res: ServerResponse, next?: (err?: unknown) => void) => void;

export function createCollectionsHandler(options: CollectionsHandlerOptions): CollectionsHandler {
  if (typeof options?.authorize !== 'function') {
    throw new TypeError(
      '[vue-graphql-explorer-collections] createCollectionsHandler needs an `authorize(req, action, workspaceId)` ' +
        'function, so the collections API never runs without access checks.',
    );
  }
  return (_req, res) => {
    res.statusCode = 501;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ error: 'Not implemented yet.' }));
  };
}
