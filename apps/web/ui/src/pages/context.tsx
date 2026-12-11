import { useRef, useState } from 'react';
import { Alert, Button, Card, Col, Flex, Input, Row, Space, Tag, Typography } from 'antd';
import type { InputRef } from 'antd';
import { CopyOutlined, DownloadOutlined, SendOutlined } from '@ant-design/icons';
import { api } from '../lib/api';
import { useOverlay } from '../components/overlays';
import { downloadFile, EmptyState, fmtTime, Kv } from '../components/ui';

interface PackSection {
  kind: string;
  title: string;
  content: string;
  tokenEstimate: number;
  memoryIds?: string[];
}

interface PackDecision {
  decision: string;
  memoryId?: string;
  budgetBucket?: string;
  reason?: string[];
  score?: number;
}

interface PreviewResponse {
  pack: {
    id: string;
    agentId: string;
    projectId?: string;
    generatedAt: string;
    tokenEstimate: number;
    degraded: boolean;
    truncated?: boolean;
    content?: string;
    sections?: PackSection[];
    decisions?: PackDecision[];
  };
  stats: {
    tokenEstimate: number;
    included: number;
    truncated: number;
    excluded: number;
    buckets?: Record<string, { included: number; truncated: number }>;
  };
  trace?: { packId?: string; nextQueryHint?: string; decisions?: unknown[] };
  source: string;
  stale: boolean;
}

const BUCKET_COLORS = ['#5C5A56', '#8FAFD8', '#E8BC62', '#6FBEA4'];

