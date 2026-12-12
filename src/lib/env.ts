/**
 * Read a server-side secret at runtime.
 *
 * On Netlify, env vars set in the site settings are available on
 * `process.env` inside functions (Astro API routes with prerender = false).
 * `import.meta.env` is a fallback for local `astro dev` with a .env file.
 * Never import this from client-side code.
 */
export function serverEnv(name: string): string | undefined {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  const fromProcess = proc?.env?.[name];
  if (fromProcess) return fromProcess;
  const fromMeta = (import.meta as any).env?.[name];
  return typeof fromMeta === 'string' && fromMeta.length > 0 ? fromMeta : undefined;
}

export function requireServerEnv(name: string): string {
  const value = serverEnv(name);
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}
