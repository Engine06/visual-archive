import sharp from 'sharp';
import { mkdir, readFile, writeFile, unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { entries, readContent, humanize } from './content.mjs';

const widths = [320, 480, 720, 1080, 1600, 2400];
const string = v => typeof v === 'string' ? v.trim() : '';

export async function buildPhotos(project = process.cwd(), root = path.join(project, 'content')) {
  const output = path.join(project, 'public', '_photos');
  const dataDir = path.join(project, '.generated');
  await Promise.all([mkdir(output, { recursive: true }), mkdir(dataDir, { recursive: true })]);
  const inventory = await readContent(root);
  const existing = new Set((await entries(output)).filter(e => e.isFile()).map(e => e.name));
  const used = new Set();
  const dedupe = new Map();
  const queue = Array.from({ length: 3 }, () => Promise.resolve());
  let nextWorker = 0;

  async function photo(directory, file, note, placeholder, category = '') {
    const source = path.join(directory, file);
    try {
      const input = await readFile(source);
      const hash = createHash('sha256').update('webp-srgb-85-v2').update(input).digest('hex').slice(0, 24);
      if (!dedupe.has(hash)) {
        dedupe.set(hash, (async () => {
          const image = sharp(input, { failOn: 'warning' });
          const meta = await image.metadata();
          if (!['jpeg', 'png', 'webp', 'heif'].includes(meta.format) || !meta.width || !meta.height || (meta.pages ?? 1) > 1) {
            throw new Error('Expected a supported still image');
          }
          const rotated = meta.orientation >= 5;
          const width = rotated ? meta.height : meta.width;
          const height = rotated ? meta.width : meta.height;
          const max = Math.min(width, widths.at(-1));
          const variants = [];
          for (const size of [...new Set([...widths.filter(w => w < max), max])]) {
            const name = hash + '-' + size + '.webp';
            if (!existing.has(name)) {
              await image.clone().autoOrient().resize({ width: size, withoutEnlargement: true })
                .withIccProfile('srgb').webp({ quality: 85 }).toFile(path.join(output, name));
            }
            used.add(name);
            variants.push({ width: size, name });
          }
          return { width, height, variants };
        })());
      }
      const asset = await dedupe.get(hash);
      const matte = note?.matte;
      return {
        ...asset, file, title: string(note?.title) || humanize(file),
        alt: string(note?.alt) || string(note?.title) || humanize(file),
        caption: string(note?.caption),
        category: string(note?.category) || category,
        mark: ['circle', 'cross'].includes(note?.mark) ? note.mark : undefined,
        matte: Array.isArray(matte) && matte.length === 4 && matte.every(value => Number.isFinite(value) && value >= 0 && value < .25)
          ? matte : undefined,
        date: string(note?.date), location: string(note?.location), placeholder: note?.placeholder ?? placeholder,
      };
    } catch (error) {
      console.warn('Skipping ' + path.relative(root, source) + ': ' + error.message);
      return null;
    }
  }

  function loadList(directory, list, notes, placeholder, category) {
    return Promise.all(list.map(file => {
      // Process a bounded number of originals at once, including large folders.
      const worker = nextWorker++ % queue.length;
      const work = queue[worker].then(() => photo(directory, file, notes?.[file], placeholder, category));
      queue[worker] = work;
      return work;
    })).then(items => items.filter(Boolean));
  }

  const { site } = inventory;
  const archive = await loadList(path.join(root, 'archive'), inventory.archive, site.archiveNotes, false);
  const featured = await loadList(path.join(root, 'featured'), inventory.featured, site.featuredNotes, false);
  const albums = [];
  for (const album of inventory.albums) {
    const photographs = await loadList(album.dir, album.sequence, album.notes, album.placeholder, album.category);
    const special = album.coverFile ? await photo(album.dir, album.coverFile, album.notes[album.coverFile], album.placeholder, album.category) : null;
    const cover = (album.preferredCover === album.coverFile ? special : photographs.find(p => p.file === album.preferredCover))
      || special || photographs[0] || null;
    albums.push({
      slug: album.slug, folder: album.folder, title: album.title, date: album.date, location: album.location,
      description: album.description, scene: album.scene, photographs, cover, count: photographs.length,
    });
  }
  const stale = (await entries(output)).filter(e => e.isFile() && /^[a-f0-9]{24}-\d+\.webp$/.test(e.name) && !used.has(e.name));
  await Promise.all(stale.map(e => unlink(path.join(output, e.name))));
  await writeFile(path.join(dataDir, 'photos.json'), JSON.stringify({ site, archive, featured, albums }));
}
