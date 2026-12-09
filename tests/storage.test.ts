import { describe, expect, it } from 'vitest';
import { SqliteAuditLog } from '../packages/application/src/index.js';
import { DatabaseStore } from '../packages/storage/src/index.js';
import { createTemporaryDirectory } from '../packages/testkit/src/index.js';

describe('DatabaseStore', () => {
  it('aggregates recall counts per memory from the audit trail', async () => {
    const fixture = await createTemporaryDirectory();
    const database = new DatabaseStore(`${fixture.path}/taga.db`);
    const audit = new SqliteAuditLog(database);
    const event = (memoryId: string) => ({
      eventType: 'memory.recalled',
      actor: 'agent' as const,
      subjectType: 'memory',
      subjectId: memoryId,
      occurredAt: '2026-11-28T00:00:00.000Z',
      reason: 'memory_search via MCP',
      payload: {},
    });
    await audit.append(event('mem-x'));
    await audit.append(event('mem-x'));
    await audit.append(event('mem-y'));
    await audit.append({ ...event('mem-z'), eventType: 'memory.opened' });

    const counts = database.recallCounts();
    expect(counts.get('mem-x')).toBe(2);
    expect(counts.get('mem-y')).toBe(1);
    expect(counts.has('mem-z')).toBe(false);
    database.close();
    await fixture.cleanup();
  });

  it('filters and pages audit events and jobs in SQL', async () => {
    const fixture = await createTemporaryDirectory();
    const database = new DatabaseStore(`${fixture.path}/taga.db`);
    const audit = new SqliteAuditLog(database);
    const event = (memoryId: string, eventType: string, occurredAt: string) => ({
      eventType,
      actor: 'agent' as const,
      subjectType: 'memory',
      subjectId: memoryId,
      occurredAt,
      reason: 'test',
      payload: {},
    });
    await audit.append(event('mem-a', 'memory.created', '2026-12-01T00:00:00.000Z'));
    await audit.append(event('mem-a', 'memory.recalled', '2026-12-02T00:00:00.000Z'));
    await audit.append(event('mem-b', 'memory.created', '2026-12-03T00:00:00.000Z'));

    expect(database.countAuditEvents()).toBe(3);
    expect(database.countAuditEvents({ subjectId: 'mem-a' })).toBe(2);
    expect(database.countAuditEvents({ eventType: 'memory.created' })).toBe(2);
    expect(database.countAuditEvents({ since: '2026-12-02T00:00:00.000Z' })).toBe(2);
    const page = database.listAuditEvents({ subjectId: 'mem-a', order: 'desc', limit: 1 });
    expect(page).toHaveLength(1);
    expect(page[0]?.eventType).toBe('memory.recalled');

    database.enqueueJob({ id: 'job-a', kind: 'demo', payload: '{}' });
    database.enqueueJob({ id: 'job-b', kind: 'demo', payload: '{}' });
    database.enqueueJob({ id: 'job-c', kind: 'other', payload: '{}' });
    expect(database.countJobs({ kind: 'demo' })).toBe(2);
    expect(database.listJobs({ kind: 'demo', order: 'newest', limit: 1 })).toHaveLength(1);
    expect(database.jobStatusCounts()).toMatchObject({ queued: 3 });
    expect(database.countMemories()).toBe(0);
    database.close();
    await fixture.cleanup();
  });

  it('adopts a stored project when the remote form changes and returns the stable id', async () => {
    const fixture = await createTemporaryDirectory();
    const database = new DatabaseStore(`${fixture.path}/taga.db`);
    const first = database.saveProjectContext({ id: 'project-legacy', root: '/repo', name: 'repo', source: 'git-origin', canonicalKey: 'https://github.com/example/repo', gitRemote: 'https://github.com/example/repo.git' });
    expect(first).toBe('project-legacy');

    // Same repository, origin switched to scp form with a freshly derived id: the stored
    // project is adopted so memories keep their binding, and the row carries the new key.
    const switched = database.saveProjectContext({ id: 'project-fresh', root: '/repo', name: 'repo', source: 'git-origin', canonicalKey: 'git@github.com:example/repo', gitRemote: 'git@github.com:example/repo.git' });
    expect(switched).toBe('project-legacy');
    const projects = database.listProjectContexts();
    expect(projects).toHaveLength(1);
    expect(projects[0]?.id).toBe('project-legacy');
    expect(projects[0]?.canonicalKey).toBe('git@github.com:example/repo');
    database.close();
    await fixture.cleanup();
  });

  it('runs migrations idempotently and reports healthy integrity', async () => {
    const fixture = await createTemporaryDirectory();
    const databasePath = `${fixture.path}/taga.db`;
    const first = new DatabaseStore(databasePath);
    first.upsertMetadata('brain.version', '1');
    first.close();

    const second = new DatabaseStore(databasePath);
    expect(second.getMetadata('brain.version')).toBe('1');
    expect(second.integrityCheck()).toMatchObject({ ok: true, schemaVersion: 5 });
    second.close();
    await fixture.cleanup();
  });

  it('rolls back metadata writes when a transaction fails', async () => {
    const fixture = await createTemporaryDirectory();
    const store = new DatabaseStore(`${fixture.path}/taga.db`);

    expect(() =>
      store.transaction(() => {
        store.upsertMetadata('rollback', 'value');
        throw new Error('abort');
      }),
    ).toThrow('abort');
    expect(store.getMetadata('rollback')).toBeNull();

    store.close();
    await fixture.cleanup();
  });

  it('leases a job once and requires the owner to complete it', async () => {
    const fixture = await createTemporaryDirectory();
    const store = new DatabaseStore(`${fixture.path}/taga.db`);
    store.enqueueJob({ id: 'job-1', kind: 'reindex', payload: '{}' });

    const claimed = store.acquireJob('job-1', 'worker-a', 30_000);
    expect(claimed?.status).toBe('running');
    expect(store.acquireJob('job-1', 'worker-b', 30_000)).toBeNull();
    expect(() => store.completeJob('job-1', 'worker-b')).toThrow();
    store.completeJob('job-1', 'worker-a');
    expect(store.getJob('job-1')?.status).toBe('succeeded');

    store.close();
    await fixture.cleanup();
  });

  it('persists source cursors in the local database', async () => {
    const fixture = await createTemporaryDirectory();
    const path = `${fixture.path}/taga.db`;
    const first = new DatabaseStore(path);
    first.saveCursor('pi-session', 42, 'v1');
    first.close();
    const second = new DatabaseStore(path);
    expect(second.getCursor('pi-session')).toMatchObject({ offset: 42, sourceVersion: 'v1' });
    second.close();
    await fixture.cleanup();
  });
});
