import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, Checkbox, Col, Flex, Input, InputNumber, Radio, Row, Select, Slider, Space, Switch, Tag, Typography } from 'antd';
import { api } from '../lib/api';
import { useOverlay } from '../components/overlays';
import { Kv } from '../components/ui';

const SOURCE_BADGE: Record<string, readonly [string, string]> = {
  default: ['default', '默认值'],
  file: ['blue', 'config.yaml'],
  environment: ['gold', 'env 锁定'],
  override: ['red', '启动参数锁定'],
};

function dottedGet(target: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((cursor, part) => (cursor == null ? undefined : (cursor as Record<string, unknown>)[part]), target);
}

function fmtMs(value: unknown): string {
  if (typeof value !== 'number') return '';
  if (value % 3_600_000 === 0 && value >= 3_600_000) return `= ${value / 3_600_000} 小时`;
  if (value % 60_000 === 0 && value >= 60_000) return `= ${value / 60_000} 分钟`;
  if (value % 1000 === 0 && value >= 1000) return `= ${value / 1000} 秒`;
  return '';
}

interface CfgField {
  key: string;
  label: string;
  help?: string;
  kind: 'readonly' | 'envOnly' | 'boolean' | 'featureMode' | 'unit' | 'int' | 'chips' | 'string';
  nullable?: boolean;
  placeholder?: string;
  hint?: string;
  modelStatus?: boolean;
  options?: string[];
}

interface CfgBlock {
  icon: string;
  title: string;
  desc: string;
  fields: CfgField[];
}

