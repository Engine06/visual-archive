import sharp from 'sharp';
import { imageExt } from './content.mjs';

const publicLongestEdge = 2400;

export async function checkPublicPhoto(path, input) {
  if (!imageExt.test(path)) {
    if (/\.(?:arw|cr2|cr3|dng|heic|nef|orf|raf|raw|rw2|tiff?)$/i.test(path)) {
      throw new Error(path + ' needs a web export before publishing.');
    }
    return;
  }
  const info = await sharp(input).metadata();
  if (!info.width || !info.height || Math.max(info.width, info.height) > publicLongestEdge) {
    throw new Error(path + ' must be exported at 2,400 pixels or less on its longest side before publishing.');
  }
  if (info.exif || info.iptc || info.xmp) {
    throw new Error(path + ' contains camera or editing metadata. Export a copy without EXIF, IPTC, or XMP before publishing.');
  }
}
