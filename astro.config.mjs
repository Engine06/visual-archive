import { defineConfig } from 'astro/config';
import { buildPhotos } from './lib/build-photos.mjs';

export default defineConfig({
  site: process.env.SITE_ORIGIN || 'http://127.0.0.1:4321',
  base: process.env.SITE_BASE || '/',
  output: 'static',
  trailingSlash: 'always',
  integrations: [{
    name: 'photo-content',
    hooks: { 'astro:config:setup': async () => { await buildPhotos(process.cwd(), process.env.ARCHIVE_CONTENT_DIR); } },
  }],
});
