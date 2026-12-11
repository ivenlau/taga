import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Col, Flex, List, Radio, Row, Space, Tabs, Tag, Timeline, Typography } from 'antd';
import { EditOutlined, DeleteOutlined } from '@ant-design/icons';
import { api } from '../lib/api';
import { useOverlay } from '../components/overlays';
import { EmptyState, fmtTime, Kv, StatusBadge } from '../components/ui';

interface DedupInfo {
  verdict?: string;
  score?: number;
  bestMatchId?: string;
  mergedText?: string;
}

interface AuditItem {
  eventType: string;
  actor: string;
  actorId?: string;
  occurredAt: string;
  reason?: string;
  eventHash: string;
  payload?: Record<string, unknown>;
}

interface DetailResponse {
  memory: {
    id: string; type: string; status: string; title: string; summary: string;
    scope: { kind: string; id?: string }; projectId?: string | null;
    created: string; updated: string; contentHash: string; sourceTrust: string;
    visibility: string; tags: string[]; supersedes?: string | null;
    usefulCount: number; notUsefulCount: number; reviewCount: number;
    lastRecalled?: string | null;
  };
  path?: string;
  body?: string;
  audit?: AuditItem[];
  related?: { id: string; score: number; reason: string[]; source: string }[];
  dedup?: DedupInfo | null;
}

/**
 * 记忆详情（重构版）：每个数据点只出现一次。
 * 头部 = 身份（徽章）+ 标题/摘要（唯一）+ meta 数字 + 操作；
 * 主栏 tabs = 正文 / 审计（全部·仅召回）/ 关联；侧栏 = 整合判定 + 资料。
 * 整体填满可用高度，正文与侧栏各自内滚。
 */