function cfgBlocks(): CfgBlock[] {
  return [
    { icon: '◫', title: '记忆与项目识别', desc: 'Brain 数据目录与项目边界识别策略', fields: [
      { key: 'paths.brain', label: 'Brain 目录', help: 'Markdown 事实源所在目录；迁移需离线操作', kind: 'readonly' },
      { key: 'projectResolution.preferGitRoot', label: '优先 git 根目录', help: '项目根以 git 工作区为准', kind: 'boolean' },
      { key: 'projectResolution.preferGitRemote', label: '优先 git remote', help: '用 origin 地址生成稳定项目 ID', kind: 'boolean' },
      { key: 'projectResolution.markerFile', label: '标记文件', help: '按标记文件识别项目边界', kind: 'string' },
      { key: 'projectResolution.unknownProjectPolicy', label: '未知项目策略', help: '当前固定 global-only', kind: 'readonly' },
    ] },
    { icon: '⌕', title: '检索与语义', desc: 'FTS5 词法 + 可选 BGE-M3 语义融合召回', fields: [
      { key: 'retrieval.semantic.mode', label: '语义模式', help: 'off=纯词法 · shadow=影子对比 · on=融合召回', kind: 'featureMode' },
      { key: 'retrieval.semantic.modelPath', label: '模型路径', help: '本地 Xenova/bge-m3 目录（模型由 daemon 统一加载）', kind: 'string', modelStatus: true },
    ] },
    { icon: 'ⓘ', title: 'LLM', desc: '蒸馏 / 反思 / 合并裁决的模型接入', fields: [
      { key: 'llm.mode', label: 'LLM 模式', help: 'off=确定性回退 · shadow=影子对比 · on=启用', kind: 'featureMode' },
      { key: 'llm.provider', label: 'provider', help: '如 openai-compatible', kind: 'string' },
      { key: 'llm.endpoint', label: 'endpoint', help: 'OpenAI 兼容接口地址', kind: 'string' },
      { key: 'llm.model', label: 'model', help: '模型标识', kind: 'string' },
      { key: 'llm.timeoutMs', label: '超时（ms）', help: '单次调用超时', kind: 'int' },
      { key: 'llm.dailyCap', label: '每日调用上限', help: '留空 = 内置默认 200 次/天；超限自动降级确定性路径', kind: 'int', nullable: true, placeholder: '默认 200' },
      { key: 'llm.dailyTokens', label: '每日 Token 预算', help: '留空 = 内置默认 2,000,000；按输入+输出 token 记账', kind: 'int', nullable: true, placeholder: '默认 2,000,000' },
      { key: 'llm.perConsumerShare', label: '单消费方份额', help: '蒸馏/学习/反思/合并 单链路最多占总预算的比例；1 = 不分桶', kind: 'unit' },
      { key: 'llm.apiKey', label: 'API Key', help: '仅环境变量 TAGA_LLM_API_KEY；密钥不落盘 config.yaml', kind: 'envOnly' },
    ] },
    { icon: '≋', title: '后台整合 · consolidation', desc: '自动晋升、判重与合并裁决', fields: [
      { key: 'consolidation.enabled', label: '启用整合', help: 'daemon 周期扫描并执行晋升 / 判重', kind: 'boolean' },
      { key: 'consolidation.scanIntervalMs', label: '扫描间隔（ms）', help: '周期扫描的间隔', kind: 'int', hint: 'ms' },
      { key: 'consolidation.promotion.minUsefulCount', label: '晋升所需有用次数', help: 'useful ≥ N 自动晋升 active', kind: 'int' },
      { key: 'consolidation.promotion.maxNotUsefulCount', label: '允许无用次数', help: 'not_useful > N 淘汰', kind: 'int' },
      { key: 'consolidation.deduplication.rejectSimilarity', label: '判重阈值', help: '≥ 该相似度判为重复（确定性）', kind: 'unit' },
      { key: 'consolidation.deduplication.mergeSimilarity', label: '合并阈值', help: '≥ 该相似度交 LLM 裁决合并', kind: 'unit' },
    ] },
    { icon: '✂', title: '反思提炼 · reflection', desc: '从记忆组提炼洞见候选', fields: [
      { key: 'reflection.enabled', label: '启用反思', help: 'daemon 周期运行反思任务', kind: 'boolean' },
      { key: 'reflection.intervalMs', label: '反思间隔（ms）', help: '两次反思运行的间隔', kind: 'int', hint: 'ms' },
      { key: 'reflection.windowDays', label: '观察窗口（天）', help: '回看多少天的记忆', kind: 'int' },
      { key: 'reflection.minGroupSize', label: '最小组大小', help: '少于 N 条不构成记忆组', kind: 'int' },
      { key: 'reflection.maxGroups', label: '单次最大组数', help: '每次运行最多提炼多少组', kind: 'int' },
    ] },
    { icon: '▤', title: '学习与 Agent', desc: '学习来源与 Agent 接入', fields: [
      { key: 'learning.allowNetwork', label: '允许网络学习', help: '危险：允许从网络来源学习知识', kind: 'boolean' },
      { key: 'agents.enabled', label: '已启用 Agent', help: '会话采集与指令写入的目标 Agent', kind: 'chips', options: ['claude-code', 'codex', 'pi', 'opencode'] },
      { key: 'agents.writeInstructions', label: '写入 Agent 指令', help: '自动维护 CLAUDE.md / AGENTS.md 记忆块', kind: 'boolean' },
    ] },
    { icon: '◷', title: '采集', desc: '增量采集的时间窗', fields: [
      { key: 'collection.lookbackDays', label: '采集时间窗（天）', help: '早于窗口的会话记录不入库、不蒸馏（游标照常推进）；改小可只关注近期', kind: 'int', placeholder: '默认 7' },
    ] },
  ];
}

export interface ConfigSnapshot {
  config: Record<string, unknown>;
  sources: Record<string, string>;
  warnings: string[];
  raw: string;
  configPath: string;
  env: { llmApiKeySet?: boolean };
}

interface MiningPreview {
  wouldMine: boolean;
  signal: { kind: string; flags?: string[] };
  matchedRejectPattern?: string;
  draft: { title: string; summary: string; facts?: { text: string }[] };
}

