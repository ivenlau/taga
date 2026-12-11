import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Alert, Button, Card, Col, Flex, Radio, Row, Space, Statistic, Tag, Typography } from 'antd';
import { CheckCircleOutlined, ExclamationCircleOutlined, ExportOutlined, PlusOutlined } from '@ant-design/icons';
import { api } from '../lib/api';
import { useOverlay } from '../components/overlays';
import { useNavCounts } from '../components/shell';
import { downloadFile, EmptyState } from '../components/ui';
import { ChartCard, SERIES, STATUS, StatusColumn, TrendLine, TypeDonut } from '../components/charts';

interface OverviewResponse {
  summary: { total: number; byType: Record<string, number>; byStatus: Record<string, number>; projects: string[] };
  reviewBacklog: { id: string; title: string; status: string; type: string; updated: string }[];
  reviewBacklogCount: number;
  jobs: Record<string, number>;
  index: { memories: number; indexed: number; drift: boolean };
  audit: { total: number; recent: { eventType: string; actor: string; actorId?: string; subjectId: string; occurredAt: string }[] };
}

interface DoctorCheck { name: string; status: string; ok: boolean }

export function OverviewPage() {
  const navigate = useNavigate();
  const { toast } = useOverlay();
  const { setNavCounts } = useNavCounts();

  const overview = useQuery({ queryKey: ['overview'], queryFn: () => api.get<OverviewResponse>('/api/overview') });
  const garden = useQuery({
    queryKey: ['garden', 'brief'],
    queryFn: () => api.get<{ proposals: { status: string }[] }>('/api/garden?brief=true').catch(() => ({ proposals: [] })),
  });
  const doctor = useQuery({
    queryKey: ['system', 'doctor'],
    queryFn: () => api.get<{ checks: DoctorCheck[]; okCount: number }>('/api/system/doctor').catch(() => null),
  });
  const [trendDays, setTrendDays] = useState(30);
  const auditDaily = useQuery({
    queryKey: ['stats', 'audit-daily', trendDays],
    queryFn: () => api.get<{ days: number; items: { day: string; recall: number; writes: number; total: number }[] }>(`/api/stats/audit-daily?days=${trendDays}`),
  });
  const llmUsage = useQuery({
    queryKey: ['llm', 'usage'],
    queryFn: () => api.get<{ today: { calls: number; tokens: number }; days: { day: string; calls: number; tokens: number }[] }>('/api/llm/usage'),
  });

  const pendingGarden = (garden.data?.proposals ?? []).filter((p) => p.status === 'pending').length;
  useEffect(() => {
    if (overview.data !== undefined) setNavCounts(overview.data.reviewBacklogCount, pendingGarden);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 计数随数据变化
  }, [overview.data?.reviewBacklogCount, pendingGarden]);

  if (overview.isPending) return <Card loading />;
  if (overview.isError) return <Alert type="error" message={`加载失败：${overview.error.message}`} />;

  const data = overview.data;
  const recallCount = data.audit.recent.filter((e) => e.eventType.includes('recall')).length;
  const doc = doctor.data ?? null;

  /* ---- 图表数据准备 ---- */
  const typeRows = Object.entries(data.summary.byType ?? {})
    .filter(([, value]) => value > 0)
    .map(([name, value]) => ({ name, value }));
  const STATUS_ORDER = ['draft', 'candidate', 'active', 'stale', 'superseded', 'forgotten'] as const;
  const statusRows = STATUS_ORDER
    .map((name) => ({ name, value: data.summary.byStatus?.[name] ?? 0 }))
    .filter((row) => row.value > 0);
  const statusColor = (name: string): string => (({
    active: STATUS.good,
    draft: STATUS.warning,
    candidate: SERIES[0],
    stale: STATUS.serious,
    superseded: STATUS.neutral,
    forgotten: STATUS.critical,
  } as Record<string, string>)[name] ?? STATUS.neutral);
  const jobStatusColor = (name: string): string => (({
    queued: STATUS.neutral,
    running: SERIES[0],
    succeeded: STATUS.good,
    failed: STATUS.serious,
    dead: STATUS.critical,
    cancelled: STATUS.neutral,
  } as Record<string, string>)[name] ?? STATUS.neutral);
  const trendRows = (auditDaily.data?.items ?? []).flatMap((item) => [
    { x: item.day, series: '召回 recall', value: item.recall },
    { x: item.day, series: '变更 writes', value: item.writes },
  ]);
  const llmDays = [...(llmUsage.data?.days ?? [])].reverse();
  const tokenRows = llmDays.map((day) => ({ x: day.day, series: 'tokens', value: day.tokens }));
  const callRows = llmDays.map((day) => ({ x: day.day, series: 'calls', value: day.calls }));
  const llmRows = [...tokenRows, ...callRows];
  const jobRows = ['queued', 'running', 'succeeded', 'failed', 'dead', 'cancelled']
    .map((name) => ({ name, value: data.jobs[name] ?? 0 }))
    .filter((row) => row.value > 0);

  return (
    <Space direction="vertical" size={24} style={{ width: '100%', minWidth: 0 }}>
      <Flex justify="flex-end" gap={8}>
        <Button
          icon={<ExportOutlined />}
          onClick={() => {
            downloadFile('taga-overview.json', JSON.stringify(data, null, 2), 'application/json');
            toast('ok', '已下载概览报告', `审计 ${data.audit.total} 条 · 记忆 ${data.index.memories} 条`);
          }}
        >
          导出报告
        </Button>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/memories/new')}>新建记忆</Button>
      </Flex>

      <Row gutter={16}>
        <Col xs={24} sm={12} lg={6}>
          <Card><Statistic title="记忆总数" value={data.summary.total ?? 0} suffix={<Typography.Text type="secondary" style={{ fontSize: 12 }}>+{data.index.memories} markdown</Typography.Text>} /></Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card><Statistic title="待审核" value={data.reviewBacklogCount} valueStyle={{ color: 'var(--ant-color-warning, #E8BC62)' }} suffix={<Typography.Text type="secondary" style={{ fontSize: 12 }}>draft {data.summary.byStatus?.draft ?? 0} · candidate {data.summary.byStatus?.candidate ?? 0}</Typography.Text>} /></Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card><Statistic title="花园提案" value={pendingGarden} suffix={<Typography.Text type="secondary" style={{ fontSize: 12 }}>daemon 整合生成</Typography.Text>} /></Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card><Statistic title="今日召回" value={recallCount} suffix={<Typography.Text type="secondary" style={{ fontSize: 12 }}>audit · recall</Typography.Text>} /></Card>
        </Col>
      </Row>

      {/* ---------- 数据分析（图表区） ---------- */}
      <Row gutter={16}>
        <Col xs={24} xl={16} style={{ minWidth: 0 }}>
          <ChartCard
            title={`审计事件趋势 · 近 ${trendDays} 天`}
            extra={(
              <Radio.Group
                size="small"
                optionType="button"
                value={trendDays}
                options={[7, 30, 90].map((d) => ({ value: d, label: `${d} 天` }))}
                onChange={(event) => setTrendDays(event.target.value as number)}
              />
            )}
            columns={[
              { title: '日期', dataIndex: 'x', key: 'x' },
              { title: '系列', dataIndex: 'series', key: 'series' },
              { title: '事件数', dataIndex: 'value', key: 'value' },
            ]}
            rows={trendRows}
            height={280}
          >
            {auditDaily.isPending
              ? <div style={{ paddingTop: 40 }}><Statistic title="" value="" /></div>
              : <TrendLine data={trendRows} colors={[SERIES[0]!, SERIES[1]!]} height={280} />}
          </ChartCard>
        </Col>
        <Col xs={24} xl={8} style={{ minWidth: 0 }}>
          <ChartCard
            title="记忆类型分布"
            columns={[
              { title: '类型', dataIndex: 'name', key: 'name' },
              { title: '数量', dataIndex: 'value', key: 'value' },
              { title: '占比', dataIndex: 'share', key: 'share' },
            ]}
            rows={typeRows.map((row) => ({ ...row, share: `${Math.round((Number(row.value) / Math.max(1, data.summary.total ?? 0)) * 100)}%` }))}
            height={280}
          >
            {typeRows.length === 0
              ? <EmptyState text="暂无记忆" />
              : <TypeDonut data={typeRows} total={data.summary.total ?? 0} />}
          </ChartCard>
        </Col>
      </Row>

      <Row gutter={16}>
        <Col xs={24} lg={8} style={{ minWidth: 0 }}>
          <ChartCard
            title="记忆状态分布"
            columns={[
              { title: '状态', dataIndex: 'name', key: 'name' },
              { title: '数量', dataIndex: 'value', key: 'value' },
            ]}
            rows={statusRows}
            height={240}
          >
            <StatusColumn data={statusRows} colorOf={statusColor} />
          </ChartCard>
        </Col>
        <Col xs={24} lg={8} style={{ minWidth: 0 }}>
          <ChartCard
            title="LLM 用量 · 近 7 日"
            columns={[
              { title: '日期', dataIndex: 'x', key: 'x' },
              { title: '指标', dataIndex: 'series', key: 'series' },
              { title: '值', dataIndex: 'value', key: 'value' },
            ]}
            rows={llmRows}
            height={240}
          >
            <div>
              <div style={{ fontSize: 11, opacity: 0.6, marginBottom: 2 }}>tokens / 日</div>
              <TrendLine data={tokenRows} colors={[SERIES[0]!]} height={150} />
              <div style={{ fontSize: 11, opacity: 0.6, margin: '6px 0 2px' }}>calls / 日</div>
              <TrendLine data={callRows} colors={[SERIES[1]!]} height={60} />
            </div>
          </ChartCard>
        </Col>
        <Col xs={24} lg={8} style={{ minWidth: 0 }}>
          <ChartCard
            title="任务队列状态"
            columns={[
              { title: '状态', dataIndex: 'name', key: 'name' },
              { title: '数量', dataIndex: 'value', key: 'value' },
            ]}
            rows={jobRows}
            height={240}
          >
            <StatusColumn data={jobRows} colorOf={jobStatusColor} />
          </ChartCard>
        </Col>
      </Row>

      <Card
        title="运行健康 · doctor"
        extra={doc !== null
          ? <Space><Tag color="green">{doc.okCount} 项通过</Tag><Tag color="orange">{(doc.checks ?? []).length - doc.okCount} 项需关注</Tag></Space>
          : <Tag color="red">doctor 不可用</Tag>}
      >
        {doc === null
          ? <EmptyState text="doctor 体检不可用（Web 服务异常）" />
          : (
            <Row gutter={[12, 12]}>
              {doc.checks.map((c) => (
                <Col key={c.name} xs={24} sm={12} lg={6}>
                  <Flex align="center" gap={10} style={{ padding: '12px 14px', background: 'rgba(120,120,110,.08)', borderRadius: 6 }}>
                    {c.ok ? <CheckCircleOutlined style={{ color: 'var(--ant-color-success, #6FBEA4)' }} /> : <ExclamationCircleOutlined style={{ color: 'var(--ant-color-warning, #E8BC62)' }} />}
                    <span style={{ flex: 1, fontSize: 13 }}>{c.name}</span>
                    <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11, color: c.ok ? 'var(--ant-color-success, #6FBEA4)' : 'var(--ant-color-warning, #E8BC62)' }}>{c.status}</span>
                  </Flex>
                </Col>
              ))}
            </Row>
          )}
      </Card>
    </Space>
  );
}
