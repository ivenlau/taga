import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runCli } from '../apps/cli/src/index.js';
import { DaemonLease, webStatus } from '../apps/daemon/src/index.js';
import { runManagedWeb } from '../apps/web/src/managed.js';
import { createTemporaryDirectory } from '../packages/testkit/src/index.js';

function streams(): { stdout: { value: string; write(chunk: string): void }; stderr: { value: string; write(chunk: string): void } } {
  const stdout = { value: '', write(chunk: string): void { stdout.value += chunk; } };
  const stderr = { value: '', write(chunk: string): void { stderr.value += chunk; } };
  return { stdout, stderr };
}

/** Minimal stand-in for the web entry: honors the web.lock / web-health.json / web.stop protocol. */
const FAKE_WEB_ENTRY = `
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const brain = process.argv.find((arg) => arg.startsWith('--brain=')).slice('--brain='.length);
const port = Number(process.argv.find((arg) => arg.startsWith('--port=')).slice('--port='.length));
const dir = join(brain, '.taga');
mkdirSync(dir, { recursive: true });
const startedAt = new Date().toISOString();
const lockPath = join(dir, 'web.lock');
const stopPath = join(dir, 'web.stop');
writeFileSync(lockPath, JSON.stringify({ schemaVersion: 1, pid: process.pid, startedAt }));
writeFileSync(join(dir, 'web-health.json'), JSON.stringify({ schemaVersion: 1, pid: process.pid, status: 'running', startedAt, updatedAt: startedAt, url: 'http://127.0.0.1:' + port, port }));
const timer = setInterval(() => {
  if (existsSync(stopPath)) {
    clearInterval(timer);
    rmSync(lockPath, { force: true });
    rmSync(stopPath, { force: true });
    process.exit(0);
  }
}, 100);
`;

describe('web lifecycle', () => {
  it('runs managed web, reports health with the bound url, and stops via the stop file', async () => {
    const fixture = await createTemporaryDirectory();
    const brainPath = join(fixture.path, 'brain');
    const handle = await runManagedWeb({ brainPath, port: 0 });
    const running = await webStatus(brainPath);
    expect(running.running).toBe(true);
    expect(running.stale).toBe(false);
    expect(running.health?.status).toBe('running');
    expect(running.health?.url).toBe(handle.url);
    expect(running.health?.port).toBe(Number(new URL(handle.url).port));
    await expect(DaemonLease.acquire(brainPath, undefined, undefined, 'web')).rejects.toThrow('already running');
    await writeFile(join(brainPath, '.taga', 'web.stop'), `${new Date().toISOString()}\n`, 'utf8');
    await handle.done;
    const stopped = await webStatus(brainPath);
    expect(stopped.running).toBe(false);
    await fixture.cleanup();
  });

  it('reports a stale lock for a dead pid and recovers on the next start', async () => {
    const fixture = await createTemporaryDirectory();
    const brainPath = join(fixture.path, 'brain');
    const handle = await runManagedWeb({ brainPath, port: 0 });
    await writeFile(join(brainPath, '.taga', 'web.stop'), `${new Date().toISOString()}\n`, 'utf8');
    await handle.done;
    await writeFile(join(brainPath, '.taga', 'web.lock'), JSON.stringify({ schemaVersion: 1, pid: 99_999_999, startedAt: '2026-12-02T00:00:00.000Z' }), 'utf8');
    expect((await webStatus(brainPath)).stale).toBe(true);
    const restarted = await runManagedWeb({ brainPath, port: 0 });
    expect((await webStatus(brainPath)).running).toBe(true);
    await writeFile(join(brainPath, '.taga', 'web.stop'), `${new Date().toISOString()}\n`, 'utf8');
    await restarted.done;
    await fixture.cleanup();
  });

  it('starts, inspects, and stops a detached web process through the CLI', async () => {
    const fixture = await createTemporaryDirectory();
    const brainPath = join(fixture.path, 'brain');
    const entryPath = join(fixture.path, 'fake-web-entry.mjs');
    await writeFile(entryPath, FAKE_WEB_ENTRY, 'utf8');
    const started = streams();
    expect(await runCli(['web', 'start', '--json', `--brain=${brainPath}`, `--entry=${entryPath}`, '--port=7599'], { cwd: fixture.path, streams: started })).toBe(0);
    const startData = (JSON.parse(started.stdout.value) as { code: string; data: { health?: { url?: string } } });
    expect(startData.code).toBe('WEB_STARTED');
    expect(startData.data.health?.url).toBe('http://127.0.0.1:7599');
    const again = streams();
    expect(await runCli(['web', 'start', '--json', `--brain=${brainPath}`, `--entry=${entryPath}`, '--port=7599'], { cwd: fixture.path, streams: again })).toBe(0);
    expect((JSON.parse(again.stdout.value) as { data: { running: boolean } }).data.running).toBe(true);
    const shown = streams();
    expect(await runCli(['web', 'status', '--json', `--brain=${brainPath}`], { cwd: fixture.path, streams: shown })).toBe(0);
    const status = (JSON.parse(shown.stdout.value) as { code: string; data: { running: boolean; health?: { url?: string } } });
    expect(status.code).toBe('WEB_RUNNING');
    expect(status.data.health?.url).toBe('http://127.0.0.1:7599');
    const stopped = streams();
    expect(await runCli(['web', 'stop', '--json', `--brain=${brainPath}`], { cwd: fixture.path, streams: stopped })).toBe(0);
    expect((JSON.parse(stopped.stdout.value) as { code: string }).code).toBe('WEB_STOPPED');
    const after = streams();
    expect(await runCli(['web', 'status', '--json', `--brain=${brainPath}`], { cwd: fixture.path, streams: after })).toBe(0);
    expect((JSON.parse(after.stdout.value) as { code: string }).code).toBe('WEB_STOPPED');
    await fixture.cleanup();
  });

  it('rejects unknown web subcommands and invalid ports', async () => {
    const fixture = await createTemporaryDirectory();
    const bad = streams();
    expect(await runCli(['web', 'wat', '--json', `--brain=${join(fixture.path, 'brain')}`], { cwd: fixture.path, streams: bad })).toBe(1);
    expect((JSON.parse(bad.stdout.value) as { code: string }).code).toBe('INVALID_INPUT');
    const badPort = streams();
    expect(await runCli(['web', 'status', '--json', '--port=abc', `--brain=${join(fixture.path, 'brain')}`], { cwd: fixture.path, streams: badPort })).toBe(1);
    expect((JSON.parse(badPort.stdout.value) as { code: string }).code).toBe('INVALID_INPUT');
    await fixture.cleanup();
  });
});
