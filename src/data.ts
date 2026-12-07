import raw from '../.generated/photos.json';
export type Photo = {
  file: string; title: string; alt: string; caption: string; date: string; location: string; placeholder: boolean;
  width: number; height: number; category: string; variants: { name: string; width: number }[];
};
export type Album = {
  slug: string; folder: string; title: string; date: string; location: string; description: string; scene: string;
  cover: Photo | null; photographs: Photo[]; count: number;
};
type Site = { name?: string; archiveTitle?: string; description?: string; biography?: string;
  contactEmail?: string; socials?: { label: string; url: string }[]; categoryOrder?: string[] };
export const { site, albums, archive, featured } = raw as { site: Site; albums: Album[]; archive: Photo[]; featured: Photo[] };
const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
export const artist = text(site.name) || 'A. Yang';
export const archiveTitle = text(site.archiveTitle) || 'Visual Archive';
export const base = import.meta.env.BASE_URL.replace(/\/$/, '');
export const url = (path = '') => base + '/' + path;
export const albumUrl = (album: Album) => url('albums/' + album.slug + '/');
export const asset = (file: string) => url('_photos/' + file);
export const frame = (n: number) => String(n).padStart(2, '0');
