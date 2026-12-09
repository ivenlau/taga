import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { Badge, Button, EmptyState, Panel, SkeletonRows } from '../components/ui';
import '../styles/pages.css';

type Kind = 'boolean' | 'string' | 'positiveInt' | 'optionalInt' | 'unitInterval' | 'featureMode' | 'stringArray' | 'regexArray' | 'summaryStrategy';

const SPEC: readonly (readonly [string, Kind])[] = [
  ['projectResolution.preferGitRoot', 'boolean'],
  ['projectResolution.preferGitRemote', 'boolean'],
  ['projectResolution.markerFile', 'string'],
  ['retrieval.semantic.mode', 'featureMode'],
  ['retrieval.semantic.modelPath', 'string'],
  ['llm.mode', 'featureMode'],
  ['llm.provider', 'string'],
  ['llm.endpoint', 'string'],
  ['llm.model', 'string'],
  ['llm.timeoutMs', 'positiveInt'],
  ['llm.dailyCap', 'optionalInt'],
  ['llm.dailyTokens', 'optionalInt'],
  ['llm.perConsumerShare', 'unitInterval'],
  ['consolidation.enabled', 'boolean'],
  ['consolidation.scanIntervalMs', 'positiveInt'],
  ['consolidation.promotion.minUsefulCount', 'positiveInt'],
  ['consolidation.promotion.maxNotUsefulCount', 'positiveInt'],
  ['consolidation.deduplication.rejectSimilarity', 'unitInterval'],
  ['consolidation.deduplication.mergeSimilarity', 'unitInterval'],
  ['reflection.enabled', 'boolean'],
  ['reflection.intervalMs', 'positiveInt'],
  ['reflection.windowDays', 'positiveInt'],
  ['reflection.minGroupSize', 'positiveInt'],
  ['reflection.maxGroups', 'positiveInt'],
  ['learning.allowNetwork', 'boolean'],
  ['collection.lookbackDays', 'positiveInt'],
  ['agents.enabled', 'stringArray'],
  ['agents.writeInstructions', 'boolean'],
  ['mining.builtin', 'boolean'],
  ['mining.rejectPatterns', 'regexArray'],
  ['mining.lessonLinePatterns', 'regexArray'],
  ['mining.factMaxChars', 'positiveInt'],
  ['mining.summaryStrategy', 'summaryStrategy'],
];

const GROUP_LABELS: Record<string, string> = {
  projectResolution: '项目识别',
  retrieval: '检索与语义',
  llm: 'LLM',
  consolidation: '整合',
  reflection: '反思',
  learning: '学习',
  collection: '采集',
  agents: 'Agent',
  mining: '挖掘规则',
};

interface ConfigSnapshot {
  config: Record<string, unknown>;
  sources: Record<string, string>;
  warnings: string[];
  raw: string;
  configPath: string;
  env: Record<string, unknown>;
}

