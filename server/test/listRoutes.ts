import type { Express } from 'express';

interface Layer {
  regexp: RegExp & { fast_slash?: boolean };
  route?: { path: string; methods: Record<string, boolean> };
  handle: { stack?: Layer[] };
}

/** The address a router was mounted at. Express 4 keeps only the pattern it made from it. */
function mountPath(layer: Layer): string {
  if (layer.regexp.fast_slash) return '';
  const match = /^\^((?:\\\/[\w-]+)+)\\\/\?\(\?=\\\/\|\$\)$/.exec(layer.regexp.source);
  if (!match) throw new Error(`cannot read the address of ${layer.regexp.source}`);
  return match[1]!.replaceAll('\\/', '/');
}

function collect(stack: Layer[], prefix: string): string[] {
  return stack.flatMap((layer) => {
    if (layer.route) {
      const path = `${prefix}${layer.route.path}`.replace(/(.)\/$/, '$1');
      return Object.keys(layer.route.methods).map((m) => `${m.toUpperCase()} ${path}`);
    }
    return layer.handle.stack ? collect(layer.handle.stack, prefix + mountPath(layer)) : [];
  });
}

/** Every "METHOD /path" of the app, sorted. */
export function listRoutes(app: Express): string[] {
  const { stack } = (app as unknown as { _router: { stack: Layer[] } })._router;
  return collect(stack, '').sort();
}
