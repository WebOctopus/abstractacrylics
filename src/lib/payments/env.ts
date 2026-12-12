// Server-only configuration. Values come from Netlify environment variables
// (or a local .env). Never import this file from client-side code.

export function optionalEnv(name: string): string | undefined {
  return (import.meta.env?.[name] as string | undefined) ?? process.env[name];
}

export function requireEnv(name: string): string {
  const value = optionalEnv(name);
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
}

export function siteUrl(): string {
  return (optionalEnv('PUBLIC_SITE_URL') ?? optionalEnv('URL') ?? 'http://localhost:4321').replace(/\/$/, '');
}
