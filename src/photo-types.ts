import { albums, archive, featured, site, type Photo } from './data';

type PhotoType = { id: string; title: string; photos: Photo[] };
const typeId = (title: string) => title.toLowerCase().normalize('NFKC')
  .replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

export function photoTypes(): PhotoType[] {
  const groups = new Map<string, PhotoType>();
  const files = new Map<string, Photo>();
  const preferred = Array.isArray(site.categoryOrder)
    ? site.categoryOrder.filter((title): title is string => typeof title === 'string' && Boolean(typeId(title)))
    : [];

  for (const title of preferred) {
    const key = typeId(title);
    groups.set(key, { id: 'type-' + key, title: title.trim(), photos: [] });
  }

  const collected = albums.flatMap(album => album.photographs.length ? album.photographs : album.cover ? [album.cover] : []);
  // Reuse the image pipeline's content identity across albums and the archive.
  for (const photo of [...collected, ...featured, ...archive]) {
    const key = photo.variants.at(-1)!.name;
    const previous = files.get(key);
    if (!previous) files.set(key, photo);
    else if (!previous.category && photo.category) files.set(key, { ...previous, category: photo.category });
  }

  for (const photo of files.values()) {
    const category = typeId(photo.category);
    const key = category || 'other-work';
    const group = groups.get(key) ?? { id: 'type-' + key, title: category ? photo.category : 'Other work', photos: [] };
    group.photos.push(photo);
    groups.set(key, group);
  }
  return [...groups.values()].filter(group => group.photos.length);
}
