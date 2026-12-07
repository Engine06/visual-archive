import http from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, lstat, rename, writeFile, readFile, unlink, link, realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import sharp from 'sharp';
import { albumSlug, imageExt, entries, images, json, readContent } from '../lib/content.mjs';
import { publisher } from './publish.mjs';
import { serveVideo } from '../lib/serve-video.mjs';

const directory = path.dirname(fileURLToPath(import.meta.url));
const app = path.dirname(directory);
const project = path.resolve(process.env.ARCHIVE_PROJECT || app);
const content = path.join(project, 'content');
await realpath(project);
const secret = randomBytes(24).toString('hex');
const publishing = publisher(project);
let tail = Promise.resolve();
const MAX_IMAGE = 60 * 1024 * 1024;

function secureName(name) {
  if (typeof name !== 'string' || !name || name.startsWith('.') || name.endsWith('.') || name.endsWith(' ') ||
    /[<>:"/\\|?*\u0000-\u001f]/.test(name) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) {
    throw new Error('Unsupported file or folder name.');
  }
  return name;
}
async function local(full, type, allowMissing = false) {
  const rel = path.relative(project, full);
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('Path is outside the archive.');
  let current = project;
  const segments = rel.split(path.sep);
  for (const [i, segment] of segments.entries()) {
    current = path.join(current, segment);
    try {
      const stat = await lstat(current);
      if (stat.isSymbolicLink() || (i === segments.length - 1 && type === 'file' ? !stat.isFile() : !stat.isDirectory())) {
        throw new Error('Only regular files and folders inside the archive are allowed.');
      }
    } catch (error) { if (!(error.code === 'ENOENT' && allowMissing)) throw error; }
  }
  return full;
}
async function target(kind, folder) {
  if (kind === 'archive' || kind === 'featured') return local(path.join(content, kind), 'directory', true);
  if (kind === 'album') return local(path.join(content, 'albums', secureName(folder)), 'directory');
  throw new Error('Unknown collection.');
}
async function update(file, changes) {
  await local(file, 'file', true);
  const cfg = await json(file);
  const tmp = path.join(path.dirname(file), '.' + randomUUID() + '.tmp');
  try {
    await writeFile(tmp, JSON.stringify({ ...cfg, ...changes }, null, 2) + '\n', { flag: 'wx' });
    await rename(tmp, file);
  } finally {
    await unlink(tmp).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
}
async function collect(req, limit) {
  if (Number(req.headers['content-length']) > limit) { req.resume(); throw new Error('The file exceeds the upload size limit.'); }
  const buffers = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) { req.resume(); throw new Error('The file exceeds the upload size limit.'); }
    buffers.push(chunk);
  }
  return Buffer.concat(buffers);
}
async function ensureLayout() {
  for (const kind of ['albums', 'featured', 'archive']) {
    const folder = await local(path.join(content, kind), 'directory', true);
    await mkdir(folder, { recursive: true });
  }
}
await ensureLayout();

