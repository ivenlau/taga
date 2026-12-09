import { mkdir, open, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { NodeProcessController, type ProcessController } from '../../../packages/platform/src/index.js';
import { atomicWrite } from '../../../packages/storage/src/index.js';

const defaultProcessController = new NodeProcessController();

/** Managed background services that share the lock/health/stop-file runtime under `<brain>/.taga`. */
export type ManagedService = 'daemon' | 'web';

export interface DaemonLock {
  readonly schemaVersion: 1;
  readonly pid: number;
  readonly startedAt: string;
}

export interface ManagedHealth {
  readonly schemaVersion: 1;
  readonly pid: number;
  readonly status: 'starting' | 'running' | 'stopping';
  readonly startedAt: string;
  readonly updatedAt: string;
}

export interface DaemonHealth extends ManagedHealth {
  readonly jobs: {
    readonly processed: number;
    readonly succeeded: number;
    readonly failed: number;
    readonly lastError?: string;
  };
  readonly watchers: {
    readonly runs: number;
    readonly failures: number;
    readonly lastError?: string;
  };
}

export interface WebHealth extends ManagedHealth {
  readonly url: string;
  readonly port: number;
}

export interface ManagedStatus {
  readonly running: boolean;
  readonly stale: boolean;
  readonly pid?: number;
  readonly lockPath: string;
  readonly healthPath: string;
}

export interface DaemonStatus extends ManagedStatus {
  readonly health?: DaemonHealth;
}

export interface WebStatus extends ManagedStatus {
  readonly health?: WebHealth;
}

export class DaemonPaths {
  readonly runtimeDirectory: string;
  readonly lockPath: string;
  readonly healthPath: string;
  readonly stopPath: string;

  constructor(readonly brainPath: string, readonly service: ManagedService = 'daemon') {
    this.runtimeDirectory = join(brainPath, '.taga');
    this.lockPath = join(this.runtimeDirectory, `${service}.lock`);
    this.healthPath = join(this.runtimeDirectory, `${service}-health.json`);
    this.stopPath = join(this.runtimeDirectory, `${service}.stop`);
  }
}

export class DaemonLease {
  private released = false;

  private constructor(
    readonly paths: DaemonPaths,
    readonly lock: DaemonLock,
  ) {}

  static async acquire(brainPath: string, clock: () => Date = () => new Date(), processController: ProcessController = defaultProcessController, service: ManagedService = 'daemon'): Promise<DaemonLease> {
    const paths = new DaemonPaths(brainPath, service);
    await mkdir(paths.runtimeDirectory, { recursive: true });
    await rm(paths.stopPath, { force: true });
    for (let attempt = 0; attempt < 2; attempt += 1) {
      let handle: Awaited<ReturnType<typeof open>> | undefined;
      try {
        handle = await open(paths.lockPath, 'wx');
        const lock: DaemonLock = { schemaVersion: 1, pid: process.pid, startedAt: clock().toISOString() };
        await handle.writeFile(JSON.stringify(lock), 'utf8');
        await handle.sync();
        await handle.close();
        return new DaemonLease(paths, lock);
      } catch (error) {
        await handle?.close().catch(() => undefined);
        if (!hasCode(error, 'EEXIST')) throw error;
        const existing = await readJson<DaemonLock>(paths.lockPath);
        if (existing !== null && processController.exists(existing.pid)) throw new Error(`daemon already running with pid ${existing.pid}`);
        await rm(paths.lockPath, { force: true });
      }
    }
    throw new Error('daemon lock could not be acquired');
  }

  async release(): Promise<void> {
    if (this.released) return;
    this.released = true;
    const current = await readJson<DaemonLock>(this.paths.lockPath);
    if (current?.pid === this.lock.pid) await rm(this.paths.lockPath, { force: true });
    await rm(this.paths.stopPath, { force: true });
  }
}

export async function daemonStatus(brainPath: string, processController: ProcessController = defaultProcessController): Promise<DaemonStatus> {
  // The daemon writes its heartbeat every loop tick; a minute of silence means it is wedged.
  return serviceStatus<DaemonHealth>(new DaemonPaths(brainPath), processController, 60_000);
}

export async function webStatus(brainPath: string, processController: ProcessController = defaultProcessController): Promise<WebStatus> {
  return serviceStatus<WebHealth>(new DaemonPaths(brainPath, 'web'), processController);
}

async function serviceStatus<H extends ManagedHealth>(paths: DaemonPaths, processController: ProcessController, staleAfterMs?: number): Promise<ManagedStatus & { readonly health?: H }> {
  const lock = await readJson<DaemonLock>(paths.lockPath);
  const health = await readJson<H>(paths.healthPath);
  const alive = lock !== null && processController.exists(lock.pid);
  // A live pid can still be wedged (stuck in a native call with the job loop frozen).
  // Services that write periodic health are considered wedged when the heartbeat goes stale.
  const wedged = alive
    && staleAfterMs !== undefined
    && health !== null
    && health.pid === lock?.pid
    && Date.parse(health.updatedAt) < Date.now() - staleAfterMs;
  const running = alive && !wedged;
  return {
    running,
    stale: lock !== null && !running,
    ...(lock === null ? {} : { pid: lock.pid }),
    lockPath: paths.lockPath,
    healthPath: paths.healthPath,
    ...(health === null ? {} : { health }),
  };
}

/** Force-terminate and clean the lock of a wedged/stale instance so a fresh one can start. */
async function clearStaleInstance<H extends ManagedHealth>(current: ManagedStatus & { readonly health?: H }, paths: DaemonPaths, processController: ProcessController): Promise<void> {
  if (!current.stale) return;
  if (current.pid !== undefined) {
    try {
      processController.terminate(current.pid);
    } catch {
      // already gone
    }
    const deadline = Date.now() + 2000;
    while (Date.now() < deadline && processController.exists(current.pid)) {
      await delay(50);
    }
  }
  await rm(paths.lockPath, { force: true });
}

export async function startDaemonProcess(
  brainPath: string,
  entryPath: string,
  env: NodeJS.ProcessEnv = process.env,
  timeoutMs = 5000,
  processController: ProcessController = defaultProcessController,
): Promise<DaemonStatus> {
  return startManagedProcess<DaemonHealth>(new DaemonPaths(brainPath), [entryPath, `--brain=${brainPath}`], env, timeoutMs, processController);
}

export async function startWebProcess(
  brainPath: string,
  entryPath: string,
  extraArgs: readonly string[] = [],
  env: NodeJS.ProcessEnv = process.env,
  timeoutMs = 5000,
  processController: ProcessController = defaultProcessController,
): Promise<WebStatus> {
  return startManagedProcess<WebHealth>(new DaemonPaths(brainPath, 'web'), [entryPath, `--brain=${brainPath}`, ...extraArgs], env, timeoutMs, processController);
}

async function startManagedProcess<H extends ManagedHealth>(
  paths: DaemonPaths,
  spawnArgs: readonly string[],
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
  processController: ProcessController,
): Promise<ManagedStatus & { readonly health?: H }> {
  const current = await serviceStatus<H>(paths, processController, paths.service === 'daemon' ? 60_000 : undefined);
  if (current.running) return current;
  await clearStaleInstance(current, paths, processController);
  const childEnv = { ...env };
  delete childEnv.CODEX_DAEMON_SHUTDOWN_SOCKET;
  delete childEnv.CODEX_TOOL_CALL_ID;
  processController.spawnDetached(process.execPath, spawnArgs, childEnv);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const status = await serviceStatus<H>(paths, processController);
    if (status.running && status.health?.status === 'running' && status.health.pid === status.pid) return status;
    await delay(50);
  }
  throw new Error(`${paths.service} did not become ready before timeout`);
}

