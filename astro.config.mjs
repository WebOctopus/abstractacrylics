// @ts-check
import { defineConfig } from 'astro/config';
import netlify from '@astrojs/netlify';

export default defineConfig({
  site: 'https://abstractacrylics.co.uk',
  output: 'server',
  adapter: netlify(),
  image: {
    domains: ['xsnqvejywgnvmoetackm.supabase.co'],
  },
});
