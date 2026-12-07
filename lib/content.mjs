import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

export const imageExt = /\.(jpe?g|png|webp|avif)$/i;
export const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
export const compare = (a, b) => collator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
export const sortFiles = files => files.sort(compare);
export const albumSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const humanize = text => text.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').replace(/\b\p{L}/gu, c => c.toUpperCase());
export const label = number => String(number).padStart(2, '0');

export async function entries(directory) {
  try { return await readdir(directory, { withFileTypes: true }); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}

export async function images(directory) {
  return sortFiles((await entries(directory)).filter(e => e.isFile() && !e.name.startsWith('.') && imageExt.test(e.name)).map(e => e.name));
}

export async function json(file) {
  try {
    const parsed = JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    console.warn('Expected an object in ' + file);
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Ignoring unreadable metadata ' + file + ': ' + error.message);
  }
  return {};
}
const value = v => typeof v === 'string' ? v.trim() : '';
const map = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};

export async function readContent(root) {
  const site = await json(path.join(root, 'site.json'));
  const albumsDir = path.join(root, 'albums');
  const folders = sortFiles((await entries(albumsDir)).filter(e => e.isDirectory() && !e.name.startsWith('.')).map(e => e.name));
  // Keep URL-safe folder names unchanged. Other folder names get stable, encoded URLs.
  const albums = await Promise.all(folders.map(async folder => {
    const dir = path.join(albumsDir, folder);
    const meta = await json(path.join(dir, 'album.json'));
    const all = await images(dir);
    const coverFile = all.find(file => /^cover\.jpg$/i.test(file));
    const gallery = all.filter(file => file !== coverFile);
    const order = Array.isArray(meta.sequence) ? meta.sequence : [];
    const requested = [...new Set(order.filter(file => gallery.includes(file)))];
    const sequence = [...requested, ...gallery.filter(file => !requested.includes(file))];
    const slug = albumSlug.test(folder) ? folder : '~' + Buffer.from(folder).toString('base64url');
    return {
      slug, folder, dir, all, coverFile, preferredCover: all.includes(meta.cover) ? meta.cover : null, sequence,
      title: value(meta.title) || humanize(folder.replaceAll('.', ' ')),
      date: value(meta.date), location: value(meta.location), description: value(meta.description),
      category: value(meta.category),
      scene: value(meta.scene), order: Number.isFinite(meta.order) ? meta.order : Infinity,
      notes: map(meta.photographs), placeholder: meta.placeholder === true,
    };
  }));
  albums.sort((a, b) => a.order - b.order || compare(a.folder, b.folder));
  const featured = await images(path.join(root, 'featured'));
  const featuredFirst = Array.isArray(site.featuredOrder) ? site.featuredOrder.filter(file => featured.includes(file)) : [];
  return { site, albums, archive: await images(path.join(root, 'archive')), featured: [...new Set([...featuredFirst, ...featured])] };
}
