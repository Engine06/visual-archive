import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { checkPublicPhoto } from '../lib/public-photos.mjs';

async function scan(directory) {
  const items = await readdir(directory, { recursive: true, withFileTypes: true });
  const files = items.filter(item => item.isFile());
  for (const file of files) {
    const name = path.join(file.parentPath, file.name);
    await checkPublicPhoto(name, await readFile(name));
  }
  return files.length;
}

const source = await scan('content');
const output = await scan(process.argv[2] ?? 'dist/_photos');
console.log('Checked %d content files and %d generated images.', source, output);
