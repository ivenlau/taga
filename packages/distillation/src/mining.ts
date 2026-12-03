import { randomUUID } from 'node:crypto';
import {
  parseCandidate,
  type Candidate,
  type EvidenceEvent,
  type MemoryType,
  type Observation,
} from '../../domain/src/index.js';
import type { DistillationInput, Distiller } from './index.js';

/**
 * L0 mining layer: deterministic signal classification, fact extraction and
 * template drafts. No LLM is ever called from this module — mined knowledge is
 * assembled by code and only later upgraded by the quality (LLM) passes.
 */

export type EvidenceSignalKind = 'noise' | 'instruction' | 'outcome' | 'fact';

export interface EvidenceSignal {
  readonly kind: EvidenceSignalKind;
  readonly flags: readonly string[];
}

/** User-tunable mining rules as they appear in config (plain regex strings). */
export interface MiningRulesConfig {
  /** Include the built-in reject/lesson patterns (default true; config patterns always append). */
  readonly builtin?: boolean | undefined;
  readonly rejectPatterns?: readonly string[] | undefined;
  readonly lessonLinePatterns?: readonly string[] | undefined;
  readonly factMaxChars?: number | undefined;
  readonly summaryStrategy?: ('lesson-first' | 'first-line') | undefined;
}

export interface MiningRules {
  readonly rejectPatterns: readonly RegExp[];
  readonly lessonLinePatterns: readonly RegExp[];
  readonly factMaxChars: number;
  readonly summaryStrategy: 'lesson-first' | 'first-line';
}

/** Data-derived defaults: reject session narration, meta/protocol text, changelog stats, and code snippets. */
const BUILTIN_REJECT_PATTERNS: readonly string[] = [
  "^(?:The user (?:says|provided|asks|requested|wants)|Let me |Now (?:I |let me|execute|update|we )|I'll |I will |Wait[,:]|Hmm|Found (?:it|the)|Good:|OK[,!]|I have (?:enough|all|the))",
  'Session started|No relevant memories matched|Per protocol|Append a short lesson|<system-reminder>',
  '\\d+\\s+files? changed|insertions?\\D{0,4}deletions?|→\\s*origin|ahead/behind',
  '^\\s*(?:#include|def |class |function |const \\w|import |from \\S+ import|"""|\'\'\'|SELECT \\S+ FROM|public |private |@\\w+)',
];

const BUILTIN_LESSON_PATTERNS: readonly string[] = [
  '应该|必须|注意|根因|不要|别再|记住|规则|教训|never|always|must |should |instead|got mangled|workaround',
];

const NOISE_TYPE_RE = /"type"\s*:\s*"(?:token_usage_record|event_msg|file-history-snapshot|system|progress|heartbeat|queue-operation|queue_state|turn-context|telemetry)"/iu;

