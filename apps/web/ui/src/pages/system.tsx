import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, Checkbox, Col, Flex, Input, List, Row, Select, Space, Statistic, Table, Tabs, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { api, type Page } from '../lib/api';
import { useOverlay } from '../components/overlays';
import { EmptyState, fmtTime, Kv } from '../components/ui';
import { FilterBar, ListPagination, ListShell, type FilterSelect } from '../components/list-kit';
import { ConfigTab, type ConfigSnapshot } from './config-tab';
import { SENSITIVE_RE } from './memory-editor';

const ENV_SNIPPLES = [
  ['TAGA_BRAIN', 'Brain 目录'],
  ['TAGA_SEMANTIC_MODE', 'off / shadow / on'],
  ['TAGA_BGE_M3_MODEL_PATH', 'BGE-M3 模型目录'],
  ['TAGA_LLM_API_KEY', 'LLM 密钥（不落盘）'],
  ['TAGA_LLM_MODE', 'off / shadow / on'],
  ['TAGA_CONSOLIDATION_MODE', 'off / on'],
  ['TAGA_CONSOLIDATION_SCAN_INTERVAL_MS', '整合扫描间隔'],
  ['TAGA_AUTO_PROMOTE_USEFUL_COUNT', '自动晋升有用阈值'],
  ['TAGA_DEDUP_REJECT_SIMILARITY', '判重阈值'],
  ['TAGA_DEDUP_MERGE_SIMILARITY', '合并阈值'],
] as const;

interface SystemResponse {
  brainPath: string;
  memories: number;
  indexed: number;
  jobs: number;
  cursors: number;
  daemon?: { running?: boolean; stale?: boolean; pid?: number };
  runtime?: { version?: string; node?: string; platform?: string; arch?: string };
  semantic: { mode: string; modelPath?: string | null; modelAvailable: boolean; indexStatus?: string };
  llm: { mode: string; provider?: string; endpoint?: string; model?: string; timeoutMs?: number; dailyCap?: number; dailyTokens?: number; perConsumerShare?: number; apiKeySet: boolean };
}

interface JobRow {
  id: string;
  kind: string;
  status: string;
  attempts: number;
  updatedAt: string;
}

interface LlmUsage {
  warning: boolean;
  today: { day: string; calls: number; tokens: number; consumers: Record<string, { calls: number; tokens: number }> };
  days: { day: string; calls: number; tokens: number; warned: boolean }[];
  limits: { dailyCalls: number | null; dailyTokens: number | null };
}

interface DoctorCheck { name: string; status: string; ok: boolean; detail?: string }

export function SystemPage() {
  const [tab, setTab] = useState('ops');

  const sys = useQuery({ queryKey: ['system'], queryFn: () => api.get<SystemResponse>('/api/system') });
  const jobs = useQuery({ queryKey: ['jobs', 'all'], queryFn: () => api.get<Page<JobRow>>('/api/jobs') });
  const cfg = useQuery({ queryKey: ['config'], queryFn: () => api.get<ConfigSnapshot>('/api/config') });
  const usage = useQuery({ queryKey: ['llm', 'usage'], queryFn: () => api.get<LlmUsage>('/api/llm/usage') });

  if (sys.isPending || jobs.isPending || cfg.isPending || usage.isPending) return <Card loading />;
  if (sys.isError || jobs.isError || cfg.isError || usage.isError) {
    return <Alert type="error" showIcon message={`加载失败：${sys.error?.message ?? jobs.error?.message ?? cfg.error?.message ?? usage.error?.message}`} />;
  }

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Flex gap={16} align="center">
        <Tabs
          activeKey={tab}
          onChange={setTab}
          items={[
            { key: 'ops', label: '运行与维护' },
            { key: 'config', label: '配置中心' },
            { key: 'advanced', label: '高级配置' },
          ]}
          style={{ flex: 1 }}
        />
        <Typography.Text type="secondary" style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11 }}>config: {cfg.data.configPath}</Typography.Text>
      </Flex>
      {tab === 'config' ? <ConfigTab cfg={cfg.data} /> : null}
      {tab === 'advanced' ? <AdvancedTab cfg={cfg.data} /> : null}
      {tab === 'ops' ? <OpsTab sys={sys.data} jobs={jobs.data.items} usage={usage.data} onRefresh={() => { void sys.refetch(); void jobs.refetch(); }} /> : null}
    </Space>
  );
}