export function ContextPage() {
  const { toast, confirmAction } = useOverlay();
  const agentRef = useRef<InputRef>(null);
  const projectRef = useRef<InputRef>(null);
  const taskRef = useRef<InputRef>(null);
  const budgetRef = useRef<InputRef>(null);
  const targetRef = useRef<InputRef>(null);
  const [data, setData] = useState<{ result: PreviewResponse; payload: { agentId: string; projectId?: string; task?: string; tokenBudget: number } } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const payload = {
        agentId: agentRef.current?.input?.value.trim() || 'web',
        ...(projectRef.current?.input?.value.trim() ? { projectId: projectRef.current.input.value.trim() } : {}),
        ...(taskRef.current?.input?.value.trim() ? { task: taskRef.current.input.value.trim() } : {}),
        tokenBudget: Number(budgetRef.current?.input?.value) || 1300,
      };
      const result = await api.post<PreviewResponse>('/api/context/preview', payload);
      setData({ result, payload });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const inject = async (): Promise<void> => {
    if (data === null) return;
    const targetPath = targetRef.current?.input?.value.trim() ?? '';
    if (targetPath === '') { toast('warn', '缺少 targetPath', '填写 Agent 指令文件的绝对路径'); return; }
    const ok = await confirmAction({
      title: '注入上下文拓展包到 Agent 指令文件？', sub: targetPath,
      body: '将在目标文件中写入 / 更新 taga:instructions 标记块（重复注入幂等）。这是对项目文件的写操作，需要显式确认。',
      impact: [`target: ${targetPath}`, `pack: ${data.result.pack.id}`, '写入 taga:instructions:begin/end 标记块', '审计新增 context.inject（actor=web）'],
      confirmLabel: '确认注入',
    });
    if (!ok) return;
    try {
      const injected = await api.post<{ injectedPath: string }>('/api/context/inject', {
        confirm: true,
        targetPath,
        agentId: data.payload.agentId,
        ...(data.payload.projectId ? { projectId: data.payload.projectId } : {}),
        ...(data.payload.task ? { task: data.payload.task } : {}),
      });
      toast('ok', '已写入审计', `actor=web · context.inject · ${injected.injectedPath}`, '查看审计');
    } catch (e) {
      toast('danger', '注入失败', e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Card>
        <Flex gap={12} align="center" wrap>
          <div>
            <Typography.Title level={5} style={{ margin: 0 }}>生成上下文拓展包</Typography.Title>
            <Typography.Text type="secondary" style={{ fontSize: 11 }}>确定性 Fast Path · 每次生成写入 context.build 审计 · candidate / draft 默认不进入</Typography.Text>
          </div>
          <div style={{ flex: 1 }} />
          <Input ref={agentRef} defaultValue="codex" style={{ width: 120 }} placeholder="agent" />
          <Input ref={projectRef} defaultValue="taga" style={{ width: 140 }} placeholder="project（可选）" />
          <Input ref={taskRef} style={{ width: 260 }} placeholder="task（可选，用于召回筛选）" />
          <Input ref={budgetRef} defaultValue="1300" style={{ width: 110 }} placeholder="token 预算" />
          <Button type="primary" loading={busy} onClick={() => void run()}>生成</Button>
        </Flex>
      </Card>

      {busy ? <Card loading /> : null}
      {error !== null ? <Alert type="error" showIcon message={`生成失败：${error}`} /> : null}
      {data === null && !busy && error === null ? <Card><EmptyState text="填写参数后点击「生成」" /></Card> : null}

      {data !== null ? (() => {
        const { result, payload } = data;
        const pack = result.pack;
        const stats = result.stats;
        const bucketEntries = Object.entries(stats.buckets ?? {});
        return (
          <Space direction="vertical" size={16} style={{ width: '100%' }}>
            <Card>
              <Flex gap={8} align="center" wrap>
                <Tag style={{ fontFamily: 'JetBrains Mono, monospace' }}>{pack.id}</Tag>
                <Tag>source: {result.source}</Tag>
                {result.stale ? <Tag color="gold">缓存过期</Tag> : <Tag color="green">新鲜</Tag>}
                <div style={{ flex: 1 }} />
                <Button size="small" icon={<CopyOutlined />} onClick={() => {
                  void navigator.clipboard?.writeText(pack.content ?? '');
                  toast('ok', '已复制 Pack 内容', `${stats.included} 条纳入 · ${stats.tokenEstimate} tok`);
                }}
                >
                  复制
                </Button>
                <Button size="small" icon={<DownloadOutlined />} onClick={() => {
                  downloadFile(`taga-context-${pack.id}.json`, JSON.stringify({ pack, stats, trace: result.trace }, null, 2), 'application/json');
                  toast('ok', '已下载调试 JSON', '包含 pack / stats / trace');
                }}
                >
                  导出 JSON
                </Button>
              </Flex>
              <Flex gap={12} align="center" wrap style={{ marginTop: 12 }}>
                <b style={{ fontSize: 12 }}>token 预算</b>
                <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 12 }}>{stats.tokenEstimate} / {payload.tokenBudget}</span>
                {pack.truncated === true ? <Tag color="gold">已截断</Tag> : null}
                <div style={{ flex: 1 }} />
                <Tag color="green">纳入 {stats.included}</Tag>
                <Tag color="gold">截断 {stats.truncated}</Tag>
                <Tag color="red">排除 {stats.excluded}</Tag>
              </Flex>
              <Flex gap={2} style={{ height: 10, borderRadius: 999, overflow: 'hidden', marginTop: 12 }}>
                {bucketEntries.map(([, b], i) => (
                  <div key={i} style={{ flex: Math.max(1, b.included + b.truncated), background: BUCKET_COLORS[i % 4] }} />
                ))}
                <div style={{ flex: 2, background: 'rgba(120,120,110,.15)' }} />
              </Flex>
              <Flex gap={16} wrap style={{ marginTop: 8 }}>
                {bucketEntries.map(([name, b], i) => (
                  <Flex key={name} gap={6} align="center">
                    <span style={{ width: 10, height: 10, borderRadius: 3, background: BUCKET_COLORS[i % 4] }} />
                    <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11, opacity: 0.6 }}>{name} {b.included}/{b.truncated}</span>
                  </Flex>
                ))}
              </Flex>
            </Card>

            <Row gutter={16}>
              <Col xs={24} lg={16}>
                <Space direction="vertical" size={16} style={{ width: '100%' }}>
                  <Card title="Pack 内容 · 每条均标注纳入原因" size="small">
                    {(pack.sections ?? []).length === 0
                      ? <EmptyState text="空 pack：没有匹配该任务的记忆" />
                      : (pack.sections ?? []).map((section, index) => (
                        <Flex key={index} gap={12} style={{ border: '1px solid rgba(120,120,110,.15)', borderRadius: 10, padding: '14px 18px', marginBottom: 10 }}>
                          <div style={{ width: 3, borderRadius: 999, background: 'var(--ant-color-primary, #5C5A56)', alignSelf: 'stretch' }} />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <Flex gap={8} align="center" wrap>
                              <Tag>{section.kind}</Tag>
                              <b style={{ fontSize: 12 }}>{section.title}</b>
                              <div style={{ flex: 1 }} />
                              <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11, opacity: 0.6 }}>{section.tokenEstimate} tok · {(section.memoryIds ?? []).length} 条</span>
                            </Flex>
                            <pre style={{ background: 'rgba(120,120,110,.08)', borderRadius: 6, padding: 12, fontSize: 11, maxHeight: 120, overflow: 'hidden', whiteSpace: 'pre-wrap', marginTop: 8 }}>{section.content}</pre>
                          </div>
                        </Flex>
                      ))}
                  </Card>
                  <Card title="纳入 / 截断 / 排除决策" size="small" styles={{ body: { maxHeight: 420, overflowY: 'auto' } }}>
                    {(pack.decisions ?? []).map((d, index) => (
                      <Flex key={index} gap={10} align="flex-start" style={{ padding: '9px 0', borderBottom: '1px solid rgba(120,120,110,.12)' }}>
                        <Tag color={d.decision === 'included' ? 'green' : d.decision === 'truncated' ? 'gold' : 'red'}>{d.decision}</Tag>
                        <div style={{ flex: 1 }}>
                          <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 12 }}>{d.memoryId || d.budgetBucket || 'section'}</div>
                          <div style={{ fontSize: 11, opacity: 0.5 }}>{(d.reason ?? []).join(' · ')}</div>
                        </div>
                        {d.score !== undefined ? <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11, opacity: 0.6 }}>score {Number(d.score).toFixed(2)}</span> : null}
                      </Flex>
                    ))}
                  </Card>
                </Space>
              </Col>
              <Col xs={24} lg={8}>
                <Space direction="vertical" size={16} style={{ width: '100%' }}>
                  <Card title="生成参数" size="small">
                    <Kv rows={[
                      ['agentId', pack.agentId], ['project', pack.projectId || '—'], ['channel', 'static（preview）'],
                      ['generatedAt', fmtTime(pack.generatedAt)], ['tokenEstimate', String(pack.tokenEstimate)],
                      ['degraded', String(pack.degraded)], ['source', result.source],
                    ]} />
                  </Card>
                  <Card title="注入 Agent 指令" size="small">
                    <Typography.Text type="secondary" style={{ fontSize: 11 }}>targetPath（Agent 指令文件绝对路径）</Typography.Text>
                    <Input ref={targetRef} style={{ marginTop: 4 }} placeholder="例如 D:\projects\taga\AGENTS.md" />
                    <div style={{ fontSize: 11, opacity: 0.6, margin: '8px 0 12px' }}>仅维护 taga:instructions:begin/end 标记块，重复注入幂等。写文件需显式确认，写入后留 context.inject 审计。</div>
                    <Button type="primary" size="small" icon={<SendOutlined />} onClick={() => void inject()}>注入到 Agent 指令…</Button>
                  </Card>
                  <Card size="small" style={{ background: 'rgba(92,90,86,.05)', borderColor: 'var(--ant-color-primary, #5C5A56)' }}>
                    <Typography.Text strong style={{ fontSize: 13 }}>可追溯</Typography.Text>
                    <div style={{ fontSize: 12, opacity: 0.75, lineHeight: 1.6, marginTop: 8 }}>{result.trace?.nextQueryHint ?? ''}</div>
                    <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11, opacity: 0.6, marginTop: 8 }}>trace: {result.trace?.packId ?? pack.id} · {(result.trace?.decisions ?? []).length} 条决策</div>
                  </Card>
                </Space>
              </Col>
            </Row>
          </Space>
        );
      })() : null}
    </Space>
  );
}