export async function stopDaemon(brainPath: string, timeoutMs = 5000, processController: ProcessController = defaultProcessController): Promise<DaemonStatus> {
  return stopManagedProcess<DaemonHealth>(new DaemonPaths(brainPath), timeoutMs, processController);
}

export async function stopWebProcess(brainPath: string, timeoutMs = 5000, processController: ProcessController = defaultProcessController): Promise<WebStatus> {
  return stopManagedProcess<WebHealth>(new DaemonPaths(brainPath, 'web'), timeoutMs, processController);
}

async function stopManagedProcess<H extends ManagedHealth>(paths: DaemonPaths, timeoutMs: number, processController: ProcessController): Promise<ManagedStatus & { readonly health?: H }> {
  const current = await serviceStatus<H>(paths, processController, paths.service === 'daemon' ? 60_000 : undefined);
  if (!current.running) {
    await clearStaleInstance(current, paths, processController);
    return serviceStatus<H>(paths, processController, paths.service === 'daemon' ? 60_000 : undefined);
  }
  await atomicWrite(paths.stopPath, `${new Date().toISOString()}\n`);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const status = await serviceStatus<H>(paths, processController);
    if (!status.running) return status;
    await delay(50);
  }
  if (current.pid !== undefined) {
    try {
      processController.terminate(current.pid);
    } catch {
      return serviceStatus<H>(paths, processController);
    }
  }
  const killDeadline = Date.now() + 1000;
  while (Date.now() < killDeadline) {
    const status = await serviceStatus<H>(paths, processController);
    if (!status.running) return status;
    await delay(50);
  }
  return serviceStatus<H>(paths, processController);
}

export async function writeDaemonHealth(path: string, health: ManagedHealth): Promise<void> {
  try {
    await atomicWrite(path, `${JSON.stringify(health)}\n`);
  } catch {
    // health telemetry must never crash the daemon; Windows renames can transiently fail
  }
}

export async function stopRequested(path: string): Promise<boolean> {
  try {
    await readFile(path, 'utf8');
    return true;
  } catch (error) {
    if (hasCode(error, 'ENOENT')) return false;
    throw error;
  }
}

async function readJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T;
  } catch (error) {
    if (hasCode(error, 'ENOENT') || error instanceof SyntaxError) return null;
    throw error;
  }
}

function hasCode(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === code;
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