export function ConfigTab({ cfg }: { cfg: ConfigSnapshot }) {
  const queryClient = useQueryClient();
  const { toast, confirmAction } = useOverlay();
  const [draft, setDraftState] = useState<Map<string, unknown>>(new Map());
  const [miningResult, setMiningResult] = useState<MiningPreview | null>(null);
  const mining = (cfg.config.mining ?? {}) as Record<string, unknown>;
  const [miningReject, setMiningReject] = useState(((mining.rejectPatterns as string[] | undefined) ?? []).join('\n'));
  const [miningLesson, setMiningLesson] = useState(((mining.lessonLinePatterns as string[] | undefined) ?? []).join('\n'));
  const [miningBuiltin, setMiningBuiltin] = useState(String(mining.builtin ?? true));
  const [miningFactMax, setMiningFactMax] = useState(String(mining.factMaxChars ?? 300));
  const [miningStrategy, setMiningStrategy] = useState(String(mining.summaryStrategy ?? 'lesson-first'));
  const [miningSample, setMiningSample] = useState('');

  const original = (key: string): unknown => {
    const v = dottedGet(cfg.config, key);
    return v === undefined ? null : v;
  };

  const setDraft = (key: string, value: unknown): void => {
    setDraftState((current) => {
      const next = new Map(current);
      const orig = original(key);
      const same = (Array.isArray(value) && Array.isArray(orig))
        ? value.length === orig.length && value.every((item, i) => item === (orig as unknown[])[i])
        : value === orig;
      if (same) next.delete(key);
      else next.set(key, value);
      return next;
    });
  };

  const miningValues = (): Record<string, unknown> => ({
    builtin: miningBuiltin === 'true',
    rejectPatterns: miningReject.split('\n').map((line) => line.trim()).filter(Boolean),
    lessonLinePatterns: miningLesson.split('\n').map((line) => line.trim()).filter(Boolean),
    factMaxChars: Number(miningFactMax) || 300,
    summaryStrategy: miningStrategy,
  });

  const saveAll = async (): Promise<void> => {
    const changes: Record<string, unknown> = {};
    for (const [key, value] of draft.entries()) changes[key] = Number.isNaN(value as number) ? null : value;
    const ok = await confirmAction({
      title: '保存配置变更？',
      body: `将写入 ${cfg.configPath}（写前自动备份 config.yaml.bak），并记录 config.update 审计。`,
      impact: [...draft.entries()].map(([key, value]) => `${key}: ${String(original(key) ?? '空')} → ${String(value ?? '（清空）')}`).slice(0, 8),
      confirmLabel: '确认保存',
    });
    if (!ok) return;
    try {
      await api.put('/api/config', { changes, reason: 'updated via web workbench' });
      toast('ok', '配置已保存', '已备份 config.yaml.bak · 审计 config.update', '查看审计');
      setDraftState(new Map());
      void queryClient.invalidateQueries({ queryKey: ['config'] });
      void queryClient.invalidateQueries({ queryKey: ['system'] });
    } catch (error) {
      toast('danger', '保存失败', error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <>
      <Row gutter={16}>
        <Col xs={24} lg={16}>
          <Space direction="vertical" size={16} style={{ width: '100%' }}>
            {cfg.warnings.length > 0 ? <Alert type="warning" showIcon message={cfg.warnings.join('；')} /> : null}

            {cfgBlocks().map((block) => (
              <Card
                key={block.title}
                size="small"
                title={<Space><span>{block.icon}</span><b>{block.title}</b></Space>}
                extra={<Typography.Text type="secondary" style={{ fontSize: 11 }}>{block.desc}</Typography.Text>}
              >
                {block.fields.map((field) => {
                  const value = field.kind === 'envOnly' ? null : original(field.key);
                  const source = cfg.sources[field.key] ?? 'default';
                  const badge = SOURCE_BADGE[source] ?? SOURCE_BADGE.default!;
                  const locked = source === 'environment' || source === 'override';
                  return (
                    <Row
                      key={field.key}
                      gutter={16}
                      align="middle"
                      style={{ padding: '12px 4px', borderBottom: '1px solid rgba(120,120,110,.12)', ...(draft.has(field.key) ? { background: 'rgba(92,90,86,.06)', borderRadius: 8 } : {}) }}
                    >
                      <Col flex="260px">
                        <div style={{ fontSize: 12 }}>{field.label}</div>
                        <div style={{ fontSize: 11, opacity: 0.55 }}>{field.help ?? ''}</div>
                        {field.modelStatus === true ? (
                          <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11, opacity: 0.6 }}>
                            模型状态：{dottedGet(cfg.config, 'retrieval.semantic.modelPath') ? '已配置路径' : '未配置'} · daemon 持有模型
                          </div>
                        ) : null}
                      </Col>
                      <Col flex="auto">
                        <Flex gap={10} align="center" wrap>
                          <CfgControl field={field} value={value} locked={locked} llmApiKeySet={cfg.env.llmApiKeySet === true} onChange={(v) => setDraft(field.key, v)} />
                          <div style={{ flex: 1 }} />
                          <Tag color={badge[0]}>{badge[1]}</Tag>
                        </Flex>
                      </Col>
                    </Row>
                  );
                })}
              </Card>
            ))}

            <Card size="small" title={<Space><span>⛃</span><b>挖掘规则（L0 过滤）</b></Space>} extra={<Typography.Text type="secondary" style={{ fontSize: 11 }}>正则每行一条 · 配置规则在内置规则之上追加</Typography.Text>}>
              <Row gutter={16}>
                <Col span={12}>
                  <Typography.Text style={{ fontSize: 12 }}>拦截规则 rejectPatterns</Typography.Text>
                  <div style={{ fontSize: 11, opacity: 0.55 }}>命中且段落无产出信号 → 丢弃（叙述开场 / 协议元文本 / changelog 统计 / 代码片段）</div>
                  <Input.TextArea rows={4} style={{ marginTop: 6, fontFamily: 'JetBrains Mono, monospace' }} placeholder="每行一条正则，例如：^(?:The user|Let me )" value={miningReject} onChange={(event) => setMiningReject(event.target.value)} />
                </Col>
                <Col span={12}>
                  <Typography.Text style={{ fontSize: 12 }}>教训行标记 lessonLinePatterns</Typography.Text>
                  <div style={{ fontSize: 11, opacity: 0.55 }}>summary 优先提取命中此标记的行（lesson-first 策略）</div>
                  <Input.TextArea rows={4} style={{ marginTop: 6, fontFamily: 'JetBrains Mono, monospace' }} placeholder="每行一条正则，例如：应该|必须|根因|never|always" value={miningLesson} onChange={(event) => setMiningLesson(event.target.value)} />
                </Col>
              </Row>
              <Flex gap={12} align="center" wrap style={{ marginTop: 12 }}>
                <span style={{ fontSize: 11, opacity: 0.6 }}>内置规则</span>
                <Select size="small" style={{ width: 90 }} value={miningBuiltin} options={[{ value: 'true', label: '启用' }, { value: 'false', label: '停用' }]} onChange={setMiningBuiltin} />
                <span style={{ fontSize: 11, opacity: 0.6 }}>fact 字数上限</span>
                <Input size="small" style={{ width: 90 }} value={miningFactMax} onChange={(event) => setMiningFactMax(event.target.value)} />
                <span style={{ fontSize: 11, opacity: 0.6 }}>summary 策略</span>
                <Select size="small" style={{ width: 150 }} value={miningStrategy} options={[{ value: 'lesson-first', label: 'lesson-first' }, { value: 'first-line', label: 'first-line' }]} onChange={setMiningStrategy} />
                <div style={{ flex: 1 }} />
                <Button
                  type="primary"
                  onClick={async () => {
                    const values = miningValues();
                    try {
                      await api.put('/api/config', {
                        changes: {
                          'mining.builtin': values.builtin,
                          'mining.rejectPatterns': values.rejectPatterns,
                          'mining.lessonLinePatterns': values.lessonLinePatterns,
                          'mining.factMaxChars': values.factMaxChars,
                          'mining.summaryStrategy': values.summaryStrategy,
                        },
                        reason: 'mining rules updated via web workbench',
                      });
                      toast('ok', '挖掘规则已保存', '下次 distill.auto（或 daemon 重启）后生效', '查看审计');
                      void queryClient.invalidateQueries({ queryKey: ['config'] });
                    } catch (error) {
                      toast('danger', '保存失败', error instanceof Error ? error.message : String(error));
                    }
                  }}
                >
                  保存规则
                </Button>
              </Flex>
              <div style={{ marginTop: 14, borderTop: '1px solid rgba(120,120,110,.12)', paddingTop: 12 }}>
                <Flex align="center" gap={12}>
                  <b style={{ fontSize: 13 }}>试跑沙盒</b>
                  <div style={{ flex: 1 }} />
                  <span style={{ fontSize: 11, opacity: 0.6 }}>未保存的规则也生效</span>
                  <Button
                    onClick={async () => {
                      const text = miningSample.trim();
                      if (text === '') { toast('warn', '内容为空', '先粘贴一段要试跑的文本'); return; }
                      try {
                        const data = await api.post<{ preview: MiningPreview }>('/api/mining/test', { text, ...miningValues() });
                        setMiningResult(data.preview);
                      } catch (error) {
                        toast('danger', '试跑失败', error instanceof Error ? error.message : String(error));
                      }
                    }}
                  >
                    试跑
                  </Button>
                </Flex>
                <Input.TextArea rows={4} style={{ marginTop: 8 }} placeholder="粘贴一段会话文本，看命中规则 / 是否拦截 / 生成的候选草稿…" value={miningSample} onChange={(event) => setMiningSample(event.target.value)} />
                <div style={{ marginTop: 8 }}>
                  {miningResult === null
                    ? <span style={{ fontSize: 12, opacity: 0.55 }}>试跑结果将显示：信号类型、命中规则、是否拦截、草稿标题与摘要。</span>
                    : (
                      <>
                        <Space size={8} wrap style={{ marginBottom: 8 }}>
                          <Tag color={miningResult.wouldMine ? 'green' : 'red'}>{miningResult.wouldMine ? '会挖出候选' : '会被拦截'}</Tag>
                          <Tag>signal: {miningResult.signal.kind}</Tag>
                          <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11, opacity: 0.6 }}>flags: {(miningResult.signal.flags ?? []).join(' · ') || '—'}</span>
                          {miningResult.matchedRejectPattern ? <Tag color="gold" title={miningResult.matchedRejectPattern}>命中拦截规则</Tag> : null}
                        </Space>
                        <pre style={{ background: 'rgba(120,120,110,.08)', borderRadius: 6, padding: 12, fontSize: 12, whiteSpace: 'pre-wrap' }}>{miningResult.draft.title}{'\n'}{miningResult.draft.summary}</pre>
                        {(miningResult.draft.facts ?? []).length > 0 ? (
                          <div style={{ fontSize: 11, opacity: 0.55, marginTop: 6 }}>facts: {(miningResult.draft.facts ?? []).map((fact) => fact.text).join(' | ')}</div>
                        ) : null}
                      </>
                    )}
                </div>
              </div>
            </Card>
          </Space>
        </Col>

        <Col xs={24} lg={8}>
          <Space direction="vertical" size={16} style={{ width: '100%' }}>
            <Card size="small" title="未保存变更" extra={<Tag color="blue">{draft.size}</Tag>}>
              {draft.size === 0
                ? <Typography.Text type="secondary" style={{ fontSize: 12 }}>修改左侧任意配置后在此汇总，统一保存。</Typography.Text>
                : [...draft.entries()].map(([key, value]) => (
                  <div key={key} style={{ padding: '6px 0', borderBottom: '1px solid rgba(120,120,110,.12)' }}>
                    <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 12 }}>{key}</div>
                    <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11, opacity: 0.6 }}>{String(original(key) ?? '空')} → <b style={{ color: '#E8BC62' }}>{value === null ? '（清空）' : String(value)}</b></div>
                  </div>
                ))}
            </Card>
            <Card size="small" title="配置来源与优先级">
              <Kv rows={[['优先级', 'override > env > yaml > default'], ['写入目标', cfg.configPath]]} />
              <Space size={8} wrap style={{ marginTop: 6 }}>
                {Object.values(SOURCE_BADGE).map(([color, label]) => <Tag key={label} color={color}>{label}</Tag>)}
              </Space>
              <div style={{ fontSize: 11, opacity: 0.6, marginTop: 8 }}>env / 启动参数锁定的项在 Web 只读（yaml 改了也会被覆盖）。保存前自动备份 config.yaml.bak，全部操作写审计。</div>
            </Card>
            <Card size="small" style={{ background: 'rgba(92,90,86,.05)', borderColor: 'var(--ant-color-primary, #5C5A56)' }}>
              <b style={{ fontSize: 13 }}>生效说明</b>
              <div style={{ fontSize: 12, opacity: 0.75, marginTop: 8 }}>带 ⚙ 的后台参数（扫描间隔 / 反思窗口等）<b>重启 daemon 后生效</b>；检索与 LLM 模式随下次请求生效。</div>
            </Card>
          </Space>
        </Col>
      </Row>

      <Card size="small" style={{ marginTop: 16 }}>
        <Flex gap={12} align="center" wrap>
          <span style={{ flex: 1, fontSize: 12, opacity: 0.75 }}>保存前自动备份 config.yaml.bak 并写入 config.update 审计；⚙ 后台参数需重启 daemon 生效。</span>
          <Button onClick={() => setDraftState(new Map())}>全部放弃</Button>
          <Button type="primary" disabled={draft.size === 0} onClick={() => void saveAll()}>保存…</Button>
        </Flex>
      </Card>
    </>
  );
}

