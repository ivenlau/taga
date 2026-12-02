import { DaemonLease, DaemonPaths, stopRequested, writeDaemonHealth, type WebHealth } from '../../../apps/daemon/src/lifecycle.js';
import { startWebServer, type WebServerOptions } from './server.js';

export interface ManagedWebOptions extends WebServerOptions {
  readonly host?: string;
  readonly port: number;
}

export interface ManagedWebHandle {
  readonly url: string;
  /** Resolves once the server has shut down (stop file, SIGINT, or SIGTERM). */
  readonly done: Promise<void>;
}

/**
 * Runs the web workbench as a managed background service: takes the `web` lease,
 * publishes health (with the bound url) under `<brain>/.taga`, and exits gracefully
 * when `<brain>/.taga/web.stop` appears or the process receives SIGINT/SIGTERM.
 */
export async function runManagedWeb(options: ManagedWebOptions): Promise<ManagedWebHandle> {
  const paths = new DaemonPaths(options.brainPath, 'web');
  const lease = await DaemonLease.acquire(options.brainPath, () => new Date(), undefined, 'web');
  const startedAt = lease.lock.startedAt;
  const now = (): string => new Date().toISOString();
  await writeDaemonHealth(paths.healthPath, { schemaVersion: 1, pid: process.pid, status: 'starting', startedAt, updatedAt: now() });
  let server: Awaited<ReturnType<typeof startWebServer>>;
  try {
    server = await startWebServer(options);
  } catch (error) {
    await lease.release();
    throw error;
  }
  const health: WebHealth = {
    schemaVersion: 1,
    pid: process.pid,
    status: 'running',
    startedAt,
    updatedAt: now(),
    url: server.url,
    port: Number(new URL(server.url).port),
  };
  await writeDaemonHealth(paths.healthPath, health);
  let resolveDone!: () => void;
  const done = new Promise<void>((resolve) => { resolveDone = resolve; });
  let stopping = false;
  const shutdown = async (): Promise<void> => {
    if (stopping) return;
    stopping = true;
    clearInterval(poll);
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
    await writeDaemonHealth(paths.healthPath, { ...health, status: 'stopping', updatedAt: now() });
    await new Promise<void>((closed) => server.server.close(() => closed()));
    await lease.release();
    resolveDone();
  };
  const poll = setInterval(() => {
    void stopRequested(paths.stopPath).then((stop) => { if (stop) void shutdown(); }).catch(() => undefined);
  }, 500);
  const onSignal = (): void => { void shutdown(); };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  return { url: server.url, done };
}
