const $ = id => document.getElementById(id);
const secret = document.querySelector('meta[name="archive-token"]').content;
const validImage = /\.(jpe?g|png|webp|avif)$/i;
let inventory;
let selection = { kind: 'archive', folder: '' };
let currentReview;
let dragged = null;
let working = false;

function element(tag, value, attributes = {}) {
  const el = document.createElement(tag);
  if (value) el.textContent = value;
  for (const [key, text] of Object.entries(attributes)) el.setAttribute(key, text);
  return el;
}
function button(value, handler, disabled = false) {
  const el = element('button', value, { type: 'button' });
  el.disabled = disabled;
  el.addEventListener('click', handler);
  return el;
}
function say(value, link) {
  $('status').textContent = value;
  if (link) $('status').append(' ', element('a', 'Open local preview ↗', { href: link, target: '_blank', rel: 'noopener' }));
}
async function request(route, body) {
  const response = await fetch('/api/' + route, body === undefined ? {} : {
    method: 'POST',
    headers: { 'x-archive-token': secret },
    body: body instanceof File ? body : JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'The request failed.');
  return data;
}
async function act(task) {
  if (working) return;
  working = true;
  $('busy').hidden = false;
  try { await task(); }
  catch (error) { say(error.message); }
  finally { working = false; $('busy').hidden = true; }
}
function album() {
  return inventory.albums.find(item => item.folder === selection.folder);
}
function photoRoute(route, selected, file) {
  const query = new URLSearchParams({ ...selected, file });
  return route + '?' + query;
}
async function refresh() {
  inventory = await request('state');
  if (selection.kind === 'album' && !album()) selection = { kind: 'archive', folder: '' };
  render();
}
function choose(kind, folder = '') {
  if (working) return;
  selection = { kind, folder };
  render();
}
function render() {
  const item = album();
  $('collection-title').textContent = item?.title || (selection.kind === 'featured' ? 'Featured photographs' : 'Standalone archive');
  const collections = [
    { label: 'Archive', kind: 'archive', folder: '' }, { label: 'Featured', kind: 'featured', folder: '' },
    ...inventory.albums.map(a => ({ label: a.title, kind: 'album', folder: a.folder })),
  ];
  $('collections').replaceChildren(...collections.map(({ label, kind, folder }) => {
    const entry = button(label, () => choose(kind, folder));
    if (kind === selection.kind && folder === selection.folder) entry.setAttribute('aria-current', 'true');
    return entry;
  }));
  $('album-meta').hidden = $('rename-album').hidden = !item;
  if (item) {
    for (const field of ['title', 'date', 'location', 'description']) $('album-meta').elements.namedItem(field).value = item[field];
    $('rename-album').elements.namedItem('folder').value = item.folder;
  }
  const files = item ? [...(item.coverFile ? [item.coverFile] : []), ...item.sequence] : inventory[selection.kind];
  const cover = item?.preferredCover || item?.coverFile || item?.sequence[0];
  const reorderable = selection.kind !== 'archive';
  const sequence = item?.sequence || files;
  const rows = files.map(file => {
    const row = element('div', null, { class: 'photo' });
    const thumb = element('img', null, { src: photoRoute('/api/photo', selection, file), loading: 'lazy', alt: '' });
    const description = element('div');
    const meta = [file, cover === file ? 'Cover' : '', file === item?.coverFile ? 'Cover-only file' : ''].filter(Boolean).join(' · ');
    const actions = element('div', null, { class: 'actions' });
    const index = sequence.indexOf(file);
    if (reorderable && index >= 0) {
      row.draggable = true;
      row.addEventListener('dragstart', event => {
        dragged = file;
        event.dataTransfer.setData('text/plain', file);
        event.dataTransfer.effectAllowed = 'move';
      });
      row.addEventListener('dragend', () => { dragged = null; row.classList.remove('drop-before'); });
      row.addEventListener('dragover', event => {
        if (!dragged) return;
        event.preventDefault();
        row.classList.add('drop-before');
      });
      row.addEventListener('dragleave', () => row.classList.remove('drop-before'));
      row.addEventListener('drop', event => {
        if (!dragged) return;
        event.preventDefault();
        row.classList.remove('drop-before');
        const from = sequence.indexOf(dragged);
        dragged = null;
        reorder(sequence, from, index);
      });
      actions.append(button('Move up', () => reorder(sequence, index, index - 1), index === 0),
        button('Move down', () => reorder(sequence, index, index + 1), index === sequence.length - 1));
    }
    if (item && cover !== file) actions.append(button('Set cover', () => mutate('cover', file, 'Cover updated.')));
    if (item && item.preferredCover === file) actions.append(button('Reset cover', () => mutate('cover', null, 'Default cover restored.')));
    if (!item && selection.kind === 'archive') actions.append(button('Add to featured', () => mutate('feature', file, 'Photograph added to featured.')));
    actions.append(button('Remove', () => {
      if (window.confirm('Move ' + file + ' to the local recovery folder?')) mutate('remove', file, 'Photograph moved to .removed-photos.');
    }));
    description.append(element('p', meta), actions);
    row.append(thumb, description);
    return row;
  });
  $('photo-list').replaceChildren(...(rows.length ? rows : [element('p', 'This collection is empty.')]));
}
function reorder(sequence, from, to) {
  if (from < 0 || from === to || to < 0 || to >= sequence.length) return;
  const copy = [...sequence];
  copy.splice(to, 0, ...copy.splice(from, 1));
  mutate('sequence', copy, 'Photograph order saved.');
}
function mutate(action, value, message) {
  return act(async () => {
    await request('change', { ...selection, action, value });
    if (action === 'rename') selection = { kind: 'album', folder: value };
    await refresh();
    say(message);
  });
}
function newSlug(name) {
  return name.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
async function create(folder, value) {
  await request('change', { action: 'create', folder, value });
  selection = { kind: 'album', folder };
}
async function addFiles(files, folder = '') {
  const photographs = files.filter(file => validImage.test(file.name));
  if (!photographs.length) throw new Error('No supported photographs were selected.');
  const notices = [];
  if (folder) {
    const slug = newSlug(folder);
    if (!slug) throw new Error('Use a folder name with at least one Latin letter or digit.');
    const config = files.find(file => file.name === 'album.json');
    let metadata;
    if (config) {
      try {
        if (config.size > 100_000) throw new Error('Metadata exceeds the size limit.');
        metadata = JSON.parse((await config.text()).replace(/^\uFEFF/, ''));
        if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) throw new Error('Expected a metadata object.');
      } catch {
        metadata = undefined;
        notices.push('The album was imported without its unreadable album.json.');
      }
    }
    if (files.length > photographs.length + Number(Boolean(config))) notices.push('Unsupported files were skipped.');
    await create(slug, metadata);
  } else if (files.length > photographs.length) {
    notices.push('Unsupported files were skipped.');
  }
  const failures = [];
  for (const file of photographs) {
    try { await request(photoRoute('upload', selection, file.name), file); }
    catch (error) { failures.push(file.name + ' — ' + error.message); }
  }
  await refresh();
  say([(photographs.length - failures.length) + ' photograph(s) imported.', ...notices, ...failures].join('\n'));
}
$('new-album').addEventListener('submit', event => {
  event.preventDefault();
  const folder = new FormData(event.currentTarget).get('folder');
  act(async () => {
    await create(folder);
    await refresh();
    $('new-album').reset();
    say('Album created.');
  });
});
$('rename-album').addEventListener('submit', event => {
  event.preventDefault();
  mutate('rename', new FormData(event.currentTarget).get('folder'), 'Album folder renamed.');
});
$('album-meta').addEventListener('submit', event => {
  event.preventDefault();
  mutate('metadata', Object.fromEntries(new FormData(event.currentTarget)), 'Album details saved.');
});
$('photo-files').addEventListener('change', event => {
  const files = [...event.target.files];
  event.target.value = '';
  if (files.length) act(() => addFiles(files));
});
$('folder-files').addEventListener('change', event => {
  const files = [...event.target.files];
  event.target.value = '';
  const name = files[0]?.webkitRelativePath.split('/')[0];
  if (name) act(() => addFiles(files.filter(file => file.webkitRelativePath.split('/').length === 2), name));
});
async function directoryFiles(directory) {
  const reader = directory.createReader();
  const next = () => new Promise((resolve, reject) => reader.readEntries(resolve, reject));
  const files = [];
  for (let entries = await next(); entries.length; entries = await next()) {
    for (const item of entries.filter(item => item.isFile)) {
      files.push(await new Promise((resolve, reject) => item.file(resolve, reject)));
    }
  }
  return files;
}
$('drop').addEventListener('dragover', event => {
  event.preventDefault();
  $('drop').classList.add('active');
});
$('drop').addEventListener('dragleave', () => $('drop').classList.remove('active'));
$('drop').addEventListener('drop', event => {
  event.preventDefault();
  $('drop').classList.remove('active');
  const files = [...event.dataTransfer.files];
  const dirs = [...event.dataTransfer.items].map(item => item.webkitGetAsEntry?.()).filter(e => e?.isDirectory);
  act(async () => {
    if (dirs.length > 1) throw new Error('Import one album folder at a time.');
    if (dirs.length) return addFiles(await directoryFiles(dirs[0]), dirs[0].name);
    await addFiles(files);
  });
});
$('preview').addEventListener('click', () => act(async () => {
  const item = album();
  say('Building the local preview…');
  const { url } = await request('preview', {});
  const suffix = item ? 'albums/' + item.slug + '/' : selection.kind === 'archive' ? 'archive/' : '';
  say('Preview ready.', url + suffix);
}));
$('review').addEventListener('click', () => act(async () => {
  currentReview = await request('review', {});
  const { files, branch, remote, metadata, pending } = currentReview;
  const list = element('ul');
  for (const { file, status } of files) list.append(element('li', status.trim() + '  ' + file));
  const content = $('publish-files');
  content.replaceChildren(element('p', remote + ' · ' + branch),
    files.length ? list : element('p', 'There are no content changes to publish.'));
  if (metadata) content.append(element('pre', metadata));
  $('publish').textContent = pending ? 'Push reviewed commit' : 'Commit and push';
  $('publish-confirm').checked = false;
  $('publish').disabled = true;
  $('publish-dialog').showModal();
}));
$('publish-confirm').addEventListener('change', () => {
  $('publish').disabled = !$('publish-confirm').checked || currentReview.files.length === 0;
});
$('publish').addEventListener('click', () => act(async () => {
  if (!$('publish-confirm').checked) return;
  $('publish-dialog').close();
  say('Sending the approved content changes to GitHub…');
  const { head, branch } = await request('publish', { token: currentReview.token, confirm: true });
  say('Pushed ' + head.slice(0, 8) + ' to ' + branch + '.');
}));
act(refresh);
