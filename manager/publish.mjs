import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { lstat, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { checkPublicPhoto } from '../lib/public-photos.mjs';

const run = promisify(execFile);
const github = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)[\w.-]+\/[\w.-]+\/?$/i;

export function publisher(project) {
  const git = async (...args) => (await run('git', args, {
    cwd: project, maxBuffer: 8 * 1024 * 1024, timeout: 120_000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, windowsHide: true,
  })).stdout;

  async function setup() {
    let top;
    try { top = (await git('rev-parse', '--show-toplevel')).trim(); }
    catch { throw new Error('Initialize the site as a standalone Git repository first. See the README.'); }
    if (await realpath(top) !== await realpath(project)) throw new Error('Open a standalone Git checkout of this site to publish. See the README.');
    const branch = (await git('symbolic-ref', '--short', 'HEAD')).trim();
    const remote = (await git('remote', 'get-url', '--push', '--all', 'origin')).trim();
    const fetchUrl = (await git('remote', 'get-url', '--all', 'origin')).trim();
    if (!github.test(remote) || fetchUrl !== remote) throw new Error('Configure a single matching GitHub origin URL for fetching and pushing.');
    const head = (await git('rev-parse', 'HEAD')).trim();
    const upstream = (await git('rev-parse', '--abbrev-ref', '@{upstream}')).trim();
    if (upstream !== 'origin/' + branch) throw new Error('Track the matching branch on GitHub before publishing.');
    const baseline = (await git('rev-parse', '@{upstream}')).trim();
    return { branch, remote, head, baseline };
  }

  async function contentFiles() {
    const status = await git('status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames', '--', 'content/');
    return status.split('\0').filter(Boolean).map(line => ({ status: line.slice(0, 2), file: line.slice(3) }))
      .sort((a, b) => a.file < b.file ? -1 : a.file > b.file ? 1 : 0);
  }

  async function checksum(files) {
    const hash = createHash('sha256');
    const root = path.resolve(project, 'content');
    for (const { file } of files) {
      const full = path.resolve(project, file);
      if (!full.startsWith(root + path.sep)) throw new Error('Invalid content path.');
      hash.update(JSON.stringify(file));
      try {
        const stat = await lstat(full);
        const resolved = await realpath(full);
        if (!stat.isFile() || !resolved.startsWith(await realpath(root) + path.sep)) throw new Error('Content must consist of regular local files.');
        const input = await readFile(full);
        await checkPublicPhoto(file, input);
        hash.update(createHash('sha256').update(input).digest());
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        hash.update('deleted');
      }
    }
    return hash.digest('hex');
  }

  async function review() {
    const state = await setup();
    const staged = await git('diff', '--cached', '--name-only');
    if (staged) throw new Error('Clear or commit existing staged changes before opening a publish review.');
    const files = await contentFiles();
    let pending = false;
    if (state.head !== state.baseline) {
      // Permit retries after a failed push only when the sole outgoing commit came from this manager.
      const record = (await git('show', '-s', '--format=%P%n%B', state.head)).trim().split('\n');
      if (record[0] !== state.baseline || !record.includes('Visual-Archive-Publish: yes') || files.length) {
        throw new Error('Resolve outgoing or incoming Git commits before opening a publish review.');
      }
      const names = (await git('diff', '--name-only', '-z', state.baseline, state.head)).split('\0').filter(Boolean);
      if (!names.length || names.some(name => !name.startsWith('content/'))) throw new Error('The pending commit contains paths outside content/.');
      files.push(...names.map(file => ({ file, status: 'Committed' })));
      pending = true;
    }
    const snapshot = await checksum(files);
    const token = createHash('sha256').update(JSON.stringify({ state, files, snapshot })).digest('hex');
    const metadata = pending
      ? await git('diff', state.baseline, state.head, '--', ':(glob)content/**/*.json')
      : await git('diff', 'HEAD', '--', ':(glob)content/**/*.json');
    return { ...state, files, token, metadata: metadata.slice(0, 30_000), pending, snapshot };
  }

  async function publish(request) {
    const current = await review();
    if (request.confirm !== true || !current.files.length || request.token !== current.token) {
      throw new Error('The review is missing or out of date. Review the current changes first.');
    }
    if (!current.pending) {
      try {
        await git('add', '-A', '--', 'content/');
        const after = await contentFiles();
        if (after.map(f => f.file).join('\0') !== current.files.map(f => f.file).join('\0')
          || await checksum(after) !== current.snapshot) throw new Error('The files changed during publishing.');
        await git('commit', '--only', '-m', 'Update visual archive', '-m', 'Visual-Archive-Publish: yes', '--', 'content/');
      } catch (error) {
        await git('restore', '--staged', '--', 'content/').catch(() => {});
        throw new Error(error.stderr?.trim() || error.message);
      }
    }
    const head = (await git('rev-parse', 'HEAD')).trim();
    try { await git('push', 'origin', head + ':refs/heads/' + current.branch); }
    catch (error) { throw new Error('The commit is local. Check origin access or branch status, then open a fresh review to retry. ' + (error.stderr?.trim() || '')); }
    return { head, branch: current.branch };
  }

  return { review, publish };
}