function UsageRow({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : null;
  const warn = pct !== null && pct >= 80;
  return (
    <div style={{ marginTop: 8 }}>
      <Flex gap={8} align="center">
        <span style={{ fontSize: 12, flex: 1 }}>{label}</span>
        <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 12, ...(warn ? { color: '#E8BC62' } : {}) }}>
          {used.toLocaleString()}{limit ? ` / ${limit.toLocaleString()}` : ''}{pct !== null ? ` · ${pct}%` : ''}
        </span>
      </Flex>
      {limit ? (
        <div style={{ height: 6, borderRadius: 3, background: 'rgba(120,120,110,.15)', overflow: 'hidden', marginTop: 4 }}>
          <div style={{ height: '100%', width: `${pct ?? 0}%`, background: warn ? '#E8BC62' : 'var(--ant-color-primary, #5C5A56)' }} />
        </div>
      ) : null}
    </div>
  );
}

function OpsTab({ sys, jobs, usage, onRefresh }: { sys: SystemResponse; jobs: JobRow[]; usage: LlmUsage; onRefresh: () => void }) {
  const { toast, confirmAction, previewModal } = useOverlay();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState('all');
  const [selected, setSelected] = useState<Map<string, string>>(new Map());
  const [jobQ, setJobQ] = useState('');
  const [jobOffset, setJobOffset] = useState(0);
  const [jobLimit, setJobLimit] = useState(20);

  const statusCounts: Record<string, number> = {};
  for (const job of jobs) statusCounts[job.status] = (statusCounts[job.status] ?? 0) + 1;
  const statusOrder = ['queued', 'running', 'succeeded', 'failed', 'dead', 'cancelled'];
  const jobNeedle = jobQ.trim().toLowerCase();
  const filteredJobs = jobs
    .filter((job) => statusFilter === 'all' || job.status === statusFilter)
    .filter((job) => jobNeedle === '' || job.id.toLowerCase().includes(jobNeedle) || job.kind.toLowerCase().includes(jobNeedle));
  const visibleJobs = filteredJobs.slice(jobOffset, jobOffset + jobLimit);

  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['jobs'] });
    void queryClient.invalidateQueries({ queryKey: ['system'] });
    onRefresh();
  };

  const maintenance = async (kind: 'reindex' | 'vector-rebuild' | 'daemon-restart'): Promise<void> => {
    const prompts = {
      'reindex': {
        title: '重建派生索引？',
        body: '从 Markdown 事实源重建 SQLite / FTS5 索引。派生数据可安全重建，但期间检索结果可能不完整。',
        impact: ['rebuild FTS5 memory index', '审计新增 maintenance.reindex（actor=web）'],
        confirmLabel: '确认重建',
      },
      'vector-rebuild': {
        title: '排队重建语义索引？',
        body: '将 semantic.rebuild 任务入队，由 daemon 执行 bge-m3 / Zvec 重建；期间语义检索降级纯 FTS5。',
        impact: ['enqueue semantic.rebuild', '审计新增 maintenance.vector_rebuild（actor=web）'],
        confirmLabel: '确认排队',
      },
      'daemon-restart': {
        title: '重启 daemon？',
        body: '将停止当前 daemon 进程并重新拉起（systemd / launchd 托管时走服务重启）。期间后台任务暂停，Fast Path 不受影响。',
        impact: ['stop + start daemon', '配置变更随重启生效', '审计新增 daemon.restart（actor=web）'],
        confirmLabel: '确认重启',
      },
    } as const;
    const prompt = prompts[kind];
    const ok = await confirmAction({ title: prompt.title, body: prompt.body, impact: [...prompt.impact], confirmLabel: prompt.confirmLabel });
    if (!ok) return;
    try {
      const result = await api.post<Record<string, unknown>>(`/api/system/${kind}`, { confirm: true });
      toast('ok', kind === 'daemon-restart' ? 'daemon 已重启' : '已写入审计', kind === 'daemon-restart'
        ? `${result.managed === true ? '服务托管重启' : '进程重启'} · pid ${String(result.pid ?? '—')}`
        : `actor=web · ${kind} · 完成`, '查看审计');
      invalidate();
    } catch (error) {
      toast('danger', kind === 'reindex' ? '重建失败' : '操作失败', error instanceof Error ? error.message : String(error));
    }
  };

  const runDoctor = async (): Promise<void> => {
    try {
      const report = await api.get<{ generatedAt: string; okCount: number; total: number; checks: DoctorCheck[]; extra: DoctorCheck[] }>('/api/system/doctor');
      previewModal({
        title: 'doctor · 运行体检',
        sub: `生成于 ${fmtTime(report.generatedAt)} · ${report.okCount}/${report.total} 项通过`,
        content: (
          <>
            <List
              size="small"
              dataSource={[...report.checks, ...report.extra]}
              renderItem={(c) => (
                <List.Item>
                  <List.Item.Meta
                    title={<span style={{ fontSize: 12 }}>{c.name}</span>}
                    description={<span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11 }}>{c.status}{c.detail ? ` · ${c.detail}` : ''}</span>}
                  />
                  <Tag color={c.ok ? 'green' : 'gold'}>{c.ok ? 'ok' : 'check'}</Tag>
                </List.Item>
              )}
            />
          </>
        ),
      });
    } catch (error) {
      toast('danger', 'doctor 失败', error instanceof Error ? error.message : String(error));
    }
  };

  const jobColumns: ColumnsType<JobRow> = [
    {
      title: (
        <Checkbox
          checked={visibleJobs.length > 0 && visibleJobs.every((job) => selected.has(job.id))}
          indeterminate={!visibleJobs.every((job) => selected.has(job.id)) && visibleJobs.some((job) => selected.has(job.id))}
          onChange={() => {
            const allOn = visibleJobs.length > 0 && visibleJobs.every((job) => selected.has(job.id));
            setSelected((current) => {
              const next = new Map(current);
              for (const job of visibleJobs) {
                if (allOn) next.delete(job.id);
                else next.set(job.id, job.status);
              }
              return next;
            });
          }}
        />
      ),
      key: 'sel', width: 40,
      render: (_, job) => (
        <Checkbox
          checked={selected.has(job.id)}
          onChange={() => setSelected((current) => {
            const next = new Map(current);
            if (next.has(job.id)) next.delete(job.id);
            else next.set(job.id, job.status);
            return next;
          })}
        />
      ),
    },
    { title: 'job', dataIndex: 'id', width: 200, render: (v: string) => <span className="cell-mono" title={v}>{v}</span> },
    { title: 'kind', dataIndex: 'kind', width: 140, render: (v: string) => <span className="cell-mono" title={v}>{v}</span> },
    { title: 'status', dataIndex: 'status', width: 100, render: (v: string) => <Tag color={v === 'dead' || v === 'failed' ? 'red' : 'default'}>{v}</Tag> },
    {
      title: '操作', key: 'actions', width: 100, fixed: 'right',
      render: (_, job) => (job.status === 'dead' || job.status === 'failed'
        ? (
          <Button
            size="small"
            onClick={async () => {
              try {
                const result = await api.post<{ nextId: string }>(`/api/jobs/${encodeURIComponent(job.id)}/retry`, {});
                toast('ok', '已写入审计', `actor=web · job.retry → ${result.nextId}`, '查看审计');
                invalidate();
              } catch (error) {
                toast('danger', '重试失败', error instanceof Error ? error.message : String(error));
              }
            }}
          >
            重试
          </Button>
        )
        : null),
    },
  ];

  return (
    <Row gutter={16}>
      <Col xs={24} lg={16}>
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <Card
            title="运行状态"
            extra={(
              <Tag color={sys.daemon?.running === true ? 'green' : sys.daemon?.stale === true ? 'gold' : 'default'}>
                {sys.daemon?.running === true
                  ? `daemon running · pid ${sys.daemon.pid ?? ''}`
                  : sys.daemon?.stale === true ? 'daemon 锁陈旧' : 'daemon 未运行 · Fast Path 可用'}
              </Tag>
            )}
          >
            <Row gutter={16}>
              <Col span={6}><Statistic title="记忆（磁盘）" value={sys.memories} /></Col>
              <Col span={6}><Statistic title="记忆（索引）" value={sys.indexed} /></Col>
              <Col span={6}><Statistic title="任务" value={sys.jobs} /></Col>
              <Col span={6}><Statistic title="游标" value={sys.cursors} /></Col>
            </Row>
            <Kv rows={[
              ['版本', `taga ${sys.runtime?.version ?? '?'} · node ${sys.runtime?.node ?? '?'}`],
              ['平台', `${sys.runtime?.platform ?? '?'} · ${sys.runtime?.arch ?? '?'}`],
              ['绑定', '127.0.0.1（仅本机）'], ['Brain', sys.brainPath],
            ]} />
            <Space style={{ marginTop: 12 }}>
              <Button size="small" onClick={() => void maintenance('daemon-restart')}>重启 daemon…</Button>
              <Button size="small" onClick={() => void runDoctor()}>运行 doctor</Button>
            </Space>
          </Card>

          <Card title="后台任务 Jobs" extra={<span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11, opacity: 0.6 }}>队列持久化于 SQLite · 失败可重试</span>}>
            <ListShell
              height={520}
              header={(
                <FilterBar
                  searchValue={jobQ}
                  searchPlaceholder="搜索 job ID / kind…"
                  onSearch={(value) => { setJobQ(value); setJobOffset(0); }}
                  selects={[{
                    key: 'status', label: '状态', value: statusFilter === 'all' ? '' : statusFilter,
                    options: statusOrder.filter((status) => statusCounts[status] !== undefined).map((status) => [status, `${status}（${statusCounts[status]}）`] as const),
                    onChange: (value) => { setStatusFilter(value === '' ? 'all' : value); setJobOffset(0); },
                  }]}
                  actions={(
                    <>
                      {selected.size > 0 ? <Tag color="blue">已选 {selected.size}</Tag> : null}
                      <Button
                size="small"
                disabled={![...selected.values()].some((status) => ['failed', 'dead', 'cancelled'].includes(status))}
                onClick={async () => {
                  const ids = [...selected.keys()];
                  if (ids.length === 0) return;
                  try {
                    const result = await api.post<{ queued: number; requested: number }>('/api/jobs/rerun', { ids });
                    toast('ok', '已重排失败任务', `${result.queued} 个任务重新入队${result.queued < result.requested ? `（${result.requested - result.queued} 条非失败状态跳过）` : ''}`, '查看审计');
                    setSelected(new Map());
                    invalidate();
                  } catch (error) {
                    toast('danger', '重跑失败', error instanceof Error ? error.message : String(error));
                  }
                }}
              >
                重跑失败任务
              </Button>
              <Button
                size="small"
                danger
                disabled={selected.size === 0}
                onClick={async () => {
                  const ids = [...selected.keys()];
                  if (ids.length === 0) return;
                  const ok = await confirmAction({
                    title: `清除 ${ids.length} 条历史任务？`,
                    sub: ids.slice(0, 3).join(' · ') + (ids.length > 3 ? ' …' : ''),
                    body: '仅删除已完成 / 失败 / 取消的历史任务记录；运行中与排队中的任务自动跳过。审计保留清除记录。',
                    impact: ids.slice(0, 4).map((id) => `${id} → 删除`),
                    confirmLabel: '确认清除',
                    danger: true,
                  });
                  if (!ok) return;
                  try {
                    const result = await api.post<{ removed: number; requested: number }>('/api/jobs/clear', { ids });
                    toast('ok', '已清除历史任务', `删除 ${result.removed} 条${result.removed < result.requested ? `（跳过 ${result.requested - result.removed} 条运行中 / 排队）` : ''}`, '查看审计');
                    setSelected(new Map());
                    invalidate();
                  } catch (error) {
                    toast('danger', '清除失败', error instanceof Error ? error.message : String(error));
                  }
                }}
              >
                清除历史任务…
              </Button>
                    </>
                  )}
                />
              )}
              pagination={<ListPagination total={filteredJobs.length} offset={jobOffset} limit={jobLimit} onPage={setJobOffset} onLimit={(next) => { setJobLimit(next); setJobOffset(0); }} />}
            >
              <Table<JobRow>
              rowKey="id"
              size="small"
              columns={jobColumns}
              dataSource={visibleJobs}
              locale={{ emptyText: <EmptyState text={statusFilter === 'all' ? '暂无任务' : `当前筛选（${statusFilter}）下暂无任务`} /> }}
              pagination={false}
              />
            </ListShell>
          </Card>
        </Space>
      </Col>

      <Col xs={24} lg={8}>
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <Card title="检索与语义" size="small">
            <Kv rows={[
              ['FTS5', 'ok · 词法检索就绪'],
              ['semantic', `${sys.semantic.mode} · ${sys.semantic.modelAvailable ? 'bge-m3 模型就绪' : '模型缺失（自动降级）'}`],
              ['modelPath', sys.semantic.modelPath || '未配置'],
              ['语义索引', sys.semantic.indexStatus ?? '—'],
              ['融合', 'equal-weight RRF（词法 0.5 / 语义 0.5）'],
            ]} />
            <Space style={{ marginTop: 12 }}>
              <Button size="small" onClick={() => void maintenance('reindex')}>重建索引…</Button>
              <Button size="small" onClick={() => void maintenance('vector-rebuild')}>重建向量…</Button>
            </Space>
          </Card>

          <Card title="LLM 与用量" size="small">
            <Space size={8} wrap>
              <Tag color={sys.llm.mode === 'off' ? 'default' : 'gold'}>mode: {sys.llm.mode}</Tag>
              {sys.llm.apiKeySet ? <Tag color="green">API Key 已配置（仅环境变量）</Tag> : <Tag color="red">API Key 未配置</Tag>}
              {usage.warning ? <Tag color="gold">今日预算 ≥80%</Tag> : null}
            </Space>
            <Kv rows={[
              ['provider', sys.llm.provider || '—'], ['endpoint', sys.llm.endpoint || '—'], ['model', sys.llm.model || '—'],
              ['timeoutMs', String(sys.llm.timeoutMs)],
              ['dailyCap', sys.llm.dailyCap ? String(sys.llm.dailyCap) : '默认 200'],
              ['dailyTokens', sys.llm.dailyTokens ? String(sys.llm.dailyTokens) : '默认 2,000,000'],
              ['perConsumerShare', sys.llm.perConsumerShare !== undefined ? String(sys.llm.perConsumerShare) : '默认 0.8'],
            ]} />
            <Typography.Text type="secondary" style={{ fontSize: 11, letterSpacing: 1, display: 'block', marginTop: 8 }}>今日用量 · {usage.today.day}</Typography.Text>
            <UsageRow label="调用次数" used={usage.today.calls} limit={usage.limits.dailyCalls} />
            <UsageRow label="Token（输入+输出）" used={usage.today.tokens} limit={usage.limits.dailyTokens} />
            {Object.keys(usage.today.consumers).length > 0 ? (
              <>
                <Typography.Text type="secondary" style={{ fontSize: 11, letterSpacing: 1, display: 'block', marginTop: 8 }}>消费方分桶</Typography.Text>
                {Object.entries(usage.today.consumers).map(([name, bucket]) => (
                  <Flex key={name} gap={8} style={{ padding: '2px 0' }}>
                    <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 12, flex: 1 }}>{name}</span>
                    <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11, opacity: 0.6 }}>{bucket.calls} 次 · {bucket.tokens.toLocaleString()} tokens</span>
                  </Flex>
                ))}
              </>
            ) : null}
            {usage.days.length > 1 ? (
              <>
                <Typography.Text type="secondary" style={{ fontSize: 11, letterSpacing: 1, display: 'block', marginTop: 8 }}>近 {usage.days.length} 日</Typography.Text>
                {usage.days.map((day) => (
                  <Flex key={day.day} gap={8} style={{ padding: '2px 0' }}>
                    <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 12, flex: 1 }}>{day.day}</span>
                    <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11, opacity: 0.6 }}>{day.calls} 次 · {day.tokens.toLocaleString()} tokens{day.warned ? ' · ⚠ 告警' : ''}</span>
                  </Flex>
                ))}
              </>
            ) : null}
            <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 10, opacity: 0.5, marginTop: 8 }}>LLM 用于观察蒸馏（候选生产）、反思提炼（洞见候选）与整合合并裁决；失败自动回退确定性路径，产出一律进入候选层待审。</div>
          </Card>

          <Card title="安全边界" size="small" style={{ background: 'rgba(92,90,86,.05)', borderColor: 'var(--ant-color-primary, #5C5A56)' }}>
            {['仅绑定 127.0.0.1，无远程访问', '敏感值脱敏贯穿 UI / 日志 / 审计', '高风险操作输入式确认 + 全程留痕', 'Fast Path 不依赖 daemon / LLM / 网络'].map((t) => (
              <Flex key={t} gap={8} style={{ padding: '3px 0' }}>
                <span style={{ fontSize: 12, opacity: 0.8 }}>✓ {t}</span>
              </Flex>
            ))}
          </Card>
        </Space>
      </Col>
    </Row>
  );
}

