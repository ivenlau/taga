import { describe, expect, it } from 'vitest';
import {
  AutomaticDistillationService,
  InMemoryCandidateRepository,
  MiningDraftDistiller,
  classifyEvidenceSignal,
  extractProseSummary,
  previewMining,
  resolveMiningRules,
  validateMiningPatterns,
} from '../packages/distillation/src/index.js';
import { AgentIngestionService, AutomaticSourceRuntime } from '../apps/daemon/src/index.js';
import { AgentAdapterRegistry, PiAgentAdapter } from '../packages/adapters/src/index.js';
import { createDefaultConfig } from '../packages/config/src/index.js';
import { DatabaseStore } from '../packages/storage/src/index.js';
import { normalizeEvidence } from '../packages/redaction/src/index.js';
import { createTemporaryDirectory } from '../packages/testkit/src/index.js';

const timestamp = '2026-11-27T00:00:00.000Z';

function event(id: string, raw: string) {
  return normalizeEvidence({
    id,
    source: 'hook',
    projectId: 'project-mining',
    sessionId: 'session-mining',
    raw,
    occurredAt: timestamp,
    capturedAt: timestamp,
  }).event;
}

describe('L0 signal classification', () => {
  it('classifies telemetry JSONL as noise and curated prose as instruction', () => {
    expect(classifyEvidenceSignal('{"timestamp":"2026-11-16T01:50:39Z","type":"token_usage_record","payload":{"total_tokens":42}}').kind).toBe('noise');
    expect(classifyEvidenceSignal('{"type":"file-history-snapshot","messageId":"c12d"}').kind).toBe('noise');
    expect(classifyEvidenceSignal('帮我看看这个报错').kind).toBe('instruction');
    expect(classifyEvidenceSignal('Please review the design doc').kind).toBe('instruction');
  });

  it('classifies outcome events from fix, decision and correction signals', () => {
    const fix = classifyEvidenceSignal('tests failed with EPERM, fixed by retrying the build');
    expect(fix.kind).toBe('outcome');
    expect(fix.flags).toContain('error');
    expect(fix.flags).toContain('fix');
    const decision = classifyEvidenceSignal('decided to use pnpm run build for CI');
    expect(decision.kind).toBe('outcome');
    expect(decision.flags).toContain('decision');
    const correction = classifyEvidenceSignal('不对，以后都用单引号');
    expect(correction.kind).toBe('outcome');
    expect(correction.flags).toContain('user-correction');
  });

  it('classifies environment facts without outcome signals', () => {
    const signal = classifyEvidenceSignal('D:\\cache\\huggingface stores the bge-m3 model for node 22');
    expect(signal.kind).toBe('fact');
    expect(signal.flags).toContain('env-fact');
  });

  it('extracts prose summaries instead of raw JSON lines', () => {
    const summary = extractProseSummary('{"timestamp":"2026-07-06T02:45:33Z","type":"session_meta","message":"hello world session"}');
    expect(summary).toBe('hello world session');
    expect(extractProseSummary('Use bounded retries')).toBe('Use bounded retries');
  });

  it('treats tool plumbing as noise and assistant advice as non-corrective', () => {
    expect(classifyEvidenceSignal('{"type":"assistant","message":{"role":"assistant","content":[{"type":"tool_use","name":"Bash","input":{"command":"pnpm run build"}}]}}').kind).toBe('noise');
    expect(classifyEvidenceSignal('{"type":"response_item","payload":{"type":"function_call","name":"shell","arguments":"git status"}}').kind).toBe('noise');
    const advice = classifyEvidenceSignal('{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"以后应该使用单引号"}]}}');
    expect(advice.kind).not.toBe('outcome');
    const correction = classifyEvidenceSignal('{"type":"user","message":{"role":"user","content":"不对，以后都用单引号"}}');
    expect(correction.kind).toBe('outcome');
  });

  it('keeps envelope bookkeeping values from faking environment facts', () => {
    const record = '{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"Enough evidence. The answer is in the related list."}]},"cwd":"C:\\\\Users\\\\admin\\\\workdir","sessionId":"abc"}';
    expect(classifyEvidenceSignal(record).kind).toBe('instruction');
  });

  it('unwraps nested JSON in summaries', () => {
    const summary = extractProseSummary('{"type":"message","message":{"role":"assistant","content":[{"type":"text","text":"{\\"result\\": \\"order related info found in table\\"}"}]}}');
    expect(summary.startsWith('{')).toBe(false);
    expect(summary).toContain('order related info');
  });
});