function CfgControl({ field, value, locked, llmApiKeySet, onChange }: {
  field: CfgField;
  value: unknown;
  locked: boolean;
  llmApiKeySet: boolean;
  onChange: (value: unknown) => void;
}) {
  switch (field.kind) {
    case 'readonly':
      return <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 12, maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'inline-block' }}>{String(value ?? '—')}</span>;
    case 'envOnly':
      return llmApiKeySet ? <Tag color="green">已配置</Tag> : <Tag color="red">未配置</Tag>;
    case 'boolean':
      return <Switch size="small" checked={value === true} disabled={locked} onChange={(checked) => onChange(checked)} />;
    case 'featureMode':
      return (
        <Radio.Group
          size="small"
          optionType="button"
          value={String(value ?? 'off')}
          options={['off', 'shadow', 'on']}
          disabled={locked}
          onChange={(event) => onChange(event.target.value)}
        />
      );
    case 'unit':
      return (
        <Flex gap={10} align="center">
          <Slider style={{ width: 150 }} min={0} max={1} step={0.01} value={Number(value ?? 0)} disabled={locked} onChange={(v) => onChange(v)} />
          <InputNumber size="small" style={{ width: 86 }} min={0} max={1} step={0.01} value={Number(value ?? 0)} disabled={locked} onChange={(v) => onChange(v ?? 0)} />
        </Flex>
      );
    case 'int':
      return (
        <Flex gap={8} align="center">
          <InputNumber
            size="small"
            style={{ width: 120 }}
            min={1}
            step={1}
            value={value === null || value === undefined || Number.isNaN(value) ? null : Number(value)}
            placeholder={field.placeholder ?? (field.nullable === true ? '不限' : '')}
            disabled={locked}
            onChange={(v) => onChange(v === null ? (field.nullable === true ? null : Number.NaN) : v)}
          />
          {field.hint === 'ms' ? <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11, opacity: 0.6 }}>{fmtMs(value)}</span> : null}
        </Flex>
      );
    case 'chips':
      return (
        <Checkbox.Group
          value={Array.isArray(value) ? (value as string[]) : []}
          options={field.options ?? []}
          disabled={locked}
          onChange={(values) => onChange(values)}
        />
      );
    default:
      return (
        <Input
          size="small"
          style={{ width: 220 }}
          value={String(value ?? '')}
          disabled={locked}
          onChange={(event) => onChange(event.target.value)}
        />
      );
  }
}