function getValue(root: Record<string, unknown>, dotted: string): unknown {
  let current: unknown = root;
  for (const part of dotted.split('.')) {
    if (typeof current !== 'object' || current === null) return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

/**
 * 配置编辑：34 个键由 SPEC 驱动通用渲染（开关/下拉/数值/列表），
 * 变更先累积在本地，保存时一次性 PUT /api/config {changes}，需确认。
 * 来源为 environment / override 的键只读（服务端也会 409 拒绝）。
 */
export function ConfigTab() {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Map<string, unknown>>(new Map());
  const [confirming, setConfirming] = useState(false);

  const snapshot = useQuery({
    queryKey: ['config'],
    queryFn: () => api.get<ConfigSnapshot>('/api/config'),
  });

  const save = useMutation({
    mutationFn: () => api.put('/api/config', { changes: Object.fromEntries(draft), reason: 'updated via web workbench' }),
    onSuccess: () => {
      setDraft(new Map());
      setConfirming(false);
      void queryClient.invalidateQueries({ queryKey: ['config'] });
    },
  });

  if (snapshot.isPending) return <SkeletonRows rows={6} />;
  if (snapshot.isError) return <EmptyState title="无法读取配置" hint={snapshot.error.message} />;

  const groups = new Map<string, (readonly [string, Kind])[]>();
  for (const entry of SPEC) {
    const group = entry[0].split('.')[0] ?? '';
    const list = groups.get(group) ?? [];
    groups.set(group, [...list, entry]);
  }

  const currentValue = (key: string): unknown => draft.has(key) ? draft.get(key) : getValue(snapshot.data.config, key);
  const locked = (key: string): boolean => {
    const source = snapshot.data.sources[key];
    return source === 'environment' || source === 'override';
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      {snapshot.data.warnings.length > 0 ? (
        <Panel title="警告">
          {snapshot.data.warnings.map((warning) => <p key={warning} className="muted">{warning}</p>)}
        </Panel>
      ) : null}

      {[...groups.entries()].map(([group, entries]) => (
        <Panel key={group} title={GROUP_LABELS[group] ?? group}>
          {entries.map(([key, kind]) => (
            <ConfigField
              key={key}
              label={key}
              kind={kind}
              value={currentValue(key)}
              locked={locked(key)}
              source={snapshot.data.sources[key] ?? 'default'}
              onChange={(value) => {
                const next = new Map(draft);
                next.set(key, value);
                setDraft(next);
              }}
            />
          ))}
        </Panel>
      ))}

      <div className="filter-bar" style={{ position: 'sticky', bottom: 0, background: 'var(--surface)', paddingTop: 'var(--space-3)' }}>
        {draft.size > 0 ? <Badge tone="warn">未保存变更 {draft.size}</Badge> : <span className="faint">没有未保存的变更</span>}
        {confirming ? (
          <>
            <span className="muted">保存 {draft.size} 项变更到 config.yaml？</span>
            <Button variant="primary" disabled={save.isPending} onClick={() => save.mutate()}>确认保存</Button>
            <Button variant="ghost" onClick={() => setConfirming(false)}>取消</Button>
          </>
        ) : (
          <Button variant="primary" disabled={draft.size === 0 || save.isPending} onClick={() => setConfirming(true)}>保存</Button>
        )}
        {draft.size > 0 ? <Button variant="ghost" onClick={() => setDraft(new Map())}>放弃</Button> : null}
      </div>
      {save.isError ? <p className="muted">保存失败：{save.error.message}</p> : null}
    </div>
  );
}

function ConfigField(props: {
  label: string;
  kind: Kind;
  value: unknown;
  locked: boolean;
  source: string;
  onChange: (value: unknown) => void;
}) {
  const { label, kind, value, locked, source, onChange } = props;
  return (
    <div className="row" style={{ justifyContent: 'space-between' }}>
      <div className="row" style={{ gap: 'var(--space-2)' }}>
        <code>{label}</code>
        {source !== 'default' ? <Badge tone="neutral">{source}</Badge> : null}
        {locked ? <Badge tone="warn">锁定</Badge> : null}
      </div>
      <FieldControl kind={kind} value={value} disabled={locked} onChange={onChange} />
    </div>
  );
}

function FieldControl({ kind, value, disabled, onChange }: { kind: Kind; value: unknown; disabled: boolean; onChange: (value: unknown) => void }) {
  if (kind === 'boolean') {
    return (
      <input
        type="checkbox"
        checked={value === true}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
    );
  }
  if (kind === 'featureMode') {
    return (
      <select value={String(value ?? 'off')} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        <option value="off">off</option>
        <option value="shadow">shadow</option>
        <option value="on">on</option>
      </select>
    );
  }
  if (kind === 'summaryStrategy') {
    return (
      <select value={String(value ?? 'lesson-first')} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        <option value="lesson-first">lesson-first</option>
        <option value="first-line">first-line</option>
      </select>
    );
  }
  if (kind === 'stringArray') {
    return (
      <input
        style={{ minWidth: 220 }}
        value={Array.isArray(value) ? value.join(', ') : ''}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value.split(',').map((item) => item.trim()).filter((item) => item.length > 0))}
      />
    );
  }
  if (kind === 'regexArray') {
    return (
      <textarea
        rows={2}
        style={{ minWidth: 260 }}
        value={Array.isArray(value) ? value.join('\n') : ''}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value.split('\n').map((item) => item.trim()).filter((item) => item.length > 0))}
      />
    );
  }
  if (kind === 'positiveInt' || kind === 'optionalInt' || kind === 'unitInterval') {
    return (
      <input
        type="number"
        style={{ maxWidth: 140 }}
        value={value === null || value === undefined ? '' : String(value)}
        min={kind === 'unitInterval' ? 0 : kind === 'positiveInt' ? 1 : 0}
        max={kind === 'unitInterval' ? 1 : undefined}
        step={kind === 'unitInterval' ? 0.01 : 1}
        disabled={disabled}
        onChange={(event) => {
          const raw = event.target.value;
          if (raw === '') {
            onChange(kind === 'optionalInt' ? null : undefined);
            return;
          }
          onChange(Number(raw));
        }}
      />
    );
  }
  return (
    <input
      style={{ minWidth: 220 }}
      value={typeof value === 'string' ? value : ''}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}