describe('mining draft distillation', () => {
  it('produces a deterministic template draft with facts and no LLM', async () => {
    const fixture = await createTemporaryDirectory();
    const database = new DatabaseStore(`${fixture.path}/taga.db`);
    const evidence = event('evidence-mining-1', '{"type":"message","content":"tests failed with EPERM, fixed by running pnpm run build --force"}');
    database.saveEvidence(evidence);
    const candidates = new InMemoryCandidateRepository();
    const report = await new AutomaticDistillationService(database, new MiningDraftDistiller(), candidates).run();
    expect(report.candidates).toBe(1);
    const candidate = candidates.list()[0];
    expect(candidate?.model?.mode).toBe('deterministic');
    expect(candidate?.model?.provider).toBe('mining-template');
    expect(candidate?.summary.startsWith('{')).toBe(false);
    expect(candidate?.title).toContain('EPERM');
    const facts = candidate?.facts ?? [];
    expect(facts.some((fact) => fact.text.includes('EPERM'))).toBe(true);
    expect(facts.some((fact) => fact.text.includes('pnpm'))).toBe(true);
    expect(facts.every((fact) => fact.evidenceIds.includes('evidence-mining-1'))).toBe(true);
    database.close();
    await fixture.cleanup();
  });

  it('rejects noise-only segments at the gate without producing candidates', async () => {
    const fixture = await createTemporaryDirectory();
    const database = new DatabaseStore(`${fixture.path}/taga.db`);
    database.saveEvidence(event('evidence-mining-noise', '{"type":"token_usage_record","payload":{"total_tokens":42}}'));
    const candidates = new InMemoryCandidateRepository();
    const report = await new AutomaticDistillationService(database, new MiningDraftDistiller(), candidates).run();
    expect(report.candidates).toBe(0);
    expect(report.rejected).toBe(1);
    expect(candidates.list()).toHaveLength(0);
    database.close();
    await fixture.cleanup();
  });
});

describe('mining collection gate', () => {
  it('enqueues distill only for outcome events and skips telemetry', async () => {
    const fixture = await createTemporaryDirectory();
    const database = new DatabaseStore(`${fixture.path}/taga.db`);
    const registry = new AgentAdapterRegistry([new PiAgentAdapter({ commandPath: null, sourcePaths: [] })]);
    const ingestion = new AgentIngestionService(database, registry, { clock: () => new Date(timestamp) });
    const runtime = new AutomaticSourceRuntime(database, ingestion, { clock: () => new Date(timestamp), debounceMs: 1000 });

    const noise = await runtime.trigger({ agentId: 'pi', event: 'hook', sessionId: 's-noise', raw: '{"type":"token_usage_record","payload":{"total_tokens":42}}' });
    await runtime.handle({ ...database.getJob(noise.jobId)!, status: 'running', leaseOwner: 'test', leaseUntil: timestamp, attempts: 1, lastError: null, availableAt: timestamp });
    expect(database.listJobs().some((job) => job.kind === 'distill.auto')).toBe(false);

    const outcome = await runtime.trigger({ agentId: 'pi', event: 'hook', sessionId: 's-outcome', raw: 'tests passed after fixing EPERM' });
    await runtime.handle({ ...database.getJob(outcome.jobId)!, status: 'running', leaseOwner: 'test', leaseUntil: timestamp, attempts: 1, lastError: null, availableAt: timestamp });
    const distill = database.listJobs().find((job) => job.kind === 'distill.auto');
    expect(distill).toBeDefined();
    const payload = JSON.parse(distill?.payload ?? '{}') as { eventIds?: string[] };
    expect(payload.eventIds).toHaveLength(1);
    database.close();
    await fixture.cleanup();
  });

  it('skips records older than the lookback window', async () => {
    const fixture = await createTemporaryDirectory();
    const database = new DatabaseStore(`${fixture.path}/taga.db`);
    const registry = new AgentAdapterRegistry([new PiAgentAdapter({ commandPath: null, sourcePaths: [] })]);
    const ingestion = new AgentIngestionService(database, registry, { clock: () => new Date(timestamp), lookbackDays: 7 });
    const runtime = new AutomaticSourceRuntime(database, ingestion, { clock: () => new Date(timestamp), debounceMs: 1000, lookbackDays: 7 });

    const old = await runtime.trigger({ agentId: 'pi', event: 'hook', sessionId: 's-old', raw: 'tests passed', occurredAt: '2026-10-01T00:00:00.000Z' });
    await runtime.handle({ ...database.getJob(old.jobId)!, status: 'running', leaseOwner: 'test', leaseUntil: timestamp, attempts: 1, lastError: null, availableAt: timestamp });
    expect(database.listEvidence()).toHaveLength(0);
    expect(database.listJobs().some((job) => job.kind === 'distill.auto')).toBe(false);

    const fresh = await runtime.trigger({ agentId: 'pi', event: 'hook', sessionId: 's-fresh', raw: 'tests passed', occurredAt: '2026-11-27T00:00:00.000Z' });
    await runtime.handle({ ...database.getJob(fresh.jobId)!, status: 'running', leaseOwner: 'test', leaseUntil: timestamp, attempts: 1, lastError: null, availableAt: timestamp });
    expect(database.listEvidence()).toHaveLength(1);
    database.close();
    await fixture.cleanup();
  });

  it('defaults the collection lookback window to 7 days', () => {
    expect(createDefaultConfig().collection.lookbackDays).toBe(7);
  });
});