function AdvancedTab({ cfg }: { cfg: ConfigSnapshot }) {
  const queryClient = useQueryClient();
  const { toast, confirmAction } = useOverlay();
  const [text, setText] = useState(cfg.raw || 'schemaVersion: 4\n');
  const [validation, setValidation] = useState<{ ok: boolean; errors: string[]; warnings: string[] } | null>(null);

  const lines = text.split('\n');

  return (
    <>
      <Row gutter={16}>
        <Col xs={24} lg={16}>
          <Card
            size="small"
            title={<Space><span style={{ fontFamily: 'JetBrains Mono, monospace' }}>config.yaml</span><Tag>高级配置 · 直接编辑配置文档</Tag></Space>}
            extra={<span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11, opacity: 0.6 }}>{lines.length} 行 · {text.length} 字</span>}
            styles={{ body: { padding: 0 } }}
          >
            <Flex>
              <div style={{ padding: '12px 0', fontFamily: 'JetBrains Mono, monospace', fontSize: 12, color: 'var(--ant-color-text-tertiary, #AAA8A2)', textAlign: 'right', userSelect: 'none', minWidth: 48 }}>
                {lines.map((line, index) => (
                  <div key={index} style={{ padding: '3px 12px 3px 18px', ...(SENSITIVE_RE.test(line) ? { background: 'rgba(222,112,101,.12)', color: '#DE7065' } : {}) }}>{index + 1}</div>
                ))}
              </div>
              <Input.TextArea
                spellCheck={false}
                value={text}
                onChange={(event) => { setText(event.target.value); setValidation(null); }}
                style={{ flex: 1, minHeight: 480, resize: 'vertical', fontFamily: 'JetBrains Mono, Consolas, monospace', fontSize: 13, lineHeight: 1.6, borderRadius: 0, border: 'none' }}
              />
            </Flex>
          </Card>
        </Col>
        <Col xs={24} lg={8}>
          <Space direction="vertical" size={16} style={{ width: '100%' }}>
            <Card title="配置优先级" size="small">
              <Kv rows={[['1（最高）', '启动参数 override'], ['2', '环境变量 env'], ['3', 'config.yaml'], ['4（最低）', '内置默认值']]} />
              <div style={{ fontSize: 11, opacity: 0.6 }}>高优先级会覆盖低优先级；env / 启动参数锁定的键不会被本文件覆盖。</div>
            </Card>
            <Card title="环境变量速查" size="small">
              {ENV_SNIPPLES.map(([name, desc]) => (
                <Flex key={name} gap={8} style={{ padding: '4px 0' }}>
                  <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 12, flex: 1 }}>{name}</span>
                  <span style={{ fontSize: 11, opacity: 0.6 }}>{desc}</span>
                </Flex>
              ))}
              <div style={{ fontSize: 11, opacity: 0.6, marginTop: 6 }}>⚠ API Key 等密钥只放环境变量，禁止写入本文件（校验会拦截）。</div>
            </Card>
            <Card title="校验结果" size="small">
              {validation === null
                ? <Typography.Text type="secondary" style={{ fontSize: 12 }}>点击下方「校验」后在此展示解析警告与错误。</Typography.Text>
                : (
                  <>
                    {validation.ok && validation.errors.length === 0 ? <Alert type="success" showIcon message="✓ 解析通过，schemaVersion 4 合法" /> : null}
                    {validation.errors.map((e) => <Alert key={e} type="error" showIcon message={e} style={{ marginTop: 6 }} />)}
                    {validation.warnings.map((w) => <Alert key={w} type="warning" showIcon message={w} style={{ marginTop: 6 }} />)}
                  </>
                )}
            </Card>
          </Space>
        </Col>
      </Row>
      <Card size="small" style={{ marginTop: 16 }}>
        <Flex gap={12} align="center" wrap>
          <span style={{ flex: 1, fontSize: 12, opacity: 0.75 }}>保存前自动备份 config.yaml.bak 并写入 config.update 审计；⚙ 后台参数需重启 daemon 生效。</span>
          <Button onClick={() => { setText(cfg.raw); setValidation(null); }}>放弃更改</Button>
          <Button
            onClick={async () => {
              try {
                setValidation(await api.post<{ ok: boolean; errors: string[]; warnings: string[] }>('/api/config/validate', { text }));
              } catch (error) {
                toast('danger', '校验失败', error instanceof Error ? error.message : String(error));
              }
            }}
          >
            校验
          </Button>
          <Button
            type="primary"
            onClick={async () => {
              const ok = await confirmAction({
                title: '保存配置文档？',
                body: '保存前自动备份 config.yaml.bak；内容会先经 schema 校验与敏感值扫描。',
                impact: ['覆盖写入 config.yaml', '审计新增 config.update（actor=web）', '⚙ 后台参数重启 daemon 后生效'],
                confirmLabel: '确认保存',
              });
              if (!ok) return;
              try {
                await api.put('/api/config/raw', { text, reason: 'updated via web workbench (advanced)' });
                toast('ok', '配置文档已保存', '已备份 config.yaml.bak · 审计 config.update', '查看审计');
                void queryClient.invalidateQueries({ queryKey: ['config'] });
                setValidation(null);
              } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                toast('danger', '保存失败', message);
                setValidation({ ok: false, errors: [message], warnings: [] });
              }
            }}
          >
            保存…
          </Button>
        </Flex>
      </Card>
    </>
  );
}
