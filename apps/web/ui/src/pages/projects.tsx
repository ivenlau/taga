import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Col, Flex, List, Row, Space, Table, Tag, Typography } from 'antd';
import { api } from '../lib/api';
import { useOverlay } from '../components/overlays';
import { EmptyState, fmtTime, Kv } from '../components/ui';
import { ListPagination, ListShell } from '../components/list-kit';

interface Project {
  id: string;
  root: string;
  source: string;
  canonicalKey?: string;
  lastSeenAt?: string;
}

interface Observation {
  id: string;
  sessionId: string;
  taskId?: string;
  kind: string;
  summary: string;
  occurredAt: string;
  memoryIds: string[];
}

export function ProjectsPage() {
  const navigate = useNavigate();
  const { toast } = useOverlay();
  const [obsOffset, setObsOffset] = useState(0);
  const [obsLimit, setObsLimit] = useState(20);

  const projects = useQuery({ queryKey: ['projects'], queryFn: () => api.get<{ items: Project[] }>('/api/projects') });
  const system = useQuery({ queryKey: ['system'], queryFn: () => api.get<{ cursors: number }>('/api/system') });
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => api.get<{ observations: Observation[] }>('/api/sessions') });

  const collect = async (): Promise<void> => {
    try {
      const result = await api.post<{ enqueued: number; agents?: string[] }>('/api/projects/collect', {});
      toast('ok', '已触发采集', `${result.enqueued} 个采集任务入队（${(result.agents ?? []).join(', ')}）`, '查看审计');
    } catch (error) {
      toast('danger', '触发失败', error instanceof Error ? error.message : String(error));
    }
  };

  if (projects.isPending || system.isPending || sessions.isPending) return <Card loading />;
  if (projects.isError || system.isError || sessions.isError) {
    return <Alert type="error" showIcon message={`加载失败：${projects.error?.message ?? system.error?.message ?? sessions.error?.message}`} />;
  }

  const observations = sessions.data.observations;
  const bySession: Record<string, { count: number; last: string }> = {};
  for (const observation of observations) {
    const entry = bySession[observation.sessionId] ?? (bySession[observation.sessionId] = { count: 0, last: '' });
    entry.count += 1;
    if (observation.occurredAt > entry.last) entry.last = observation.occurredAt;
  }
  const dayAgo = new Date(Date.now() - 86_400_000).toISOString();

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Alert type="info" showIcon message="项目身份在运行时解析（优先 git origin，其次规范化路径）；无项目上下文时只召回 global / domain 记忆。" />

      <Row gutter={16}>
        <Col xs={24} lg={16}>
          <Space direction="vertical" size={16} style={{ width: '100%' }}>
            <Card
              title="项目"
              extra={<Space><Typography.Text type="secondary" style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11 }}>git origin / 归一化路径 → 稳定身份</Typography.Text><Typography.Text type="secondary" style={{ fontSize: 11 }}>项目由 git / 路径自动识别，无需手动创建</Typography.Text></Space>}
              styles={{ body: { padding: 0 } }}
            >
              <Table<Project>
                rowKey="id"
                size="small"
                dataSource={projects.data.items}
                locale={{ emptyText: <EmptyState text="尚无项目记录 · 运行 Agent 会话或项目命令后自动登记" /> }}
                pagination={false}
                scroll={{ x: 900 }}
                columns={[
                  { title: 'project_id', dataIndex: 'id', width: 200, render: (v: string) => <span className="cell-mono" title={v}>{v}</span> },
                  { title: '根路径', dataIndex: 'root', width: 260, render: (v: string) => <span className="cell-mono" title={v}>{v}</span> },
                  { title: '识别来源', dataIndex: 'source', width: 110, render: (v: string) => <Tag>{v}</Tag> },
                  { title: 'canonicalKey', dataIndex: 'canonicalKey', render: (v?: string) => <span className="cell-mono" style={{ opacity: 0.6 }} title={v}>{v}</span> },
                  { title: '最近出现', dataIndex: 'lastSeenAt', width: 140, render: (v?: string) => <span className="cell-mono" style={{ opacity: 0.6 }}>{fmtTime(v)}</span> },
                ]}
              />
            </Card>

            <Card
              title="会话观察流（采集预览）"
              extra={<span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11, opacity: 0.6 }}>已脱敏 · 仅本机 · {observations.length} 条</span>}
            >
              <ListShell height={420} pagination={<ListPagination total={observations.length} offset={obsOffset} limit={obsLimit} onPage={setObsOffset} onLimit={(next) => { setObsLimit(next); setObsOffset(0); }} />}>
              {observations.length === 0
                ? <EmptyState text="暂无观察流 · 会话采集走 daemon / agent 适配器" />
                : (
                  <List
                    size="small"
                    dataSource={observations.slice(obsOffset, obsOffset + obsLimit)}
                    pagination={false}
                    renderItem={(obs) => (
                      <List.Item>
                        <List.Item.Meta
                          title={<span style={{ fontSize: 12 }}>{obs.summary}</span>}
                          description={(
                            <Space size={6} wrap>
                              <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11, opacity: 0.6 }}>{fmtTime(obs.occurredAt).slice(5, 16)}</span>
                              <Tag>{obs.kind}</Tag>
                              <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11, opacity: 0.6 }}>{obs.sessionId}{obs.taskId ? ` · ${obs.taskId}` : ''}</span>
                              <Tag color="green">已脱敏</Tag>
                            </Space>
                          )}
                        />
                      </List.Item>
                    )}
                  />
                )}
              </ListShell>
              <Alert type="info" showIcon style={{ marginTop: 12 }} message="观察经敏感值扫描后进入 draft 候选，人工确认后才参与召回。" />
            </Card>
          </Space>
        </Col>

        <Col xs={24} lg={8}>
          <Space direction="vertical" size={16} style={{ width: '100%' }}>
            <Card title="最近会话" size="small" extra={<span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11, opacity: 0.6 }}>{Object.keys(bySession).length} 个会话</span>}>
              {Object.keys(bySession).length === 0
                ? <EmptyState text="暂无会话记录" />
                : Object.entries(bySession).slice(0, 6).map(([sessionId, entry]) => (
                  <Flex key={sessionId} gap={12} align="center" style={{ padding: '10px 0', borderBottom: '1px solid rgba(120,120,110,.12)' }}>
                    <div style={{ width: 28, height: 28, borderRadius: 999, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(232,188,98,.15)', color: '#E8BC62', flex: 'none' }}>⟳</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 12 }}>{sessionId}</div>
                      <div style={{ fontSize: 11, opacity: 0.5 }}>观察 {entry.count} 条 · 最近 {fmtTime(entry.last).slice(5, 16)}</div>
                    </div>
                    <Tag color={entry.last > dayAgo ? 'green' : 'default'}>{entry.last > dayAgo ? '24h 内' : '历史'}</Tag>
                  </Flex>
                ))}
            </Card>
            <Card title="采集与游标" size="small">
              <Kv rows={[
                ['cursor 数', String(system.data.cursors)], ['采集策略', '仅本机 · 不联网 · L2 提醒可关闭'], ['观察上限', 'bounded · 去重 · 可关闭'],
              ]} />
              <Space style={{ marginTop: 12 }}>
                <Button size="small" onClick={() => void collect()}>立即采集…</Button>
                <Button size="small" onClick={() => navigate('/system')}>管理采集源（配置中心）</Button>
              </Space>
              <Alert type="warning" showIcon style={{ marginTop: 12 }} message="采集由 daemon 周期执行；关闭采集源请在配置中心调整 agents.enabled。" />
            </Card>
          </Space>
        </Col>
      </Row>
    </Space>
  );
}
