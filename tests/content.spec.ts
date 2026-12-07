import { test, expect } from '@playwright/test';
import { mkdir, mkdtemp, readFile, readdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import sharp from 'sharp';
import { buildPhotos } from '../lib/build-photos.mjs';
import { checkPublicPhoto } from '../lib/public-photos.mjs';

test('discovers folder content, sequences frames, sanitizes metadata and skips missing images', async () => {
  const sandbox = await mkdtemp(path.join(os.tmpdir(), 'visual-archive-content-'));
  try {
    const content = path.join(sandbox, 'content');
    const archive = path.join(content, 'archive');
    const fixtures = path.join(content, 'albums', 'name-from-folder');
    const empty = path.join(content, 'albums', 'empty-folder');
    const fallback = path.join(content, 'albums', 'fallback');
    await Promise.all([archive, fixtures, empty, fallback].map(dir => mkdir(dir, { recursive: true })));
    const factory = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#3c3351' } });
    const source = await factory(768, 512).withMetadata({ orientation: 6 }).withExifMerge({ IFD0: { Artist: 'Fixture private metadata' } }).jpeg().toBuffer();
    await expect(checkPublicPhoto('sample.jpg', source)).rejects.toThrow('contains camera or editing metadata');
    await expect(checkPublicPhoto('original.CR2', source)).rejects.toThrow('needs a web export');
    await expect(checkPublicPhoto('oversized.jpg', await factory(512, 2401).jpeg().toBuffer())).rejects.toThrow('longest side');
    const cover = await factory(600, 600).jpeg().toBuffer();
    await Promise.all([
      writeFile(path.join(archive, 'shot-10.jpg'), source),
      writeFile(path.join(archive, 'shot-2.jpg'), source),
      writeFile(path.join(fixtures, '10.jpg'), source),
      writeFile(path.join(fixtures, 'cover.jpg'), cover),
      writeFile(path.join(fixtures, '2.png'), await factory(400, 500).png().toBuffer()),
      writeFile(path.join(fixtures, '3.webp'), await factory(800, 450).webp().toBuffer()),
      writeFile(path.join(fixtures, '4.avif'), await factory(1000, 500).avif().toBuffer()),
      writeFile(path.join(fixtures, '5.webp'), await factory(956, 400).webp().toBuffer()),
      writeFile(path.join(fixtures, '7.jpg'), 'broken JPEG'),
      writeFile(path.join(fixtures, 'album.json'), JSON.stringify({
        scene: 'subway', category: 'Transit', order: 1, sequence: ['3.webp', 'missing.png', '3.webp'],
        photographs: {
          '3.webp': { category: 'Architecture', caption: 'A note from the platform', matte: [.05, .04, .05, .04], mark: 'circle' },
          '2.png': { matte: [0, .9, 0, 0], mark: 'other' },
        },
      })),
      writeFile(path.join(fallback, '02.jpg'), source),
      writeFile(path.join(fallback, 'album.json'), 'invalid json'),
    ]);
    await buildPhotos(sandbox);
    const data = JSON.parse(await readFile(path.join(sandbox, '.generated/photos.json'), 'utf8'));
    expect(data.archive.map((photo: { file: string }) => photo.file)).toEqual(['shot-2.jpg', 'shot-10.jpg']);
    const album = data.albums.find((a: { slug: string }) => a.slug === 'name-from-folder');
    expect(data.albums[0].slug).toBe('name-from-folder');
    expect(album.scene).toBe('subway');
    expect(album.title).toBe('Name From Folder');
    expect(album.cover.file).toBe('cover.jpg');
    expect(album.count).toBe(5);
    expect(album.photographs[0].caption).toBe('A note from the platform');
    expect(album.photographs[0].category).toBe('Architecture');
    expect(album.photographs[1].category).toBe('Transit');
    expect(album.photographs[0]).toMatchObject({ matte: [.05, .04, .05, .04], mark: 'circle' });
    expect(album.photographs[1].matte).toBeUndefined();
    expect(album.photographs[1].mark).toBeUndefined();
    expect(album.photographs.map((p: { file: string }) => p.file)).toEqual(['3.webp', '2.png', '4.avif', '5.webp', '10.jpg']);
    expect(album.photographs.map((p: { width: number; height: number }) => [p.width, p.height]))
      .toEqual([[800, 450], [400, 500], [1000, 500], [956, 400], [512, 768]]);
    expect(data.albums.find((a: { slug: string }) => a.slug === 'fallback').cover.file).toBe('02.jpg');
    expect(data.albums.find((a: { slug: string }) => a.slug === 'empty-folder')).toMatchObject({ count: 0, cover: null });
    expect(data.archive[0].variants).toEqual(data.archive[1].variants);
    const publicDir = path.join(sandbox, 'public/_photos');
    const variant = await sharp(await readFile(path.join(publicDir, data.archive[0].variants.at(-1).name))).metadata();
    await checkPublicPhoto('variant.webp', await readFile(path.join(publicDir, data.archive[0].variants.at(-1).name)));
    expect([variant.width, variant.height]).toEqual([512, 768]);
    expect(variant.exif).toBeUndefined();
    expect(variant.iptc).toBeUndefined();
    expect(variant.xmp).toBeUndefined();
    expect(variant.icc).toBeTruthy();
    expect(await readFile(path.join(archive, 'shot-2.jpg'))).toEqual(source);
    const coverAsset = album.cover.variants[0].name;
    await rm(path.join(fixtures, 'cover.jpg'));
    await buildPhotos(sandbox);
    expect(await readdir(publicDir)).not.toContain(coverAsset);
  } finally { await rm(sandbox, { recursive: true, force: true }); }
});