async function inventory() {
  const data = await readContent(content);
  return { ...data, albums: data.albums.map(({ dir, ...album }) => album) };
}
async function createAlbum(folder, metadata) {
  secureName(folder);
  if (!albumSlug.test(folder)) throw new Error('Use a lowercase album slug such as in-transit.');
  const newDir = await local(path.join(content, 'albums', folder), 'directory', true);
  await mkdir(newDir);
  await writeFile(path.join(newDir, '.gitkeep'), '', { flag: 'wx' });
  if (metadata && typeof metadata === 'object' && !Array.isArray(metadata)) {
    await update(path.join(newDir, 'album.json'), metadata);
  }
}
async function upload(directory, file, bytes) {
  if (!imageExt.test(file)) throw new Error('Use JPEG, PNG, WebP or AVIF.');
  const final = await local(path.join(directory, secureName(file)), 'file', true);
  const image = sharp(bytes, { failOn: 'warning' });
  const data = await image.metadata();
  const extension = path.extname(file).toLowerCase();
  const formats = { '.jpg':'jpeg', '.jpeg':'jpeg', '.png':'png', '.webp':'webp', '.avif':'heif' };
  if (formats[extension] !== data.format || (data.pages || 1) > 1) throw new Error('Use a still image whose format matches its file extension.');
  await image.resize({ width: 64, height: 64, fit: 'inside' }).toBuffer();
  const temp = path.join(directory, '.' + randomUUID() + '.tmp');
  try {
    await writeFile(temp, bytes, { flag: 'wx' });
    await link(temp, final);
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error('A photograph named ' + file + ' already exists. Rename the incoming file and try again.');
    throw error;
  } finally { await unlink(temp).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
}
async function change(data) {
  const { action, kind, folder, value } = data;
  if (action === 'create') return createAlbum(folder, value);
  if (action === 'rename') {
    const from = await target('album', folder);
    if (!albumSlug.test(value)) throw new Error('Use a lowercase album slug such as in-transit.');
    const to = await local(path.join(content, 'albums', secureName(value)), 'directory', true);
    if ((await entries(path.join(content, 'albums'))).some(e => e.name.toLowerCase() === value.toLowerCase())) throw new Error('That album folder already exists.');
    return rename(from, to);
  }
  const dir = await target(kind, folder);
  const files = await images(dir);
  if (action === 'remove') {
    if (!files.includes(value)) throw new Error('The photograph was not found.');
    const recovery = await local(path.join(project, '.removed-photos'), 'directory', true);
    await mkdir(recovery, { recursive: true });
    return rename(await local(path.join(dir, secureName(value)), 'file'), path.join(recovery, randomUUID() + '-' + value));
  }
  if (action === 'feature') {
    if (!files.includes(value)) throw new Error('The photograph was not found.');
    const from = await local(path.join(dir, secureName(value)), 'file');
    const to = await target('featured');
    await upload(to, value, await readFile(from));
    if (kind === 'archive') {
      const file = await local(path.join(content, 'site.json'), 'file', true);
      const site = await json(file);
      if (site.archiveNotes?.[value]) {
        await update(file, { featuredNotes: { ...site.featuredNotes, [value]: site.archiveNotes[value] } });
      }
    }
    return;
  }
  if (action === 'sequence') {
    if (kind !== 'album' && kind !== 'featured') throw new Error('This collection uses filename order.');
    if (!Array.isArray(value) || value.some(file => !files.includes(file))) throw new Error('A photograph in the order list no longer exists.');
    const order = [...new Set(value)];
    return kind === 'featured' ? update(path.join(content, 'site.json'), { featuredOrder: order }) : update(path.join(dir, 'album.json'), { sequence: order });
  }
  if (kind === 'album' && action === 'cover') {
    if (value !== null && !files.includes(value)) throw new Error('The cover photograph was not found.');
    return update(path.join(dir, 'album.json'), { cover: value });
  }
  if (kind === 'album' && action === 'metadata') {
    if (!value || typeof value !== 'object') throw new Error('Invalid metadata.');
    const fields = Object.fromEntries(['title', 'date', 'location', 'description'].map(key => [key, typeof value[key] === 'string' ? value[key].trim() : '']));
    return update(path.join(dir, 'album.json'), fields);
  }
  throw new Error('Unknown action.');
}
const mime = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.mjs':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.webp':'image/webp', '.woff2':'font/woff2', '.woff':'font/woff', '.png':'image/png', '.svg':'image/svg+xml', '.mp4':'video/mp4' };
const port = Number(process.env.MANAGER_PORT || 4318);
let authority;
async function serve(file, res) {
  const body = await readFile(file);
  res.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
  res.end(body);
}
async function preview() {
  const packageFile = fileURLToPath(import.meta.resolve('astro/package.json'));
  const astro = JSON.parse(await readFile(packageFile, 'utf8'));
  const cli = path.resolve(path.dirname(packageFile), astro.bin.astro);
  const child = spawn(process.execPath, [cli, 'build', '--outDir', '.generated/manager-preview'], {
    cwd: app, env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', SITE_BASE: '/preview', SITE_ORIGIN: 'http://' + authority, ARCHIVE_CONTENT_DIR: content },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output = (output + chunk).slice(-12000); });
  const [code] = await once(child, 'close');
  if (code !== 0) throw new Error('Preview build failed. ' + output);
}
const header = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin', 'Referrer-Policy': 'no-referrer' };
const server = http.createServer(async (req, res) => {
  function send(value, status = 200) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(value));
  }
  for (const [key, value] of Object.entries(header)) res.setHeader(key, value);
  try {
    if (req.headers.host !== authority || req.headers['sec-fetch-site'] === 'cross-site') return send({ error: 'Use the local manager address.' }, 403);
    const uri = new URL(req.url, 'http://' + authority);
    const query = name => uri.searchParams.get(name);
    if (req.method === 'GET') {
      if (uri.pathname === '/') {
        res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'");
        const html = await readFile(path.join(directory, 'index.html'), 'utf8');
        res.setHeader('Content-Type', mime['.html']);
        return res.end(html.replace('__MANAGER_TOKEN__', secret));
      }
      if (uri.pathname === '/manager.css' || uri.pathname === '/manager.mjs') return await serve(path.join(directory, uri.pathname.slice(1)), res);
      if (uri.pathname === '/api/state') return send(await inventory());
      if (uri.pathname === '/api/photo') {
        const dir = await target(query('kind'), query('folder'));
        const file = secureName(query('file'));
        if (!imageExt.test(file)) throw new Error('Unknown photograph.');
        const safe = await local(path.join(dir, file), 'file');
        const buffer = await sharp(await readFile(safe)).autoOrient().resize({ width: 640, height: 640, fit: 'inside', withoutEnlargement: true }).withIccProfile('srgb').webp().toBuffer();
        res.setHeader('Content-Type', 'image/webp');
        return res.end(buffer);
      }
      if (uri.pathname.startsWith('/preview/')) {
        const pathname = decodeURIComponent(uri.pathname.slice('/preview/'.length));
        const dist = path.join(app, '.generated', 'manager-preview');
        const file = path.resolve(dist, pathname + (pathname === '' || pathname.endsWith('/') ? 'index.html' : ''));
        if (!file.startsWith(dist + path.sep)) return send({ error: 'Unknown preview path.' }, 404);
        if (path.extname(file) === '.mp4') return await serveVideo(file, req, res);
        return await serve(file, res);
      }
      return send({ error: 'Page not found.' }, 404);
    }
    if (req.method !== 'POST' || !uri.pathname.startsWith('/api/') || req.headers['x-archive-token'] !== secret ||
        req.headers.origin !== 'http://' + authority) return send({ error: 'Invalid manager request.' }, 403);
    const bytes = await collect(req, uri.pathname === '/api/upload' ? MAX_IMAGE : 256 * 1024);
    const task = tail.then(async () => {
      if (uri.pathname === '/api/upload') {
        const dir = await target(query('kind'), query('folder'));
        await upload(dir, query('file'), bytes);
        return { ok: true };
      }
      const data = bytes.length ? JSON.parse(bytes.toString('utf8')) : {};
      if (uri.pathname === '/api/change') { await change(data); return { ok: true }; }
      if (uri.pathname === '/api/preview') { await preview(); return { url: '/preview/' }; }
      if (uri.pathname === '/api/review') return publishing.review();
      if (uri.pathname === '/api/publish') return publishing.publish(data);
      throw new Error('Unknown manager action.');
    });
    tail = task.catch(() => {});
    send(await task);
  } catch (error) {
    if (!res.headersSent) send({ error: error.message }, error.code === 'ENOENT' ? 404 : 400);
  }
});
server.listen(port, '127.0.0.1', () => {
  authority = '127.0.0.1:' + server.address().port;
  console.log('Local archive manager: http://' + authority);
});