export function MemoryDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { toast, confirmAction } = useOverlay();
  const [tab, setTab] = useState('body');
  const [auditMode, setAuditMode] = useState<'all' | 'recall'>('all');

  const detail = useQuery({
    queryKey: ['memory', id, 'full'],
    queryFn: () => api.get<DetailResponse>(`/api/memories/${encodeURIComponent(id)}?include=audit,related,dedup`),
    enabled: id !== '',
  });

  if (detail.isPending) return <Alert type="info" message="加载中…" />;
  if (detail.isError) return <Alert type="error" showIcon message={`加载失败：${detail.error.message}`} />;

  const data = detail.data;
  const m = data.memory;
  const audit = data.audit ?? [];
  const recalls = audit.filter((r) => /recall|shadow|context/i.test(r.eventType));
  const auditItems = auditMode === 'all' ? audit : recalls;
  const canPromote = m.status === 'draft' || m.status === 'candidate';
  const canStale = m.status === 'active';
  const canRefresh = m.status === 'stale';

  const act = async (action: string): Promise<void> => {
    try {
      if (action === 'forget') {
        const ok = await confirmAction({
          title: '确认遗忘这条记忆？', sub: `${m.id} · ${m.title}`,
          body: '该记忆将标记为 forgotten 并退出所有默认召回；Markdown 归档保留，审计事件完整记录。此操作需要输入式确认。',
          impact: [`status：${m.status} → forgotten`, '退出上下文拓展包与搜索召回', '审计新增 lifecycle.forget（actor=web）', 'Markdown 归档保留，可追溯'],
          confirmLabel: '确认遗忘', danger: true, typed: 'FORGET',
        });
        if (!ok) return;
        await api.post(`/api/memories/${encodeURIComponent(id)}/transition`, { type: 'forget', confirm: true, reason: 'forgotten via web workbench' });
        toast('ok', '已写入审计', `actor=web · lifecycle.forget · ${id}`, '查看审计');
      } else if (action === 'promote' || action === 'stale' || action === 'refresh') {
        const type = ({ promote: 'activate', stale: 'mark_stale', refresh: 'refresh' } as Record<string, string>)[action]!;
        await api.post(`/api/memories/${encodeURIComponent(id)}/transition`, { type, reason: `${type} via web workbench` });
        toast('ok', '已写入审计', `actor=web · lifecycle.${type} · ${id}`, '查看审计');
      } else if (action.startsWith('fb-')) {
        const kind = action === 'fb-useful' ? 'useful' : 'not_useful';
        await api.post(`/api/memories/${encodeURIComponent(id)}/feedback`, { kind, note: `${kind} via web workbench` });
        toast('ok', '反馈已记录', `actor=web · feedback.${kind} · ${id}`, '查看审计');
      }
      void detail.refetch();
    } catch (error) {
      toast('danger', '操作失败', error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, height: 'calc(100vh - 128px)', overflow: 'hidden' }}>
      {/* ---------- 头部：身份 + 标题/摘要（唯一）+ meta 数字 + 操作 ---------- */}
      <Card style={{ flex: 'none' }}>
        <Space size={8} wrap>
          <StatusBadge status={m.status} />
          <Tag>{m.type}</Tag>
          <Tag>scope: {m.scope?.kind}{m.scope?.id ? `:${m.scope.id}` : ''}</Tag>
          {m.projectId ? <Tag>project: {m.projectId}</Tag> : null}
          <div style={{ flex: 1 }} />
          <Tag color="blue">历史留痕</Tag>
        </Space>
        <Typography.Title level={3} style={{ marginTop: 12, marginBottom: 4 }}>{m.title}</Typography.Title>
        <Typography.Paragraph type="secondary" style={{ marginBottom: 8 }}>{m.summary}</Typography.Paragraph>
        <Space size={8} wrap split={<span style={{ opacity: 0.4 }}>·</span>} style={{ fontFamily: 'JetBrains Mono, Consolas, monospace', fontSize: 11, opacity: 0.65 }}>
          <span>创建 {fmtTime(m.created)}</span>
          <span>更新 {fmtTime(m.updated)}</span>
          <span title={`content-hash ${m.contentHash}`}>hash {(m.contentHash || '').slice(7, 19)}…</span>
          <span>sourceTrust {m.sourceTrust}</span>
          <span>useful {m.usefulCount} / not_useful {m.notUsefulCount}</span>
          <span>review {m.reviewCount}</span>
          <span>visibility {m.visibility}</span>
        </Space>
        <Flex gap={8} wrap style={{ marginTop: 16 }}>
          <Button icon={<EditOutlined />} onClick={() => navigate(`/memories/${m.id}/edit`)}>编辑</Button>
          {canStale ? <Button onClick={() => void act('stale')}>标记 stale</Button> : null}
          {canRefresh ? <Button type="primary" onClick={() => void act('refresh')}>刷新为 active</Button> : null}
          <Button onClick={() => void act('fb-useful')}>反馈 · 有用</Button>
          <div style={{ flex: 1 }} />
          {canPromote ? <Button type="primary" onClick={() => void act('promote')}>晋升为 active</Button> : null}
          {m.status !== 'forgotten' ? <Button danger icon={<DeleteOutlined />} onClick={() => void act('forget')}>遗忘…</Button> : null}
        </Flex>
      </Card>

      {/* ---------- 主体：主栏 tabs（内滚） + 侧栏（内滚） ---------- */}
      <Row gutter={16} style={{ flex: 1, minHeight: 0 }}>
        <Col xs={24} lg={16} style={{ minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <Card styles={{ body: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', paddingTop: 0 } }} style={{ minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            <Tabs
              className="tabs-fill"
              activeKey={tab}
              onChange={setTab}
              items={[
                {
                  key: 'body',
                  label: '正文',
                  children: (
                    <pre style={{ background: 'rgba(120,120,110,.08)', borderRadius: 6, padding: 16, whiteSpace: 'pre-wrap', fontFamily: 'JetBrains Mono, Consolas, monospace', fontSize: 13, lineHeight: 1.7 }}>
                      {data.body ?? m.summary}
                    </pre>
                  ),
                },
                {
                  key: 'audit',
                  label: `审计 ${audit.length}`,
                  children: (
                    <>
                      <Radio.Group
                        size="small"
                        optionType="button"
                        value={auditMode}
                        options={[{ value: 'all', label: '全部' }, { value: 'recall', label: `仅召回 ${recalls.length}` }]}
                        onChange={(event) => setAuditMode(event.target.value as 'all' | 'recall')}
                        style={{ marginBottom: 16 }}
                      />
                      {auditItems.length === 0
                        ? <EmptyState text="暂无审计事件" />
                        : (
                          <Timeline
                            items={auditItems.map((r) => ({
                              color: r.eventType.includes('forget') ? 'red' : 'blue',
                              children: (
                                <div>
                                  <Space size={8} wrap>
                                    <span style={{ fontFamily: 'JetBrains Mono, Consolas, monospace', fontSize: 11, opacity: 0.6 }}>{fmtTime(r.occurredAt)}</span>
                                    <b style={{ fontSize: 13 }}>{r.eventType}</b>
                                    <Tag>{r.actor}{r.actorId ? `/${r.actorId}` : ''}</Tag>
                                  </Space>
                                  {r.reason !== undefined ? <div style={{ fontSize: 12, opacity: 0.65, marginTop: 2 }}>{r.reason}</div> : null}
                                  <div style={{ fontFamily: 'JetBrains Mono, Consolas, monospace', fontSize: 10, opacity: 0.45 }}>hash {r.eventHash}</div>
                                </div>
                              ),
                            }))}
                          />
                        )}
                    </>
                  ),
                },
                {
                  key: 'related',
                  label: '关联记忆',
                  children: (
                    <>
                      {(data.related ?? []).length === 0
                        ? <EmptyState text="暂无词法相关记忆" />
                        : (
                          <List
                            size="small"
                            dataSource={data.related ?? []}
                            renderItem={(rel) => (
                              <List.Item key={rel.id} actions={[<span key="s" style={{ fontFamily: 'JetBrains Mono, Consolas, monospace', color: 'var(--ant-color-warning, #E8BC62)' }}>{Number(rel.score).toFixed(2)}</span>]}>
                                <List.Item.Meta
                                  title={<Link to={`/memories/${rel.id}`} style={{ fontFamily: 'JetBrains Mono, Consolas, monospace', fontSize: 12 }}>{rel.id}</Link>}
                                  description={(rel.reason ?? []).join(' · ')}
                                />
                              </List.Item>
                            )}
                          />
                        )}
                      <Typography.Text type="secondary" style={{ fontSize: 11 }}>词法相关 + 语义相似（daemon 在线时自动融合，离线仅词法）。</Typography.Text>
                    </>
                  ),
                },
              ]}
            />
          </Card>
        </Col>

        <Col xs={24} lg={8} style={{ minHeight: 0, overflowY: 'auto' }}>
          <Space direction="vertical" size={16} style={{ width: '100%' }}>
            {/* 整合判定：数据源独立，保留 */}
            <Card title="整合判定 · consolidation" size="small">
              {data.dedup ? (
                <Space direction="vertical" size={8} style={{ width: '100%' }}>
                  <Space size={8} wrap>
                    <Tag color={data.dedup.verdict === 'merge' ? 'gold' : data.dedup.verdict === 'duplicate' ? 'red' : 'green'}>verdict: {String(data.dedup.verdict)}</Tag>
                    {data.dedup.score !== undefined ? <span className="cell-mono">score {Number(data.dedup.score).toFixed(3)}</span> : null}
                  </Space>
                  {data.dedup.bestMatchId ? <Link to={`/memories/${String(data.dedup.bestMatchId)}`} className="cell-mono">best match: {String(data.dedup.bestMatchId)}</Link> : null}
                  {data.dedup.mergedText ? (
                    <>
                      <Typography.Text type="secondary" style={{ fontSize: 11, letterSpacing: 1 }}>LLM 合并建议（mimo）</Typography.Text>
                      <pre style={{ background: 'rgba(120,120,110,.08)', borderRadius: 6, padding: 12, fontSize: 11, whiteSpace: 'pre-wrap', maxHeight: 200, overflowY: 'auto' }}>{String(data.dedup.mergedText)}</pre>
                    </>
                  ) : null}
                  <Typography.Text type="secondary" style={{ fontSize: 11 }}>0.95+ 判重（确定性）；0.88–0.95 由 LLM 裁决 merge / keep。</Typography.Text>
                </Space>
              ) : <Typography.Text type="secondary" style={{ fontSize: 12 }}>暂无整合判定 · draft 与 active 比对后由 daemon 记录。</Typography.Text>}
            </Card>

            {/* 资料：只放头部没有的字段 */}
            <Card title="资料" size="small">
              <Kv rows={[
                ['tags', (m.tags ?? []).join(', ') || '—'],
                ['supersedes', m.supersedes || '—'],
                ['lastRecalled', m.lastRecalled ? fmtTime(m.lastRecalled) : '—'],
              ]} />
            </Card>
          </Space>
        </Col>
      </Row>
    </div>
  );
}