describe('L0 mining rules (config-driven)', () => {
  it('rejects session narration, meta text and code snippets without outcome signals', () => {
    expect(classifyEvidenceSignal('Let me implement the fix for the config page').kind).toBe('noise');
    expect(classifyEvidenceSignal('Session started. No relevant memories matched. Per protocol step 2.').kind).toBe('noise');
    expect(classifyEvidenceSignal('# -*- coding: utf-8 -*-\n"""Declare throws on test methods"""').kind).toBe('noise');
    expect(classifyEvidenceSignal('Let me implement the fix for the config page').flags).toContain('rejected');
  });

  it('keeps fix reports that carry changelog stats because they have an outcome signal', () => {
    const signal = classifyEvidenceSignal('两个 bug 都已提交。fix: 特操明细上传 0 字节文件报 TypeError。4 files changed');
    expect(signal.kind).toBe('outcome');
  });

  it('downgrades long narration that merely mentions commands to instruction', () => {
    const long = `用 ${'x'.repeat(400)} git push 之后再 npm build 一下，然后把整个流程复述一遍。`;
    expect(classifyEvidenceSignal(long).kind).toBe('instruction');
  });

  it('appends custom reject patterns and honours custom lesson markers', () => {
    const rules = resolveMiningRules({ rejectPatterns: ['^自定义噪声'], lessonLinePatterns: ['黄金规则'] });
    expect(classifyEvidenceSignal('自定义噪声：随手记一笔流水账', rules).kind).toBe('noise');
    const summary = extractProseSummary('第一行是废话\n黄金规则：路径比较前必须归一化\n第三行', rules);
    expect(summary).toBe('黄金规则：路径比较前必须归一化');
  });

  it('falls back to the first line when lesson-first finds no marker', () => {
    expect(extractProseSummary('第一行结论句\n第二行补充')).toBe('第一行结论句');
  });

  it('skips rejected lines when picking the summary', () => {
    const summary = extractProseSummary('Let me start by reading the file\n真正有用的结论是必须先备份');
    expect(summary).toBe('真正有用的结论是必须先备份');
  });

  it('validates regex patterns and reports invalid ones', () => {
    expect(validateMiningPatterns({ rejectPatterns: ['[unclosed'] })).toHaveLength(1);
    expect(validateMiningPatterns({ rejectPatterns: ['^ok$'] })).toHaveLength(0);
  });

  it('previews mining decisions for the sandbox', () => {
    const rejected = previewMining('Let me fix the bug in the config page');
    expect(rejected.wouldMine).toBe(false);
    expect(rejected.matchedRejectPattern).not.toBeNull();
    const kept = previewMining('修复完成：EPERM 已通过重命名规避，测试全部通过');
    expect(kept.wouldMine).toBe(true);
    expect(kept.draft.title).not.toBe('');
  });
});
