import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { serveVideo } from '../lib/serve-video.mjs';

const base = '/visual-archive/';
const root = path.resolve(process.argv[2] || 'dist');
const mime = { '.html':'text/html; charset=utf-8', '.webp':'image/webp', '.js':'text/javascript',
  '.css':'text/css', '.woff2':'font/woff2', '.png':'image/png', '.svg':'image/svg+xml', '.mp4':'video/mp4' };

createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, 'http://127.0.0.1');
    if (!pathname.startsWith(base)) throw new Error('Outside the repository path');
    const relative = decodeURIComponent(pathname.slice(base.length));
    const file = path.resolve(root, relative + (pathname.endsWith('/') ? 'index.html' : ''));
    if (!file.startsWith(root + path.sep)) throw new Error('Outside the build directory');
    if (path.extname(file) === '.mp4') return await serveVideo(file, req, res);
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    if (res.headersSent) return;
    res.writeHead(404, { 'Content-Type': mime['.html'] });
    res.end(await readFile(path.join(root, '404.html')));
  }
}).listen(Number(process.env.ARCHIVE_TEST_PORT || 4332), '127.0.0.1');
