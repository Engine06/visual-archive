import { test, expect } from '@playwright/test';
import { execFile, spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { once } from 'node:events';
import { promisify } from 'node:util';
import path from 'node:path';
import os from 'node:os';
import sharp from 'sharp';

const run = promisify(execFile);

test('local manager imports folders and files, edits albums, previews and pushes only reviewed files', async ({ page, request }) => {
  const scratch = await mkdtemp(path.join(os.tmpdir(), 'visual-archive-manager-'));
  const project = path.join(scratch, 'project');
  const bare = path.join(scratch, 'remote.git');
  const importFolder = path.join(scratch, 'Test Album');
  const ssh = path.join(scratch, 'local-ssh.cjs');
  await mkdir(project);
  await mkdir(importFolder);
  await writeFile(path.join(project, 'README.md'), 'Review fixture');
  await writeFile(ssh, "const { spawnSync } = require('node:child_process'); process.exit(spawnSync('git', ['receive-pack', process.env.FIXTURE_BARE], {stdio:'inherit'}).status ?? 1);");
  const git = async (...args: string[]) => (await run('git', args, { cwd: project, windowsHide: true })).stdout.trim();
  await git('init', '-b', 'main');
  await git('config', 'user.email', 'fixture@example.invalid');
  await git('config', 'user.name', 'Fixture');
  await git('add', 'README.md');
  await git('commit', '-m', 'Initial fixture');
  const initial = await git('rev-parse', 'HEAD');
  await git('init', '--bare', '-b', 'main', bare);
  await git('push', bare, 'main');
  await git('remote', 'add', 'origin', 'git@github.com:visual-archive-test/no-network.git');
  await git('update-ref', 'refs/remotes/origin/main', initial);
  await git('branch', '-u', 'origin/main');

  const files = ['10.jpg', '2.jpg'];
  for (const name of files) {
    await sharp({ create: { width: 705, height: 300, channels: 3, background: '#52635d' } }).jpeg().toFile(path.join(importFolder, name));
  }
  await writeFile(path.join(importFolder, 'album.json'), '{"description":"Imported album description"}');
  await writeFile(path.join(project, 'unrelated.txt'), 'Keep this file local.');
  const quote = (word: string) => "'" + word.replaceAll("'", "'\\''").replaceAll('\\', '/') + "'";
  const child = spawn(process.execPath, ['manager/server.mjs'], {
    windowsHide: true,
    env: { ...process.env, ARCHIVE_PROJECT: project, MANAGER_PORT: '0', FIXTURE_BARE: bare,
      GIT_SSH_VARIANT: 'simple', GIT_SSH_COMMAND: quote(process.execPath) + ' ' + quote(ssh) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const childExit = once(child, 'exit');
  try {
    let startupErrors = '';
    const first = new Promise<string>((resolve, reject) => {
      child.stdout.on('data', chunk => {
        const address = chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
        if (address) resolve(address);
      });
      child.stderr.on('data', chunk => { startupErrors += chunk.toString(); });
      child.on('error', reject);
    });
    const origin = await Promise.race([first, childExit.then(() => { throw new Error('Manager exited early: ' + startupErrors); })]);
    await page.goto(origin);
    await expect(page.getByRole('heading', { name: 'Standalone archive' })).toBeVisible();
    await page.locator('#folder-files').setInputFiles(importFolder);
    await expect(page.getByRole('heading', { name: 'Test Album' })).toBeVisible();
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue('Imported album description');
    const rows = page.locator('.photo');
    await expect(rows.first()).toContainText('2.jpg');
    await rows.nth(1).dragTo(rows.first());
    await expect(rows.first()).toContainText('10.jpg');
    await rows.nth(1).getByRole('button', { name: 'Set cover' }).click();
    await expect(rows.nth(1)).toContainText('2.jpg · Cover');
    await page.getByLabel('Title', { exact: true }).fill('Edited test album');
    await page.getByLabel('Location', { exact: true }).fill('Washington');
    await page.getByRole('button', { name: 'Save album details' }).click();
    await expect(page.getByRole('heading', { name: 'Edited test album' })).toBeVisible();
    await page.getByLabel('Album folder', { exact: true }).fill('renamed-roll');
    await page.getByRole('button', { name: 'Rename folder' }).click();
    await expect(page.getByLabel('Album folder', { exact: true })).toHaveValue('renamed-roll');
    const destination = path.join(project, 'content/albums/renamed-roll');
    expect(JSON.parse(await readFile(path.join(destination, 'album.json'), 'utf8'))).toMatchObject({
      sequence: ['10.jpg', '2.jpg'], cover: '2.jpg', title: 'Edited test album', location: 'Washington',
    });
    await expect(await readFile(path.join(destination, '2.jpg'))).toEqual(await readFile(path.join(importFolder, '2.jpg')));
    await page.getByRole('button', { name: 'Build preview' }).click();
    const previewLink = page.getByRole('link', { name: 'Open local preview' });
    await expect(previewLink).toHaveAttribute('href', '/preview/albums/renamed-roll/');
    const preview = await page.context().newPage();
    await preview.goto(origin + '/preview/albums/renamed-roll/');
    await expect(preview.getByRole('heading', { name: 'Edited test album' })).toBeVisible();
    const cover = preview.locator('[data-cover]');
    await expect(cover.locator('img')).toHaveAttribute('width', '705');
    await expect(cover.locator('a')).toHaveAttribute('href', /-705\.webp$/);
    await preview.locator('.exhibition-frame[data-current] a').focus();
    await preview.keyboard.press('ArrowRight');
    await expect(cover).toBeVisible();
    expect(await cover.locator('img').evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      const fullSize = img.closest('a')!.href;
      return img.currentSrc.replace(/-\d+\.webp$/, '') === fullSize.replace(/-\d+\.webp$/, '');
    })).toBe(true);
    await preview.close();

    await page.getByRole('button', { name: 'Archive', exact: true }).click();
    await page.locator('#photo-files').setInputFiles({ name: 'standalone.jpg', mimeType: 'image/jpeg', buffer: await readFile(path.join(destination, '2.jpg')) });
    await expect(rows.first()).toContainText('standalone.jpg');
    await rows.first().getByRole('button', { name: 'Add to featured' }).click();
    await expect(page.getByRole('status').first()).toContainText('added to featured');
    await page.getByRole('button', { name: 'Featured', exact: true }).click();
    await expect(rows.first()).toContainText('standalone.jpg');
    await page.getByRole('button', { name: 'Review publication' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('git@github.com:visual-archive-test/no-network.git');
    await expect(dialog).toContainText('content/featured/standalone.jpg');
    await expect(dialog).not.toContainText('unrelated.txt');
    const publish = dialog.getByRole('button', { name: 'Commit and push' });
    await expect(publish).toBeDisabled();

    expect((await request.post(origin + '/api/change', { data: { action: 'create', folder: 'blocked' } })).status()).toBe(403);
    const token = await page.locator('meta[name=archive-token]').getAttribute('content');
    const reviewed = await request.post(origin + '/api/review', { headers: { origin, 'x-archive-token': token! }, data: {} });
    const review = await reviewed.json();
    expect((await request.post(origin + '/api/publish', {
      headers: { origin, 'x-archive-token': token! }, data: { token: review.token, confirm: false },
    })).status()).toBe(400);
    expect(await git('rev-parse', 'HEAD')).toBe(initial);

    await dialog.getByRole('checkbox').check();
    await publish.click();
    await expect(page.getByRole('status').first()).toContainText('Pushed');
    const pushed = (await run('git', ['--git-dir', bare, 'rev-parse', 'main'])).stdout.trim();
    expect(pushed).toBe(await git('rev-parse', 'HEAD'));
    expect(await git('diff-tree', '--no-commit-id', '--name-only', '-r', pushed)).not.toContain('unrelated.txt');
  } finally {
    child.kill();
    await childExit.catch(() => {});
    await rm(scratch, { recursive: true, force: true, maxRetries: 4 });
  }
});
