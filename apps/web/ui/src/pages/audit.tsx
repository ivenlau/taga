import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { Button, Card, Col, Flex, Row, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DownloadOutlined } from '@ant-design/icons';
import { api, type Page } from '../lib/api';
import { useOverlay } from '../components/overlays';
import { downloadFile, fmtTime, Kv } from '../components/ui';
import { FilterBar, ListPagination, ListShell, type FilterSelect } from '../components/list-kit';

interface AuditRecord {
  eventType: string;
  actor: string;
  actorId?: string;
  subjectType: string;
  subjectId: string;
  occurredAt: string;
  reason?: string;
  eventHash: string;
  payload?: Record<string, unknown>;
}

export function AuditPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const actor = params.get('actor') ?? '';
  const action = params.get('action') ?? '';
  const subject = params.get('subject') ?? '';
  const days = params.get('days') ?? '';
  const since = params.get('since') ?? '';
  const offset = Math.max(0, Number(params.get('offset') ?? '0') || 0);
  const limit = Math.max(1, Number(params.get('limit') ?? '20') || 20);
  const { toast } = useOverlay();
  const [selected, setSelected] = useState<AuditRecord | null>(null);

  const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (actor !== '') query.set('actor', actor);
  if (action !== '') query.set('eventType', action);
  if (subject !== '') query.set('subject', subject);
  if (since !== '') query.set('since', since);

  const audit = useQuery({
    queryKey: ['audit', query.toString()],
    queryFn: () => api.get<Page<AuditRecord>>(`/api/audit?${query.toString()}`),
    placeholderData: keepPreviousData,
  });

  const patch = (changes: Record<string, string | null>): void => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value === '') next.delete(key);
      else next.set(key, value);
    }
    setParams(next);
    setSelected(null);
  };

  const selects: FilterSelect[] = [
    { key: 'actor', label: 'actor', value: actor, options: ['user', 'agent', 'system', 'daemon'].map((a) => [a, a] as const), onChange: (value) => patch({ actor: value, offset: null }) },
    { key: 'action', label: 'action', value: action, options: ['memory', 'lifecycle', 'feedback', 'forget', 'context'].map((a) => [a, a] as const), onChange: (value) => patch({ action: value, offset: null }) },
    {
      key: 'days', label: '时间', value: days,
      options: [['7', '近 7 天'], ['30', '近 30 天']] as const,
      onChange: (value) => patch({
        days: value,
        since: value === '' ? null : new Date(Date.now() - Number(value) * 86_400_000).toISOString(),
        offset: null,
      }),
    },
  ];

  const columns: ColumnsType<AuditRecord> = [
    {
      title: '时间', key: 'time', width: 150,
      render: (_, r) => (
        <Space direction="vertical" size={0}>
          <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11 }}>{fmtTime(r.occurredAt).slice(11)}</span>
          <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 10, opacity: 0.5 }}>{r.occurredAt.slice(0, 10)}</span>
        </Space>
      ),
    },
    {
      title: 'actor', key: 'actor', width: 130,
      render: (_, r) => <Tag color={r.actor === 'daemon' ? 'blue' : r.actor === 'agent' ? 'gold' : 'default'}>{r.actor}{r.actorId ? `/${r.actorId}` : ''}</Tag>,
    },
    {
      title: '事件', key: 'event', render: (_, r) => (
        <>
          <Space size={8}>
            <span className="cell-mono" style={{ fontSize: 12 }} title={r.eventType}>{r.eventType}</span>
            <Tag color={r.eventType.includes('forget') ? 'red' : 'green'}>{r.eventType.includes('forget') ? '已遗忘' : '已留痕'}</Tag>
          </Space>
          <div className="cell-sub" style={{ marginTop: 3 }} title={r.reason}>{r.reason}</div>
          <div className="cell-mono" style={{ opacity: 0.5 }} title={`${r.subjectType}/${r.subjectId}`}>{r.subjectType}/{r.subjectId}</div>
        </>
      ),
    },
    {
      title: '留痕', dataIndex: 'eventHash', width: 110,
      render: (v: string) => <span className="cell-mono" style={{ opacity: 0.5 }}>{v.slice(0, 12)}</span>,
    },
  ];

  return (
    <ListShell
      header={(
        <FilterBar
          searchValue={subject}
          searchPlaceholder="按 memory_id 过滤…"
          onSearch={(value) => patch({ subject: value, offset: null })}
          selects={selects}
          actions={(
            <Button
              icon={<DownloadOutlined />}
              onClick={() => {
                const items = audit.data?.items ?? [];
                const header = ['occurredAt', 'actor', 'eventType', 'subjectType', 'subjectId', 'reason', 'eventHash'];
                const csv = [header.join(',')]
                  .concat(items.map((record) => header.map((key) => `"${String((record as unknown as Record<string, unknown>)[key] ?? '').replace(/"/g, '""')}"`).join(',')))
                  .join('\n');
                downloadFile('taga-audit.csv', csv, 'text/csv;charset=utf-8');
                toast('ok', '已下载审计 CSV', `${items.length} 条 · 可回放`);
              }}
            >
              导出 CSV
            </Button>
          )}
        />
      )}
      pagination={(
        <ListPagination
          total={audit.data?.total ?? 0}
          offset={audit.data?.offset ?? offset}
          limit={audit.data?.limit ?? limit}
          onPage={(next) => patch({ offset: next === 0 ? null : String(next) })}
          onLimit={(next) => patch({ limit: String(next), offset: null })}
        />
      )}
    >

      <Row gutter={16}>
        <Col xs={24} lg={16} style={{ minWidth: 0 }}>
          <Table<AuditRecord>
            rowKey={(r) => r.eventHash}
            size="small"
            columns={columns}
            loading={audit.isPending}
            dataSource={audit.data?.items ?? []}
            pagination={false}
            onRow={(r) => ({ onClick: () => setSelected(r), style: { cursor: 'pointer' } })}
            scroll={{ x: 800 }}
          />
        </Col>
        <Col xs={24} lg={8}>
          <Space direction="vertical" size={16} style={{ width: '100%' }}>
            <Card title="事件详情" size="small">
              {selected === null
                ? <Typography.Text type="secondary" style={{ fontSize: 12 }}>点击左侧事件查看 detail / diff。</Typography.Text>
                : (
                  <>
                    <Kv rows={[
                      ['eventType', selected.eventType], ['actor', `${selected.actor}${selected.actorId ? `/${selected.actorId}` : ''}`],
                      ['subject', `${selected.subjectType}/${selected.subjectId}`], ['occurredAt', selected.occurredAt], ['eventHash', selected.eventHash],
                    ]} />
                    {selected.payload !== undefined && Object.keys(selected.payload).length > 0 ? (
                      <div style={{ background: 'rgba(92,90,86,.06)', borderRadius: 6, padding: '12px 14px', marginTop: 10, fontFamily: 'JetBrains Mono, monospace', fontSize: 11 }}>
                        <div style={{ opacity: 0.5, letterSpacing: 1, marginBottom: 4 }}>PAYLOAD</div>
                        {Object.entries(selected.payload).map(([k, v]) => (
                          <div key={k}>{k}: {typeof v === 'object' ? JSON.stringify(v) : String(v)}</div>
                        ))}
                      </div>
                    ) : null}
                    <div style={{ background: 'rgba(92,90,86,.06)', borderRadius: 6, padding: '12px 14px', marginTop: 10, fontSize: 12 }}>
                      <div style={{ opacity: 0.5, letterSpacing: 1, marginBottom: 4 }}>REASON</div>
                      {selected.reason}
                    </div>
                    {selected.subjectType === 'memory' ? (
                      <Button size="small" style={{ marginTop: 10 }} onClick={() => navigate(`/memories/${selected.subjectId}`)}>查看该记忆 →</Button>
                    ) : null}
                  </>
                )}
            </Card>
            <Card title="审计说明" size="small">
              <div style={{ fontSize: 12, opacity: 0.75, lineHeight: 1.6 }}>审计为追加式记录（actor / request_id / event hash），不提供删除。每次变更保留旧值与原因，可用于追溯与对账；遗忘仅退出召回，Markdown 归档保留。</div>
            </Card>
            <Card title="actor 图例" size="small">
              {([
                ['web（人工 / 工作台）', '#5C5A56'],
                ['daemon（后台整合）', '#8FAFD8'],
                ['agent（Codex / pi …）', '#E8BC62'],
              ] as const).map(([t, c]) => (
                <Flex key={t} gap={9} align="center" style={{ padding: '3px 0' }}>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: c }} />
                  <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 12, opacity: 0.7 }}>{t}</span>
                </Flex>
              ))}
            </Card>
          </Space>
        </Col>
      </Row>
    </ListShell>
  );
}