const FLAG_PATTERNS: readonly (readonly [string, RegExp])[] = [
  ['test-ref', /\b(?:tests?|vitest|pytest|jest|lint|build)\b[^{}\n]{0,80}\b(?:pass(?:ed)?|ok|succeed(?:ed)?|✓|green)\b/iu],
  // CJK alternatives sit outside \b guards: \b is ASCII-only and never matched Chinese markers before.
  ['error', /\b(?:[A-Za-z]*Error|failed?|exception|traceback|EPERM|ENOENT|EACCES|ENOTEMPTY|EEXIST|ETIMEDOUT|ECONNREFUSED|ERR_[A-Z_]+|HTTP\s*[45]\d\d)\b|错误|报错|异常|失败/iu],
  ['fix', /\b(?:fix(?:ed)?|resolv(?:ed|e)|workaround|solved?)\b|修(?:复|好)|搞(?:定|好了)|解决/iu],
  ['user-correction', /(?:不对|应该是|下次|以后|别再|不要再|应该用|wrong|don'?t|instead|from now on|should(?:n'?t)?\s+(?:use|do|run))/iu],
  ['decision', /\b(?:decid(?:ed|e)|going with|settled on|let'?s use)\b|采用|选用|决定|就用|定为/iu],
  ['env-fact', /(?:[A-Za-z]:\\|\/(?:home|usr|opt|var|mnt|Users)\/|\b(?:nvm|node|python|java|jdk|pnpm|npm)\s*v?\d+(?:\.\d+)*\b|\bv?\d+\.\d+\.\d+\b|version|版本|环境|路径)/iu],
  ['command', /\b(?:pnpm|npm|npx|yarn|bun|git|cargo|go|python3?|pip3?|docker|kubectl|tsc|vitest|eslint|powershell|bash)\b[^\s"'{}\\]*/iu],
];

function compilePattern(source: string): RegExp | null {
  try {
    return new RegExp(source, 'ium');
  } catch {
    return null;
  }
}

export function resolveMiningRules(config: MiningRulesConfig = {}): MiningRules {
  const builtin = config.builtin ?? true;
  return {
    rejectPatterns: [...(builtin ? BUILTIN_REJECT_PATTERNS : []), ...(config.rejectPatterns ?? [])]
      .map(compilePattern)
      .filter((pattern): pattern is RegExp => pattern !== null),
    lessonLinePatterns: [...(builtin ? BUILTIN_LESSON_PATTERNS : []), ...(config.lessonLinePatterns ?? [])]
      .map(compilePattern)
      .filter((pattern): pattern is RegExp => pattern !== null),
    factMaxChars: config.factMaxChars ?? 300,
    summaryStrategy: config.summaryStrategy ?? 'lesson-first',
  };
}

/** Compile-check pattern strings; returns one message per invalid regex. */
export function validateMiningPatterns(config: MiningRulesConfig): readonly string[] {
  const errors: string[] = [];
  for (const source of [...(config.rejectPatterns ?? []), ...(config.lessonLinePatterns ?? [])]) {
    if (compilePattern(source) === null) errors.push(`invalid regex: ${source}`);
  }
  return errors;
}

let activeMiningRules: MiningRules = resolveMiningRules();

/** Process-wide rules used when callers pass none; entry points configure this from config. */
export function configureMiningRules(config: MiningRulesConfig): MiningRules {
  activeMiningRules = resolveMiningRules(config);
  return activeMiningRules;
}

export function miningRules(): MiningRules {
  return activeMiningRules;
}

const PURE_PATH_RE = /^(?:[A-Za-z]:\\[^\s"'{}]+|\/(?:home|usr|opt|var|mnt|Users)\/[^\s"'{}]+)$/u;
const PURE_COMMAND_RE = /^(?:pnpm|npm|npx|yarn|bun|git|cargo|go|python3?|pip3?|docker|kubectl|tsc|vitest|eslint|powershell|bash|cd)\s/u;
const PURE_VERSION_RE = /^v?\d+(?:\.\d+){1,3}$/u;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

interface RecordShape {
  /** Authoring role of the record content: user/assistant prose vs tool plumbing vs unknown. */
  readonly role: 'user' | 'assistant' | 'tool' | 'other';
  /** Tool-call plumbing (invocations, tool outputs, telemetry) — never worth a draft. */
  readonly plumbing: boolean;
}

/** Format-tolerant shape probe for agent transcript JSONL (claude-code and codex rollouts). */
function recordShape(text: string): RecordShape {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return { role: 'user', plumbing: false };
  let value: unknown;
  try {
    value = JSON.parse(trimmed) as unknown;
  } catch {
    return { role: 'other', plumbing: true };
  }
  if (!isRecord(value)) return { role: 'other', plumbing: true };
  const payload = isRecord(value.payload) ? value.payload : undefined;
  const innerType = typeof payload?.type === 'string' ? payload.type : typeof value.type === 'string' ? value.type : '';
  if (innerType === 'function_call' || innerType === 'function_call_output' || innerType === 'tool_use' || innerType === 'tool_result') {
    return { role: 'tool', plumbing: true };
  }
  const roleOf = (raw: unknown): RecordShape => {
    const role = typeof raw === 'string' && raw === 'user' ? 'user' : typeof raw === 'string' && raw === 'assistant' ? 'assistant' : 'other';
    return { role, plumbing: false };
  };
  if (innerType === 'message') return roleOf(payload?.role ?? value.role);
  const topType = typeof value.type === 'string' ? value.type : '';
  const message = isRecord(value.message) ? value.message : undefined;
  if (topType === 'user' || topType === 'assistant') {
    const content = message?.content;
    const blocks = Array.isArray(content) ? content : [];
    const hasToolBlock = blocks.some((block) => isRecord(block) && (block.type === 'tool_result' || block.type === 'tool_use'));
    const hasText = typeof content === 'string' ? content.length > 0 : blocks.some((block) => isRecord(block) && block.type === 'text');
    if (hasToolBlock && !hasText) return { role: 'tool', plumbing: true };
    return { role: topType, plumbing: hasToolBlock };
  }
  if (topType === 'system' || topType === 'file-history-snapshot') return { role: 'other', plumbing: true };
  return { role: 'other', plumbing: false };
}

/**
 * Prose used for flag detection: drops envelope noise values (bare paths, bare
 * commands, bare version strings) so transcript bookkeeping fields cannot fake
 * an environment fact. Sentences that merely mention a path/command still count.
 */
function flagProse(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return text;
  try {
    const values: string[] = [];
    collectStrings(JSON.parse(trimmed) as unknown, values, 0);
    return values
      .filter((value) => !PURE_PATH_RE.test(value) && !PURE_COMMAND_RE.test(value) && !PURE_VERSION_RE.test(value))
      .join('\n');
  } catch {
    return text;
  }
}

/** Longest readable string values when the line is JSON; the text itself otherwise. */
export function proseOf(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return text;
  try {
    const values: string[] = [];
    collectStrings(JSON.parse(trimmed) as unknown, values, 0);
    return values.join('\n');
  } catch {
    return text;
  }
}

function collectStrings(value: unknown, out: string[], depth: number): void {
  if (depth > 6) return;
  if (typeof value === 'string') {
    if (value.trim().length > 0) out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out, depth + 1);
    return;
  }
  if (typeof value === 'object' && value !== null) {
    for (const item of Object.values(value)) collectStrings(item, out, depth + 1);
  }
}

/** First reject pattern (by source string) matching the text, or null. */
export function matchedRejectPattern(text: string, rules: MiningRules = activeMiningRules): string | null {
  for (const pattern of rules.rejectPatterns) {
    if (pattern.test(text)) return pattern.source;
  }
  return null;
}

/**
 * First readable fragment of a segment. Plain text keeps the historical
 * first-line behaviour verbatim; JSON lines yield their most content-bearing
 * string value so a raw transcript line never becomes a memory summary.
 * With `lesson-first` strategy, rejected lines are skipped and a line carrying
 * lesson markers wins over the plain first line.
 */
export function extractProseSummary(text: string, rules: MiningRules = activeMiningRules): string {
  const lines = text.split(/\r?\n/u).map((line) => line.trim()).filter((line) => line.length > 0);
  const usable = lines.filter((line) => matchedRejectPattern(line, rules) === null);
  const candidates = usable.length === 0 ? lines : usable;
  if (rules.summaryStrategy === 'lesson-first') {
    for (const line of candidates) {
      if (line.length < 12 || line.startsWith('{') || line.startsWith('[')) continue;
      if (rules.lessonLinePatterns.some((pattern) => pattern.test(line))) return line.slice(0, 240);
    }
  }
  for (const line of candidates) {
    const fragment = line.startsWith('{') || line.startsWith('[')
      ? bestJsonFragment(line)
      : line;
    if (fragment !== undefined && fragment.length > 0 && !fragment.trimStart().startsWith('{') && !fragment.trimStart().startsWith('[')) {
      return fragment.slice(0, 240);
    }
  }
  return 'Observed development session outcome';
}

function bestJsonFragment(line: string): string | undefined {
  try {
    const values: string[] = [];
    collectStrings(JSON.parse(line) as unknown, values, 0);
    // String values may themselves carry JSON (tool results embedding JSON) — expand one more level.
    const expanded = values.flatMap((value) => {
      const inner = value.trim();
      if (!inner.startsWith('{') && !inner.startsWith('[')) return [value];
      try {
        const nested: string[] = [];
        collectStrings(JSON.parse(inner) as unknown, nested, 0);
        return nested.length > 0 ? nested : [value];
      } catch {
        return [value];
      }
    });
    const prose = expanded.filter((value) =>
      (/\s/u.test(value) || /\P{ASCII}/u.test(value))
      && !/^\d{4}-\d{2}-\d{2}/u.test(value)
      && !/^[0-9a-fA-F-]{16,}$/u.test(value)
      && !value.trimStart().startsWith('{')
      && !value.trimStart().startsWith('['));
    prose.sort((left, right) => right.length - left.length);
    return prose[0];
  } catch {
    return undefined;
  }
}

export function classifyEvidenceSignal(text: string, rules: MiningRules = activeMiningRules): EvidenceSignal {
  const shape = recordShape(text);
  const prose = flagProse(text);
  let flags = FLAG_PATTERNS.filter(([, pattern]) => pattern.test(prose)).map(([name]) => name);
  // A "correction" only counts when the user authored it; assistant advice is not a correction.
  if (flags.includes('user-correction') && shape.role !== 'user') {
    flags = flags.filter((name) => name !== 'user-correction');
  }
  const has = (name: string): boolean => flags.includes(name);
  if (has('test-ref') || has('user-correction') || has('decision') || (has('error') && has('fix'))) {
    return { kind: 'outcome', flags };
  }
  // Reject patterns only suppress segments without an outcome signal, so a real
  // fix report carrying changelog stats still survives.
  const rejectedBy = matchedRejectPattern(prose, rules);
  if (rejectedBy !== null) return { kind: 'noise', flags: [...flags, 'rejected'] };
  if (NOISE_TYPE_RE.test(text) || shape.plumbing) return { kind: 'noise', flags };
  // A "fact" must be a short factual statement; long narration that merely
  // mentions a path or command no longer qualifies (configurable via factMaxChars).
  if ((has('env-fact') || has('command')) && (shape.role === 'user' || shape.role === 'assistant') && prose.length <= rules.factMaxChars) {
    return { kind: 'fact', flags };
  }
  return { kind: 'instruction', flags };
}

const KIND_RANK: Readonly<Record<EvidenceSignalKind, number>> = { noise: 0, instruction: 1, fact: 2, outcome: 3 };

export function classifySegment(events: readonly Pick<EvidenceEvent, 'payload'>[], rules: MiningRules = activeMiningRules): EvidenceSignal {
  let best: EvidenceSignal = { kind: 'noise', flags: [] };
  const flags = new Set<string>();
  for (const event of events) {
    const signal = classifyEvidenceSignal(event.payload.text ?? event.payload.summary, rules);
    for (const flag of signal.flags) flags.add(flag);
    if (KIND_RANK[signal.kind] > KIND_RANK[best.kind]) best = signal;
  }
  return { kind: best.kind, flags: [...flags].sort() };
}

export interface DraftFact {
  readonly text: string;
  readonly evidenceIds: readonly string[];
}

export interface MiningDraft {
  readonly title: string;
  readonly summary: string;
  readonly body: string;
  readonly facts: readonly DraftFact[];
}

const ERROR_CODE_RE = /\b(?:EPERM|ENOENT|EACCES|ENOTEMPTY|EEXIST|ETIMEDOUT|ECONNREFUSED|ERR_[A-Z_]+|HTTP\s*[45]\d\d)\b/gu;
const COMMAND_RE = /\b(?:pnpm|npm|npx|yarn|bun|git|cargo|go|python3?|pip3?|docker|tsc|vitest|eslint|powershell|bash)\s+[^\s"'{}\\]+(?:\s+[^\s"'{}\\]+){0,4}/gu;
const PATH_RE = /(?:[A-Za-z]:\\[^\s"'{}]+|\/(?:home|usr|opt|var|mnt|Users)\/[^\s"'{}]+)/gu;

function extractDraftFacts(evidence: readonly EvidenceEvent[]): DraftFact[] {
  const byText = new Map<string, Set<string>>();
  const push = (label: string, value: string, evidenceId: string): void => {
    const text = `${label}${value.trim()}`;
    const ids = byText.get(text) ?? new Set<string>();
    ids.add(evidenceId);
    byText.set(text, ids);
  };
  for (const event of evidence) {
    const prose = proseOf(event.payload.text ?? event.payload.summary);
    for (const match of prose.match(ERROR_CODE_RE) ?? []) push('错误码：', match, event.id);
    for (const match of prose.match(COMMAND_RE) ?? []) push('命令：', match.replace(/\s+/gu, ' '), event.id);
    for (const match of prose.match(PATH_RE) ?? []) push('路径：', match, event.id);
  }
  return [...byText.entries()].slice(0, 6).map(([text, ids]) => ({ text, evidenceIds: [...ids] }));
}

/** Clips at a semantic boundary (space or CJK/latin punctuation) so titles never end mid-token. */
function clipTitle(value: string, max: number): string {
  if (value.length <= max) return value;
  const head = value.slice(0, max);
  const boundaries = [' ', '，', '。', '；', '、', ',', ';', ':', '：'];
  let cut = -1;
  for (const mark of boundaries) cut = Math.max(cut, head.lastIndexOf(mark));
  return (cut > max * 0.5 ? head.slice(0, cut) : head).trim();
}

export function buildMiningDraft(observation: Observation, evidence: readonly EvidenceEvent[], rules: MiningRules = activeMiningRules): MiningDraft {
  const text = evidence.map((event) => event.payload.text ?? event.payload.summary).join('\n');
  const signal = classifySegment(evidence, rules);
  const fragment = extractProseSummary(text, rules);
  const facts = extractDraftFacts(evidence);
  const errorFact = facts.find((fact) => fact.text.startsWith('错误码'));
  const has = (name: string): boolean => signal.flags.includes(name);
  const title = (has('test-ref') && (errorFact !== undefined || has('fix')))
    ? `修复验证：${errorFact === undefined ? clipTitle(fragment, 48) : errorFact.text.slice('错误码：'.length)}`
    : has('decision')
      ? `决策：${clipTitle(fragment, 48)}`
      : has('user-correction')
        ? `用户纠偏：${clipTitle(fragment, 48)}`
        : errorFact !== undefined
          ? `问题修复：${errorFact.text.slice('错误码：'.length)}`
          : `环境/操作事实：${clipTitle(fragment, 48)}`;
  const summary = fragment;
  const body = [summary, ...facts.map((fact) => fact.text)].join('\n').slice(0, 800);
  return { title, summary, body, facts };
}

export function memoryTypeForObservation(kind: Observation['kind']): MemoryType {
  switch (kind) {
    case 'preference': return 'preferences';
    case 'environment': return 'environment';
    case 'procedure': return 'procedures';
    case 'problem': return 'lessons';
    case 'decision': return 'projects';
    case 'exploration': return 'lessons';
  }
}

/** Deterministic template distiller for mined segments; never touches an LLM. */
export class MiningDraftDistiller implements Distiller {
  constructor(private readonly rules: MiningRules = activeMiningRules) {}

  distill(input: DistillationInput): Promise<Candidate> {
    const first = input.evidence[0];
    if (first === undefined) throw new Error('evidence is required');
    const draft = buildMiningDraft(input.observation, input.evidence, this.rules);
    const signal = classifySegment(input.evidence, this.rules);
    const confidence = Math.min(0.9, 0.6 + (signal.flags.includes('test-ref') ? 0.1 : 0) + (signal.flags.includes('fix') ? 0.1 : 0));
    return Promise.resolve(parseCandidate({
      id: `candidate-${randomUUID()}`,
      observationId: input.observation.id,
      ...(first.agentId === undefined ? {} : { agentId: first.agentId }),
      ...(first.projectId === undefined ? {} : { projectId: first.projectId }),
      ...(first.sessionId === undefined ? {} : { sessionId: first.sessionId }),
      ...(first.taskId === undefined ? {} : { taskId: first.taskId }),
      memoryType: memoryTypeForObservation(input.observation.kind),
      title: draft.title,
      summary: draft.summary,
      body: draft.body,
      scopeSuggestion: input.observation.projectId === undefined
        ? { kind: 'global' as const }
        : { kind: 'project' as const, id: input.observation.projectId },
      worthLearning: true,
      evidenceIds: input.evidence.map((event) => event.id),
      anchors: uniqueEvidenceRefs(input.evidence),
      confidence,
      facts: draft.facts.map((fact) => ({ ...fact, confidence })),
      createdAt: input.observation.createdAt,
      decision: 'pending' as const,
      model: {
        provider: 'mining-template',
        model: 'l0-v1',
        mode: 'deterministic' as const,
        promptVersion: 'mining-v1',
        schemaVersion: 'candidate-v2',
        inputEvidenceIds: input.evidence.map((event) => event.id),
        inputTokens: 0,
        outputTokens: 0,
        latencyMs: 0,
      },
    }));
  }
}

function uniqueEvidenceRefs(evidence: readonly EvidenceEvent[]) {
  return evidence
    .flatMap((event) => event.refs)
    .filter((ref, index, refs) => refs.findIndex((item) => item.kind === ref.kind && item.locator === ref.locator) === index);
}

export interface MiningPreview {
  readonly signal: EvidenceSignal;
  /** Whether the distillation gate would accept this segment (outcome or fact). */
  readonly wouldMine: boolean;
  readonly matchedRejectPattern: string | null;
  readonly draft: MiningDraft;
}

/** Sandbox entry: classify one text block and show the draft it would (not) produce. */
export function previewMining(text: string, rules: MiningRules = activeMiningRules): MiningPreview {
  const event = { id: 'preview-evidence', payload: { text } } as EvidenceEvent;
  const observation = { id: 'preview-observation', kind: 'exploration' } as Observation;
  const signal = classifyEvidenceSignal(text, rules);
  return {
    signal,
    wouldMine: signal.kind === 'outcome' || signal.kind === 'fact',
    matchedRejectPattern: matchedRejectPattern(flagProse(text), rules),
    draft: buildMiningDraft(observation, [event], rules),
  };
}
