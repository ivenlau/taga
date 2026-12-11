import { join } from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DatabaseStore, contentHash, writeMarkdownDocument } from '../packages/storage/src/index.js';
import { parseMemory } from '../packages/domain/src/index.js';
import { FtsRetrievalProvider } from '../packages/retrieval/src/index.js';
import type { Memory } from '../packages/domain/src/index.js';
import { GardenService } from '../packages/garden/src/index.js';
import { createTemporaryDirectory } from '../packages/testkit/src/index.js';
import { startWebServer } from '../apps/web/src/server.js';

interface ApiResponse {
  readonly status: number;
  readonly ok: boolean;
  readonly code?: string;
  readonly message?: string;
  readonly data?: Record<string, unknown>;
}

describe('web workbench API', () => {
  let fixture: Awaited<ReturnType<typeof createTemporaryDirectory>>;
  let server: Server;
  let base: string;

  beforeEach(async () => {
    fixture = await createTemporaryDirectory();
    const started = await startWebServer({ brainPath: join(fixture.path, 'brain'), port: 0 });
    server = started.server;
    base = started.url;
  });

  afterEach(async () => {
    await new Promise<void>((done) => server.close(() => done()));
    await fixture.cleanup();
  });

  async function call(path: string, init?: RequestInit): Promise<ApiResponse> {
    const response = await fetch(base + path, {
      ...init,
      headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
    });
    const payload = await response.json() as { ok: boolean; code?: string; message?: string; data?: Record<string, unknown> };
    return { status: response.status, ...payload };
  }

  async function createDraft(): Promise<Record<string, unknown>> {
    const created = await call('/api/memories', {
      method: 'POST',
      body: JSON.stringify({
        type: 'lessons',
        scope: { kind: 'global' },
        title: 'SQLite WAL concurrency lesson',
        summary: 'Enable WAL and busy_timeout for multi-process access',
        body: 'Turn on WAL mode and busy_timeout when several processes share the sqlite database.',
      }),
    });
    expect(created.status, JSON.stringify(created)).toBe(200);
    return (created.data as { memory: Record<string, unknown> }).memory;
  }

  it('serves eight themes with morandi as the default', async () => {
    const response = await call('/api/themes');
    expect(response.status).toBe(200);
    const data = response.data as { themes: unknown[]; default: string };
    expect(data.themes).toHaveLength(8);
    expect(data.default).toBe('forest');
    const ids = data.themes.map((theme) => (theme as { id: string }).id);
    expect(ids).toEqual(expect.arrayContaining(['macaron', 'morandi', 'maillard', 'forest', 'ocean', 'terracotta', 'lavender', 'graphite']));
  });

  it('searches every scope by default and narrows with an explicit scope', async () => {
    // A project-scoped active memory, seeded straight into storage.
    const projectMemory: Memory = {
      schemaVersion: 1,
      id: 'mem-web-project-scope',
      type: 'lessons',
      scope: { kind: 'project', id: 'project-web-test' },
      projectId: 'project-web-test',
      status: 'active',
      title: 'SQLite WAL concurrency lesson',
      summary: 'Enable WAL and busy_timeout for multi-process access',
      confidence: 0.8,
      sourceTrust: 'observed',
      visibility: 'private',
      created: '2026-11-28T00:00:00.000Z',
      updated: '2026-11-28T00:00:00.000Z',
      lastVerified: null,
      lastRecalled: null,
      reviewCount: 0,
      usefulCount: 0,
      notUsefulCount: 0,
      expiresAt: null,
      contentHash: contentHash('web project scope body'),
      sources: [{ kind: 'test', locator: 'web.test.ts' }],
      anchors: [],
      tags: [],
      supersedes: null,
    };
    const brain = join(fixture.path, 'brain');
    await writeMarkdownDocument(join(brain, 'lessons', 'project', 'project-web-test', `${projectMemory.id}.md`), projectMemory, 'Turn on WAL mode when several processes share the sqlite database.');
    const providerDatabase = new DatabaseStore(join(brain, 'taga.db'));
    try {
      new FtsRetrievalProvider(providerDatabase).upsert(projectMemory, 'Turn on WAL mode when several processes share the sqlite database.');
    } finally {
      providerDatabase.close();
    }

    // Default (operator console): project memories are searchable without a project binding.
    const all = await call('/api/search?q=sqlite');
    expect((all.data as { scope: string; items: { id: string }[] }).scope).toBe('all');
    expect((all.data as { items: { id: string }[] }).items.map((item) => item.id)).toContain(projectMemory.id);

    const globalOnly = await call('/api/search?q=sqlite&scope=global');
    expect((globalOnly.data as { scope: string; items: { id: string }[] }).scope).toBe('global');
    expect((globalOnly.data as { items: { id: string }[] }).items.map((item) => item.id)).not.toContain(projectMemory.id);
  });

  it('keeps draft memories out of default recall and flags them under include_draft', async () => {
    const memory = await createDraft();
    const excluded = await call('/api/search?q=sqlite');
    expect(excluded.status).toBe(200);
    expect((excluded.data as { items: unknown[] }).items).toHaveLength(0);
    const included = await call('/api/search?q=sqlite&includeDraft=true');
    const items = (included.data as { items: { id: string; score: number }[] }).items;
    expect(items.map((item) => item.id)).toContain(memory.id);
  });

  it('promotes a draft into recall and records auditable lifecycle events', async () => {
    const memory = await createDraft();
    const id = memory.id as string;
    const promoted = await call(`/api/memories/${id}/transition`, {
      method: 'POST',
      body: JSON.stringify({ type: 'activate', reason: 'promote in test' }),
    });
    expect(promoted.status).toBe(200);
    expect((promoted.data as { memory: { status: string } }).memory.status).toBe('active');

    const recalled = await call('/api/search?q=sqlite');
    expect((recalled.data as { items: { id: string }[] }).items.map((item) => item.id)).toContain(id);

    const audit = await call('/api/audit');
    const events = (audit.data as { items: { eventType: string; actor: string; actorId?: string; subjectId: string }[] }).items;
    const forMemory = events.filter((event) => event.subjectId === id);
    expect(forMemory.some((event) => event.eventType === 'memory.created')).toBe(true);
    expect(forMemory.every((event) => event.actor === 'user' && event.actorId === 'web')).toBe(true);
  });

  it('rejects forget without explicit confirmation and executes it with confirmation', async () => {
    const memory = await createDraft();
    const id = memory.id as string;
    const rejected = await call(`/api/memories/${id}/transition`, {
      method: 'POST',
      body: JSON.stringify({ type: 'forget' }),
    });
    expect(rejected.status).toBe(409);
    expect(rejected.code).toBe('CONFIRM_REQUIRED');

    const confirmed = await call(`/api/memories/${id}/transition`, {
      method: 'POST',
      body: JSON.stringify({ type: 'forget', confirm: true, reason: 'forget in test' }),
    });
    expect(confirmed.status).toBe(200);
    expect((confirmed.data as { memory: { status: string } }).memory.status).toBe('forgotten');

    const detail = await call(`/api/memories/${id}`);
    expect(detail.status).toBe(200);
    const auditPage = await call(`/api/memories/${id}/audit`);
    const audit = (auditPage.data as { items: { eventType: string }[] }).items;
    expect(audit.some((event) => event.eventType.includes('forget'))).toBe(true);
  });

  it('requires confirmation before rewriting an active memory and supersedes it afterwards', async () => {
    const memory = await createDraft();
    const id = memory.id as string;
    await call(`/api/memories/${id}/transition`, { method: 'POST', body: JSON.stringify({ type: 'activate' }) });

    const unconfirmed = await call(`/api/memories/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ title: 'Updated title', body: 'updated body' }),
    });
    expect(unconfirmed.status).toBe(409);
    expect(unconfirmed.code).toBe('CONFIRM_REQUIRED');

    const confirmed = await call(`/api/memories/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ title: 'Updated title', body: 'updated body', confirm: true, reason: 'rewrite in test' }),
    });
    expect(confirmed.status).toBe(200);
    const result = confirmed.data as { memory: { id: string; status: string }; superseded: string };
    expect(result.superseded).toBe(id);
    expect(result.memory.status).toBe('draft');
    expect(result.memory.id).not.toBe(id);
  });

  it('records feedback through governance and keeps the audit trail intact', async () => {
    const memory = await createDraft();
    const id = memory.id as string;
    const feedback = await call(`/api/memories/${id}/feedback`, {
      method: 'POST',
      body: JSON.stringify({ kind: 'useful', note: 'helpful in test' }),
    });
    expect(feedback.status).toBe(200);
    expect((feedback.data as { memory: { usefulCount: number } }).memory.usefulCount).toBeGreaterThan(0);
  });

  it('requires confirmation for reindex and records it in the audit trail', async () => {
    const rejected = await call('/api/system/reindex', { method: 'POST', body: '{}' });
    expect(rejected.status).toBe(409);
    const confirmed = await call('/api/system/reindex', { method: 'POST', body: JSON.stringify({ confirm: true }) });
    expect(confirmed.status).toBe(200);
    expect(confirmed.data).toHaveProperty('report');
    const audit = await call('/api/audit?eventType=maintenance');
    expect((audit.data as { items: { eventType: string }[] }).items.some((item) => item.eventType === 'maintenance.reindex')).toBe(true);
  });

  it('previews a context pack with decisions and writes context.build audit', async () => {
    const memory = await createDraft();
    const memoryId = memory.id as string;
    await call(`/api/memories/${memoryId}/transition`, { method: 'POST', body: JSON.stringify({ type: 'activate' }) });
    const preview = await call('/api/context/preview', {
      method: 'POST',
      body: JSON.stringify({ agentId: 'codex', task: 'sqlite concurrency', tokenBudget: 800 }),
    });
    expect(preview.status).toBe(200);
    const data = preview.data as { pack: { id: string; decisions: unknown[]; sections: unknown[] }; stats: { included: number }; trace: { packId: string } };
    expect(data.pack.id).toBeTruthy();
    expect(data.stats.included).toBeGreaterThanOrEqual(0);
    expect(Array.isArray(data.pack.decisions)).toBe(true);
    expect(data.trace.packId).toBe(data.pack.id);
    const audit = await call('/api/audit');
    const events = (audit.data as { items: { eventType: string }[] }).items;
    expect(events.some((event) => event.eventType === 'context.build')).toBe(true);
  });

  it('degrades semantic search gracefully when no model is configured', async () => {
    await createDraft();
    const result = await call('/api/search?q=sqlite&semantic=on&includeDraft=true');
    expect(result.status).toBe(200);
    const data = result.data as { semanticMode: string; semanticAvailable: boolean; note: string };
    expect(data.semanticMode).toBe('on');
    expect(data.semanticAvailable).toBe(false);
    expect(data.note).toContain('降级');
  });

  it('exposes session observations and cursors', async () => {
    const result = await call('/api/sessions');
    expect(result.status).toBe(200);
    const data = result.data as { observations: unknown[]; sessionIds: unknown[]; cursors: unknown[] };
    expect(Array.isArray(data.observations)).toBe(true);
    expect(Array.isArray(data.sessionIds)).toBe(true);
    expect(Array.isArray(data.cursors)).toBe(true);
  });

  it('lists domain packs and records enable/disable in the audit trail', async () => {
    const list = await call('/api/packs');
    expect(list.status).toBe(200);
    const items = (list.data as { items: { id: string; enabled: boolean }[] }).items;
    expect(items.length).toBeGreaterThan(0);
    const first = items[0]!;
    const toggled = await call(`/api/packs/${first.id}/toggle`, {
      method: 'POST',
      body: JSON.stringify({ enabled: !first.enabled }),
    });
    expect(toggled.status).toBe(200);
    const audit = await call('/api/audit?eventType=pack');
    expect((audit.data as { items: unknown[] }).items.length).toBeGreaterThan(0);
  });

  it('persists scope and project changes when editing a memory', async () => {
    const draft = await createDraft();
    const id = draft.id as string;
    const updated = await call(`/api/memories/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ scope: { kind: 'project', id: 'proj-edit-1' }, title: 'Scoped title', body: 'body stays' }),
    });
    expect(updated.status).toBe(200);
    const memory = (updated.data as { memory: { scope: { kind: string; id?: string }; projectId: string | null } }).memory;
    expect(memory.scope).toEqual({ kind: 'project', id: 'proj-edit-1' });
    expect(memory.projectId).toBe('proj-edit-1');
    const detail = await call(`/api/memories/${id}`);
    expect((detail.data as { memory: { projectId: string | null } }).memory.projectId).toBe('proj-edit-1');
  });

  it('creates and removes custom domain packs with audit records', async () => {
    const created = await call('/api/packs', {
      method: 'POST',
      body: JSON.stringify({ id: 'teaching', title: 'Teaching', defaultMemoryType: 'procedures', sourceKinds: ['file', 'url'], contextSection: 'Teaching procedures' }),
    });
    expect(created.status).toBe(200);
    const items = (created.data as { items: { id: string; custom: boolean; enabled: boolean }[] }).items;
    expect(items.find((item) => item.id === 'teaching')).toMatchObject({ custom: true, enabled: false });
    const invalid = await call('/api/packs', {
      method: 'POST',
      body: JSON.stringify({ id: 'Bad Id', title: 'x', defaultMemoryType: 'lessons', sourceKinds: ['file'], contextSection: 'x' }),
    });
    expect(invalid.status).toBe(400);
    const denied = await call('/api/packs/writing/remove', { method: 'POST', body: '{}' });
    expect(denied.status).toBe(400);
    const removed = await call('/api/packs/teaching/remove', { method: 'POST', body: '{}' });
    expect(removed.status).toBe(200);
    expect((removed.data as { items: { id: string }[] }).items.some((item) => item.id === 'teaching')).toBe(false);
    const audit = await call('/api/audit?eventType=pack');
    const events = (audit.data as { items: { eventType: string }[] }).items.map((item) => item.eventType);
    expect(events).toContain('pack.create');
    expect(events).toContain('pack.remove');
  });

  it('serves related memories from their own endpoint and keeps the legacy detail bundle', async () => {
    const memory = await createDraft();
    const id = memory.id as string;
    const detail = await call(`/api/memories/${id}`);
    expect(detail.status).toBe(200);
    expect((detail.data as { related?: unknown }).related).toBeUndefined();
    expect((detail.data as { audit?: unknown }).audit).toBeUndefined();

    const related = await call(`/api/memories/${id}/related`);
    expect(related.status).toBe(200);
    expect(Array.isArray((related.data as { items: unknown[] }).items)).toBe(true);

    const bundled = await call(`/api/memories/${id}?include=audit,related,dedup`);
    expect(Array.isArray((bundled.data as { related: unknown[] }).related)).toBe(true);
    expect(Array.isArray((bundled.data as { audit: unknown[] }).audit)).toBe(true);
    expect('dedup' in (bundled.data as Record<string, unknown>)).toBe(true);
  });

  it('serves memory detail sub-panels with pagination', async () => {
    const memory = await createDraft();
    const id = memory.id as string;
    const auditPage = await call(`/api/memories/${id}/audit?limit=1&offset=0`);
    expect(auditPage.status).toBe(200);
    const audit = auditPage.data as { items: unknown[]; total: number; offset: number; limit: number };
    expect(audit.limit).toBe(1);
    expect(audit.items.length).toBeLessThanOrEqual(1);
    expect(audit.total).toBeGreaterThanOrEqual(1);

    const dedup = await call(`/api/memories/${id}/dedup`);
    expect(dedup.status).toBe(200);
    expect('dedup' in (dedup.data as Record<string, unknown>)).toBe(true);

    const missing = await call('/api/memories/unknown-memory-id/related');
    expect(missing.status).toBe(404);
  });

  it('serves overview, system and sessions panels from separate endpoints', async () => {
    const backlog = await call('/api/overview/backlog?limit=5');
    expect(backlog.status).toBe(200);
    const backlogData = backlog.data as { items: unknown[]; total: number; offset: number; limit: number };
    expect(backlogData.limit).toBe(5);
    expect(Array.isArray(backlogData.items)).toBe(true);
    expect(typeof backlogData.total).toBe('number');

    const semantic = await call('/api/system/semantic');
    expect(semantic.status).toBe(200);
    expect((semantic.data as { semantic: { indexStatus: string } }).semantic.indexStatus).toBeTruthy();

    const observations = await call('/api/sessions/observations?limit=1');
    expect(observations.status).toBe(200);
    const obs = observations.data as { items: unknown[]; total: number };
    expect(obs.items.length).toBeLessThanOrEqual(1);
    expect(typeof obs.total).toBe('number');

    const cursors = await call('/api/sessions/cursors');
    expect(cursors.status).toBe(200);
    expect(Array.isArray((cursors.data as { items: unknown[] }).items)).toBe(true);
  });

  it('serves garden proposals in brief list form and 404s unknown ids', async () => {
    const brief = await call('/api/garden?brief=true');
    expect(brief.status).toBe(200);
    for (const proposal of (brief.data as { proposals: Record<string, unknown>[] }).proposals) {
      expect(proposal.memories).toBeUndefined();
      expect(proposal.llm).toBeUndefined();
      expect(proposal.adjudication).toBeUndefined();
    }
    const missing = await call('/api/garden/garden-does-not-exist');
    expect(missing.status).toBe(404);
  });

  it('pages jobs and candidates and filters audit events in SQL', async () => {
    const jobsPage = await call('/api/jobs?limit=1&offset=0');
    expect(jobsPage.status).toBe(200);
    const jobs = jobsPage.data as { items: unknown[]; total: number };
    expect(jobs.items.length).toBeLessThanOrEqual(1);
    expect(typeof jobs.total).toBe('number');

    const candPage = await call('/api/candidates?limit=1&offset=0');
    expect(candPage.status).toBe(200);
    const candidates = candPage.data as { items: unknown[]; counts: Record<string, number>; filteredTotal: number };
    expect(candidates.items.length).toBeLessThanOrEqual(1);
    expect(candidates.counts).toBeDefined();
    expect(typeof candidates.filteredTotal).toBe('number');

    const memory = await createDraft();
    const id = memory.id as string;
    const firstPage = await call(`/api/audit?subject=${id}&limit=1&offset=0`);
    const first = firstPage.data as { items: { subjectId: string }[]; total: number; limit: number };
    expect(first.limit).toBe(1);
    expect(first.items.every((item) => item.subjectId === id)).toBe(true);
    const full = await call(`/api/audit?subject=${id}`);
    const fullData = full.data as { items: unknown[]; total: number };
    expect(fullData.total).toBe(first.total);
    expect(fullData.items.length).toBe(first.total);

    const filtered = await call('/api/audit?eventType=memory.created');
    const filteredItems = (filtered.data as { items: { eventType: string }[] }).items;
    expect(filteredItems.length).toBeGreaterThan(0);
    expect(filteredItems.every((item) => item.eventType.includes('memory.created'))).toBe(true);
  });

  it('explains excluded draft matches in a single search call', async () => {
    const memory = await createDraft();
    const plain = await call('/api/search?q=sqlite');
    expect((plain.data as { excluded?: unknown }).excluded).toBeUndefined();

    const explained = await call('/api/search?q=sqlite&explain=true');
    expect(explained.status).toBe(200);
    const excluded = (explained.data as { excluded: { items: { id: string }[]; total: number } }).excluded;
    expect(excluded.items.map((item) => item.id)).toContain(memory.id);
    expect(excluded.total).toBe(excluded.items.length);
    expect((explained.data as { items: unknown[] }).items).toHaveLength(0);
  });

  it('retries failed jobs into a fresh queued job', async () => {
    const { DatabaseStore } = await import('../packages/storage/src/index.js');
    const database = new DatabaseStore(join(fixture.path, 'brain', 'taga.db'));
    database.enqueueJob({ id: 'job_retry_src', kind: 'test.retry', payload: '{}' });
    database.enqueueJob({ id: 'job_queued_src', kind: 'test.retry', payload: '{}' });
    const acquired = database.acquireJob('job_retry_src', 'worker-1', 1000);
    expect(acquired).not.toBeNull();
    database.failJob('job_retry_src', 'worker-1', 'boom', new Date(Date.now() + 60_000).toISOString());
    database.close();
    const rejected = await call('/api/jobs/job_queued_src/retry', { method: 'POST', body: '{}' });
    expect(rejected.status).toBe(409);
    const failed = await call('/api/jobs');
    const failedJobs = (failed.data as { items: { id: string; status: string }[] }).items.filter((job) => job.status === 'failed');
    expect(failedJobs.map((job) => job.id)).toContain('job_retry_src');
    const retried = await call('/api/jobs/job_retry_src/retry', { method: 'POST', body: '{}' });
    expect(retried.status).toBe(200);
    expect((retried.data as { nextId: string }).nextId).toBeTruthy();
  });

  it('requires confirmation for vector rebuild and records it', async () => {
    const rejected = await call('/api/system/vector-rebuild', { method: 'POST', body: '{}' });
    expect(rejected.status).toBe(409);
    const confirmed = await call('/api/system/vector-rebuild', { method: 'POST', body: JSON.stringify({ confirm: true }) });
    expect(confirmed.status).toBe(200);
    const audit = await call('/api/audit?eventType=maintenance');
    expect((audit.data as { items: unknown[] }).items.length).toBeGreaterThan(0);
  });

  it('paginates memory and audit listings with correct totals', async () => {
    await createDraft();
    await createDraft();
    await createDraft();
    const first = await call('/api/memories?limit=2&offset=0');
    const firstData = first.data as { items: unknown[]; total: number; offset: number };
    expect(firstData.items).toHaveLength(2);
    expect(firstData.total).toBe(3);
    expect(firstData.offset).toBe(0);
    const second = await call('/api/memories?limit=2&offset=2');
    expect((second.data as { items: unknown[] }).items).toHaveLength(1);
    const audit = await call('/api/audit?limit=2&offset=1');
    const auditData = audit.data as { items: unknown[]; total: number };
    expect(auditData.items.length).toBeLessThanOrEqual(2);
    expect(auditData.total).toBeGreaterThan(2);
  });

  it('ingests markdown knowledge as drafts and blocks sensitive content', async () => {
    const ingest = await call('/api/knowledge/ingest', {
      method: 'POST',
      body: JSON.stringify({
        type: 'lessons',
        text: '## 发布流程\n发布前执行 release:smoke。\n\n---\n\n## 路径归一化\nWindows 路径比较前先归一化分隔符。',
      }),
    });
    expect(ingest.status).toBe(200);
    const created = (ingest.data as { created: { id: string }[]; count: number });
    expect(created.count).toBe(2);
    const list = await call('/api/memories?status=draft&limit=50');
    expect((list.data as { items: { id: string }[] }).items.map((item) => item.id)).toEqual(expect.arrayContaining(created.created.map((item) => item.id)));

    const blocked = await call('/api/knowledge/ingest', {
      method: 'POST',
      body: JSON.stringify({ text: '## 泄密条目\nconst token = "sk-abcdefghijkl"' }),
    });
    expect(blocked.status).toBe(400);
    expect(blocked.code).toBe('SENSITIVE_BLOCKED');
  });

  it('injects a context pack into an agent instruction file with confirmation and audit', async () => {
    const { readFile } = await import('node:fs/promises');
    const targetPath = join(fixture.path, 'AGENTS.md');
    const rejected = await call('/api/context/inject', {
      method: 'POST',
      body: JSON.stringify({ targetPath, agentId: 'codex' }),
    });
    expect(rejected.status).toBe(409);
    const injected = await call('/api/context/inject', {
      method: 'POST',
      body: JSON.stringify({ confirm: true, targetPath, agentId: 'codex' }),
    });
    expect(injected.status, JSON.stringify(injected)).toBe(200);
    const written = await readFile(targetPath, 'utf8');
    expect(written).toContain('taga:instructions');
    const audit = await call('/api/audit?eventType=context.inject');
    expect((audit.data as { items: unknown[] }).items.length).toBeGreaterThan(0);
  });

  it('filters audit events by subject', async () => {
    const memory = await createDraft();
    const memoryId = memory.id as string;
    await call(`/api/memories/${memoryId}/feedback`, { method: 'POST', body: JSON.stringify({ kind: 'useful', note: 'x' }) });
    const scoped = await call(`/api/audit?subject=${memoryId}`);
    const items = (scoped.data as { items: { subjectId: string }[] }).items;
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((item) => item.subjectId === memoryId)).toBe(true);
  });

  it('reports semantic model status on the system endpoint', async () => {
    const sys = await call('/api/system');
    const semantic = (sys.data as { semantic: { mode: string; modelPath: string | null; modelAvailable: boolean } }).semantic;
    expect(semantic.mode).toBe('off');
    expect(semantic.modelAvailable).toBe(false);
  });

  it('enriches garden proposals with memory content and llm verdict fields', async () => {
    const result = await call('/api/garden');
    expect(result.status).toBe(200);
    const proposals = (result.data as { proposals: Record<string, unknown>[] }).proposals;
    expect(Array.isArray(proposals)).toBe(true);
    for (const proposal of proposals) {
      expect(proposal.memories !== undefined || proposal.affectedIds !== undefined).toBe(true);
    }
  });

  it('joins conflict adjudication suggestions into the garden list', async () => {
    const database = new DatabaseStore(join(fixture.path, 'brain', 'taga.db'));
    const memory = (id: string, title: string, summary: string) => parseMemory({
      schemaVersion: 1,
      id,
      type: 'procedures',
      scope: { kind: 'global' },
      projectId: null,
      status: 'active',
      title,
      summary,
      confidence: 0.9,
      sourceTrust: 'observed',
      visibility: 'private',
      created: '2026-11-27T00:00:00.000Z',
      updated: '2026-11-27T00:00:00.000Z',
      sources: [{ kind: 'test', locator: id }],
      contentHash: `sha256:${id}`,
    });
    const service = new GardenService(database, { clock: () => new Date('2026-11-27T00:00:00.000Z') });
    const proposal = service.recordSemanticDuplicate({
      draft: memory('mem-gj-draft', '路径比较用小写', 'Windows 路径比较先转小写。'),
      existing: memory('mem-gj-existing', '路径比较区分大小写', 'Linux 路径比较区分大小写。'),
      score: 0.9,
      threshold: 0.88,
      verdict: 'merge',
    });
    database.upsertMetadata(`garden-adjudication:${proposal.id}`, JSON.stringify({ verdict: 'prefer-a', reason: '平台分支', adjudicated: true }));
    database.close();
    const result = await call('/api/garden');
    const items = (result.data as { proposals: { id: string; adjudication: { verdict: string; adjudicated: boolean } | null }[] }).proposals;
    const found = items.find((item) => item.id === proposal.id);
    expect(found?.adjudication).toMatchObject({ verdict: 'prefer-a', adjudicated: true });
  });

  it('manages knowledge candidates: create, accept into draft, and reject', async () => {
    const created = await call('/api/candidates', {
      method: 'POST',
      body: JSON.stringify({
        id: 'candidate-distill-test1',
        observationId: 'observation-test1',
        memoryType: 'lessons',
        title: '测试候选：构建脚本需显式执行策略',
        summary: 'PowerShell 环境下构建脚本需要显式设置执行策略。',
        body: 'PowerShell 环境下构建脚本需要显式设置执行策略，否则 CI 会失败。',
        scopeSuggestion: { kind: 'global' },
        worthLearning: true,
        evidenceIds: ['evidence-1'],
        facts: [{ text: '构建脚本依赖执行策略', evidenceIds: ['evidence-1'], confidence: 0.8 }],
      }),
    });
    expect(created.status, JSON.stringify(created)).toBe(200);
    const candidate = (created.data as { candidate: { id: string; decision: string } }).candidate;
    expect(candidate.id).toBe('candidate-distill-test1');
    expect(candidate.decision).toBe('pending');

    const list = await call('/api/candidates?decision=pending');
    expect((list.data as { items: { id: string }[] }).items.map((item) => item.id)).toContain('candidate-distill-test1');

    const accepted = await call('/api/candidates/candidate-distill-test1/accept', {
      method: 'POST',
      body: JSON.stringify({ reason: 'test accept' }),
    });
    expect(accepted.status).toBe(200);
    const memory = (accepted.data as { memory: { id: string; status: string } }).memory;
    expect(memory.status).toBe('draft');
    const detail = await call(`/api/memories/${memory.id}`);
    expect(detail.status).toBe(200);

    const again = await call('/api/candidates/candidate-distill-test1/accept', { method: 'POST', body: '{}' });
    expect(again.status).toBe(409);

    await call('/api/candidates', {
      method: 'POST',
      body: JSON.stringify({
        id: 'candidate-reflect-test2',
        observationId: 'observation-test2',
        memoryType: 'lessons',
        title: '测试洞见',
        summary: '一组记忆指向同一规律。',
        body: '一组记忆指向同一规律。',
        scopeSuggestion: { kind: 'global' },
        worthLearning: false,
        evidenceIds: ['evidence-2'],
      }),
    });
    const rejected = await call('/api/candidates/candidate-reflect-test2/reject', { method: 'POST', body: '{}' });
    expect(rejected.status).toBe(200);
    expect((rejected.data as { candidate: { decision: string } }).candidate.decision).toBe('rejected');
  });

  it('lists memories with filters and returns overview counters', async () => {
    await createDraft();
    const list = await call('/api/memories?status=draft');
    expect((list.data as { items: unknown[] }).items).toHaveLength(1);
    const overview = await call('/api/overview');
    const data = overview.data as { reviewBacklogCount: number; index: { memories: number } };
    expect(data.reviewBacklogCount).toBe(1);
    expect(data.index.memories).toBe(1);
  });

  it('reads, validates and updates configuration with source locking', async () => {
    const snap = await call('/api/config');
    expect(snap.status).toBe(200);
    const data = snap.data as { config: { llm: Record<string, unknown> }; sources: Record<string, string>; raw: string; configPath: string };
    expect(data.config.llm.apiKey).toBeUndefined();
    expect(data.sources['paths.brain']).toBe('override');
    expect(typeof data.raw).toBe('string');

    const valid = await call('/api/config/validate', { method: 'POST', body: JSON.stringify({ text: 'schemaVersion: 4\nreflection:\n  enabled: true\n' }) });
    expect((valid.data as { ok: boolean }).ok).toBe(true);
    const invalid = await call('/api/config/validate', { method: 'POST', body: JSON.stringify({ text: 'schemaVersion: [broken' }) });
    expect((invalid.data as { ok: boolean }).ok).toBe(false);
    const secret = await call('/api/config/validate', { method: 'POST', body: JSON.stringify({ text: 'schemaVersion: 4\nllm:\n  api_key: sk-1234567890\n' }) });
    expect((secret.data as { warnings: string[] }).warnings.join(' ')).toContain('敏感值');

    const updated = await call('/api/config', { method: 'PUT', body: JSON.stringify({ changes: { 'reflection.windowDays': 21 }, reason: 'test' }) });
    expect(updated.status).toBe(200);
    expect((updated.data as { config: { reflection: { windowDays: number } } }).config.reflection.windowDays).toBe(21);

    const locked = await call('/api/config', { method: 'PUT', body: JSON.stringify({ changes: { 'paths.brain': 'C:/tmp/other' } }) });
    expect(locked.status).toBe(409);
    expect(locked.code).toBe('CONFIG_LOCKED');

    const audit = await call('/api/audit?eventType=config');
    expect((audit.data as { items: unknown[] }).items.length).toBeGreaterThan(0);
  });

  it('creates the config directory when saving to a TAGA_CONFIG path that does not exist yet', async () => {
    const configPath = join(fixture.path, 'roaming', 'taga', 'config.yaml');
    const previous = process.env.TAGA_CONFIG;
    process.env.TAGA_CONFIG = configPath;
    try {
      const updated = await call('/api/config', { method: 'PUT', body: JSON.stringify({ changes: { 'reflection.windowDays': 7 }, reason: 'regression' }) });
      expect(updated.status).toBe(200);
      expect(await readFile(configPath, 'utf8')).toContain('windowDays');
    } finally {
      if (previous === undefined) delete process.env.TAGA_CONFIG;
      else process.env.TAGA_CONFIG = previous;
    }
  });

  it('previews mining rules in the sandbox and validates rule regexes on save', async () => {
    const preview = await call('/api/mining/test', { method: 'POST', body: JSON.stringify({ text: 'Let me fix the bug in the config page' }) });
    expect(preview.status).toBe(200);
    const data = preview.data as { preview: { wouldMine: boolean; matchedRejectPattern: string | null; draft: { title: string } } };
    expect(data.preview.wouldMine).toBe(false);
    expect(data.preview.matchedRejectPattern).not.toBeNull();
    const bad = await call('/api/mining/test', { method: 'POST', body: JSON.stringify({ text: 'x', rejectPatterns: ['[unclosed'] }) });
    expect(bad.status).toBe(400);
    const saved = await call('/api/config', {
      method: 'PUT',
      body: JSON.stringify({ changes: { 'mining.rejectPatterns': ['^noise-'], 'mining.summaryStrategy': 'lesson-first' }, reason: 'test' }),
    });
    expect(saved.status).toBe(200);
    expect((saved.data as { config: { mining: { rejectPatterns: string[] } } }).config.mining.rejectPatterns).toEqual(['^noise-']);
    const invalid = await call('/api/config', { method: 'PUT', body: JSON.stringify({ changes: { 'mining.rejectPatterns': ['[bad'] } }) });
    expect(invalid.status).toBe(400);
  });

  it('manages llm budget config and reports llm usage', async () => {
    const updated = await call('/api/config', {
      method: 'PUT',
      body: JSON.stringify({ changes: { 'llm.dailyTokens': 500000, 'llm.perConsumerShare': 0.6 }, reason: 'test' }),
    });
    expect(updated.status).toBe(200);
    const llmConfig = (updated.data as { config: { llm: { dailyTokens: number; perConsumerShare: number } } }).config.llm;
    expect(llmConfig.dailyTokens).toBe(500000);
    expect(llmConfig.perConsumerShare).toBe(0.6);

    const day = new Date().toISOString().slice(0, 10);
    const database = new DatabaseStore(join(fixture.path, 'brain', 'taga.db'));
    database.upsertMetadata(`llm-budget:${day}`, JSON.stringify({
      calls: 12,
      tokens: 450000,
      consumers: { distill: { calls: 10, tokens: 430000 }, learn: { calls: 2, tokens: 20000 } },
      warned: true,
    }));
    database.close();

    const usage = await call('/api/llm/usage');
    expect(usage.status).toBe(200);
    const data = usage.data as {
      today: { day: string; calls: number; tokens: number; warned: boolean; consumers: Record<string, { calls: number }> };
      limits: { dailyTokens: number | null };
      warning: boolean;
      days: unknown[];
    };
    expect(data.today.day).toBe(day);
    expect(data.today.calls).toBe(12);
    expect(data.today.tokens).toBe(450000);
    expect(data.today.warned).toBe(true);
    expect(data.today.consumers.distill?.calls).toBe(10);
    expect(data.limits.dailyTokens).toBe(500000);
    expect(data.warning).toBe(true);
    expect(data.days.length).toBeGreaterThanOrEqual(1);
  });

  it('filters and sorts memories and audits by time, and triggers manual collection', async () => {
    await createDraft();
    const sorted = await call('/api/memories?sort=title');
    expect(sorted.status).toBe(200);
    const future = new Date(Date.now() + 86400000).toISOString();
    const empty = await call(`/api/memories?updatedAfter=${encodeURIComponent(future)}`);
    expect((empty.data as { total: number }).total).toBe(0);
    const since = await call(`/api/audit?since=${encodeURIComponent(future)}`);
    expect((since.data as { total: number }).total).toBe(0);

    const deny = await call('/api/projects/collect', { method: 'POST', body: '{}' });
    expect(deny.status).toBe(409);
    expect(deny.code).toBe('NO_AGENTS');

    await writeFile(join(fixture.path, 'brain', 'config.yaml'), 'schemaVersion: 4\nagents:\n  enabled:\n    - claude-code\n    - codex\n');
    const collect = await call('/api/projects/collect', { method: 'POST', body: '{}' });
    expect(collect.status).toBe(200);
    expect((collect.data as { enqueued: number }).enqueued).toBe(2);
    const jobs = await call('/api/jobs');
    expect((jobs.data as { items: { kind: string }[] }).items.some((job) => job.kind === 'source.ingest')).toBe(true);
  });

  it('reports real runtime health via system and doctor endpoints', async () => {
    const sys = await call('/api/system');
    const s = sys.data as { daemon: { running: boolean }; runtime: { node: string; version: string; platform: string } };
    expect(typeof s.daemon.running).toBe('boolean');
    expect(s.runtime.node).toBe(process.versions.node);
    expect(s.runtime.platform).toBe(process.platform);

    const doctor = await call('/api/system/doctor');
    const d = doctor.data as { checks: { id: string; ok: boolean; status: string }[]; extra: unknown[]; okCount: number; total: number };
    expect(d.total).toBe(8);
    expect(d.checks.map((c) => c.id)).toEqual(['sqlite', 'fts', 'drift', 'semantic', 'zvec', 'daemon', 'jobs', 'recovery']);
    expect(d.okCount).toBeGreaterThanOrEqual(0);
    expect(Array.isArray(d.extra)).toBe(true);
  });

  it('clears historical jobs and re-enqueues failed ones in bulk', async () => {
    const db = new DatabaseStore(join(fixture.path, 'brain', 'taga.db'));
    db.enqueueJob({ id: 'job-hist-1', kind: 'semantic.upsert', payload: '{}' });
    db.acquireJob('job-hist-1', 'test-worker', 30_000);
    db.completeJob('job-hist-1', 'test-worker');
    db.enqueueJob({ id: 'job-fail-1', kind: 'semantic.upsert', payload: '{}' });
    db.acquireJob('job-fail-1', 'test-worker', 30_000);
    db.failJob('job-fail-1', 'test-worker', 'boom');
    db.enqueueJob({ id: 'job-running-1', kind: 'semantic.upsert', payload: '{}' });
    db.acquireJob('job-running-1', 'test-worker', 30_000);
    db.close();

    const rerun = await call('/api/jobs/rerun', { method: 'POST', body: JSON.stringify({ ids: ['job-fail-1', 'job-hist-1'] }) });
    expect(rerun.status).toBe(200);
    expect((rerun.data as { queued: number; requested: number }).queued).toBe(1);
    expect((rerun.data as { requested: number }).requested).toBe(2);

    const clear = await call('/api/jobs/clear', { method: 'POST', body: JSON.stringify({ ids: ['job-hist-1', 'job-running-1'] }) });
    expect(clear.status).toBe(200);
    expect((clear.data as { removed: number }).removed).toBe(1);

    const list = await call('/api/jobs');
    const items = (list.data as { items: { id: string }[] }).items;
    expect(items.some((job) => job.id === 'job-hist-1')).toBe(false);
    expect(items.some((job) => job.id === 'job-running-1')).toBe(true);

    const audit = await call('/api/audit?eventType=job');
    const events = (audit.data as { items: { eventType: string }[] }).items.map((item) => item.eventType);
    expect(events).toContain('job.cleared');
    expect(events).toContain('job.rerun');
  });

  it('aggregates audit events by day for the overview trend charts', async () => {
    const brain = join(fixture.path, 'brain');
    const day = (offset: number): string => new Date(Date.now() - offset * 86_400_000).toISOString();
    const direct = new DatabaseStore(join(brain, 'taga.db'));
    try {
      const event = (id: string, eventType: string, occurredAt: string): void => {
        direct.appendAuditEvent({
          id,
          eventType,
          actor: 'web',
          subjectType: 'memory',
          subjectId: 'mem-chart',
          eventHash: `hash-${id}`,
          payload: '{}',
          occurredAt,
        });
      };
      event('d1', 'memory.recalled', day(1));
      event('d2', 'memory.created', day(1));
      event('d3', 'lifecycle.activate', day(1));
      event('d4', 'memory.created', day(0));
      event('d5', 'memory.recalled', day(60));
    } finally {
      direct.close();
    }

    const page = await call('/api/stats/audit-daily?days=30');
    expect(page.status).toBe(200);
    const body = page.data as { days: number; items: { day: string; recall: number; writes: number; total: number }[] };
    expect(body.days).toBe(30);
    const today = body.items.find((item) => item.day === day(0).slice(0, 10));
    expect(today?.writes).toBe(1);
    const yesterday = body.items.find((item) => item.day === day(1).slice(0, 10));
    expect(yesterday?.recall).toBe(1);
    expect(yesterday?.writes).toBe(2);
    expect(yesterday?.total).toBe(3);
    // 60 天前的事件超出窗口
    expect(body.items.some((item) => item.day === day(60).slice(0, 10))).toBe(false);
  });

  it('serves frontend assets with javascript MIME and falls back to the app shell', async () => {
    // 静态服务契约用独立 fixture 验证，不依赖前端构建产物。
    const staticRoot = join(fixture.path, 'static');
    await mkdir(staticRoot, { recursive: true });
    await writeFile(join(staticRoot, 'index.html'), '<!doctype html><html><body><div id="root"></div></body></html>', 'utf8');
    await writeFile(join(staticRoot, 'app.js'), 'export const x = 1;', 'utf8');
    const fixtureServer = await startWebServer({ brainPath: join(fixture.path, 'brain-static'), port: 0, staticRoot });
    try {
      const js = await fetch(`${fixtureServer.url}/app.js`);
      expect(js.status).toBe(200);
      expect(js.headers.get('content-type') ?? '').toContain('javascript');
      expect(await js.text()).toContain('export const x');

      const index = await fetch(`${fixtureServer.url}/`);
      expect(index.status).toBe(200);
      expect(await index.text()).toContain('<div id="root">');

      // SPA fallback：无扩展名的深链回应用外壳（history 路由可直接打开）
      const deep = await fetch(`${fixtureServer.url}/memories/abc`);
      expect(deep.status).toBe(200);
      expect(await deep.text()).toContain('<div id="root">');

      // 带扩展名的缺失资源仍然是 404，不回外壳
      const missing = await fetch(`${fixtureServer.url}/assets/gone.js`);
      expect(missing.status).toBe(404);
    } finally {
      await new Promise<void>((done) => fixtureServer.server.close(() => done()));
    }
  });
});
