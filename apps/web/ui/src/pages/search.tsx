import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Alert, Button, Card, Col, Flex, Input, List, Progress, Radio, Row, Select, Space, Switch, Tag, Typography } from 'antd';
import { DownloadOutlined, SearchOutlined } from '@ant-design/icons';
import { api } from '../lib/api';
import { useOverlay } from '../components/overlays';
import { downloadFile, EmptyState, Kv, StatusBadge } from '../components/ui';

interface SearchItem {
  id: string;
  status: string;
  type: string;
  title: string;
  summary: string;
  excerpt: string;
  score: number;
  lexicalScore?: number;
  semanticScore?: number;
  matchReason: string[];
  source: string;
}

interface SearchResponse {
  query: string;
  scope: string;
  semanticMode: string;
  semanticAvailable: boolean;
  degraded: boolean;
  items: SearchItem[];
  excluded?: { items: SearchItem[]; total: number };
  note: string;
}

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const includeDraft = params.get('includeDraft') === 'true';
  const semantic = params.get('semantic') ?? 'on';
  const scopeParam = params.get('scope') ?? 'all';
  const scopeIdParam = params.get('scopeId') ?? '';
  const { toast } = useOverlay();
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const lastResult = useRef<SearchResponse | null>(null);
  const [qText, setQText] = useState(q);
  const [projectOptions, setProjectOptions] = useState<readonly (readonly [string, string])[]>([]);

  useEffect(() => {
    api.get<{ items: { id: string; name: string }[] }>('/api/projects')
      .then((data) => setProjectOptions((data.items ?? []).map((p) => [`project:${p.id}`, `项目：${p.name}`] as const)))
      .catch(() => setProjectOptions([]));
  }, []);

  const scopeValue = scopeParam === 'global' || scopeParam === 'all' ? scopeParam : `project:${scopeIdParam}`;

  const run = async (overrides?: { q?: string; semantic?: string; includeDraft?: boolean; scope?: string }): Promise<void> => {
    const query = (overrides?.q ?? qText).trim();
    if (query === '') return;
    const sem = overrides?.semantic ?? semantic;
    const draft = overrides?.includeDraft ?? includeDraft;
    const scopeValueNow = overrides?.scope ?? scopeValue;
    const scopeParams: Record<string, string> = scopeValueNow === 'all'
      ? { scope: 'all' }
      : scopeValueNow === 'global'
        ? { scope: 'global' }
        : { scope: 'project', scopeId: scopeValueNow.slice('project:'.length) };
    const searchQuery = new URLSearchParams({ q: query, semantic: sem, explain: 'true', ...scopeParams, ...(draft ? { includeDraft: 'true' } : {}) });
    setParams(new URLSearchParams(searchQuery));
    setBusy(true);
    setError(null);
    const started = performance.now();
    try {
      const data = await api.get<SearchResponse>(`/api/search?${searchQuery.toString()}`);
      setElapsed(Math.round(performance.now() - started));
      setResult(data);
      lastResult.current = data;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (q !== '') void run({ q });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 首次进入按 URL 参数执行
  }, []);

  const excluded = result?.excluded?.items ?? [];
  const poolSize = (result?.items.length ?? 0) + (result?.excluded?.total ?? 0);

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Flex gap={12} wrap align="center">
        <Input
          size="large"
          placeholder="输入查询词，例如：sqlite 并发 锁"
          value={qText}
          onChange={(event) => setQText(event.target.value)}
          onPressEnter={() => void run()}
          style={{ flex: 1, minWidth: 260 }}
          prefix={<SearchOutlined style={{ opacity: 0.5 }} />}
        />
        <Select
          size="large"
          style={{ width: 200 }}
          value={scopeValue}
          options={[['all', '全部范围'], ['global', '全局（global）'], ...projectOptions].map(([value, label]) => ({ value, label }))}
          onChange={(value) => void run({ scope: value })}
          title="调试台默认全部范围；Agent 侧无项目上下文时只搜 global"
        />
        <Button size="large" type="primary" loading={busy} onClick={() => void run()}>检索</Button>
      </Flex>

      <Flex gap={12} align="center" wrap>
        <Typography.Text type="secondary" style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11 }}>semantic_mode</Typography.Text>
        <Radio.Group
          size="small"
          value={semantic}
          optionType="button"
          options={['off', 'shadow', 'on']}
          onChange={(event) => void run({ semantic: event.target.value })}
        />
        <Tag>k: 10</Tag>
        <Tag>equal-weight RRF</Tag>
        <Space size={8}>
          <Switch size="small" checked={includeDraft} onChange={(checked) => void run({ includeDraft: checked })} />
          <Typography.Text type="secondary" style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11 }}>include_draft（结果标记并降权）</Typography.Text>
        </Space>
        <div style={{ flex: 1 }} />
        {result !== null ? (
          <Typography.Text type="secondary" style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11 }}>
            耗时 {elapsed}ms · {result.semanticAvailable ? 'hybrid RRF' : 'FTS5 词法'}{result.degraded ? '（降级）' : ''}
          </Typography.Text>
        ) : null}
      </Flex>

      <Row gutter={16}>
        <Col xs={24} lg={16}>
          <Card
            title={result !== null ? `召回结果 ${result.items.length} / 候选池 ${poolSize}` : '召回结果'}
            extra={<Space><Typography.Text type="secondary" style={{ fontSize: 11 }}>词法 FTS</Typography.Text><Typography.Text type="secondary" style={{ fontSize: 11 }}>语义 SEM</Typography.Text><Typography.Text type="secondary" style={{ fontSize: 11 }}>融合 RRF</Typography.Text></Space>}
          >
            {busy
              ? <Card loading />
              : error !== null
                ? <Alert type="error" showIcon message={`检索失败：${error}`} />
                : result === null
                  ? <EmptyState text="输入查询词开始调试召回" />
                  : result.items.length === 0
                    ? <EmptyState text="没有命中结果" />
                    : (
                      <List
                        dataSource={result.items}
                        renderItem={(item, index) => (
                          <List.Item>
                            <Flex gap={12} align="flex-start" style={{ width: '100%' }}>
                              <Tag color={index === 0 ? 'blue' : 'default'} style={{ borderRadius: 6 }}>{index + 1}</Tag>
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <Space size={8} wrap>
                                  <Link to={`/memories/${item.id}`}><b style={{ fontSize: 14 }}>{item.title || item.id}</b></Link>
                                  <StatusBadge status={item.status} />
                                  <Typography.Text type="secondary" style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11 }}>{item.id}</Typography.Text>
                                </Space>
                                {item.summary ? <div style={{ fontSize: 12, opacity: 0.75, marginTop: 4 }}>{item.summary}</div> : null}
                                {item.excerpt ? <div style={{ fontSize: 12, opacity: 0.5, marginTop: 2 }}>{item.excerpt}{item.excerpt.length >= 160 ? '…' : ''}</div> : null}
                                <div style={{ fontSize: 12, opacity: 0.75, marginTop: 4 }}>命中词：{(item.matchReason ?? []).join(' · ') || '—'}</div>
                              </div>
                              <div style={{ width: 220, display: 'flex', flexDirection: 'column', gap: 5 }}>
                                {([
                                  ['FTS', item.lexicalScore ?? item.score, '#8FAFD8'],
                                  ['SEM', item.semanticScore ?? null, '#E8BC62'],
                                  ['RRF', item.score, '#6FBEA4'],
                                ] as const).map(([k, v, c]) => (
                                  <Flex key={k} gap={6} align="center">
                                    <Tag style={{ width: 44, textAlign: 'center', margin: 0 }}>{k}</Tag>
                                    <Progress percent={v === null ? 0 : Math.round(Math.min(1, v) * 100)} showInfo={false} size="small" strokeColor={c} style={{ flex: 1 }} />
                                    <Typography.Text type="secondary" style={{ width: 46, textAlign: 'right', fontFamily: 'JetBrains Mono, monospace', fontSize: 11 }}>{v === null ? '降级' : Number(v).toFixed(2)}</Typography.Text>
                                  </Flex>
                                ))}
                              </div>
                            </Flex>
                          </List.Item>
                        )}
                      />
                    )}
          </Card>
        </Col>

        <Col xs={24} lg={8}>
          <Space direction="vertical" size={16} style={{ width: '100%' }}>
            <Card title="召回解释 / TRACE" size="small">
              <Kv rows={[
                ['请求', 'memory_search · web'], ['检索', 'FTS5（BM25 词项加权）'], ['降级', '语义不可用时自动纯词法'], ['审计', 'recall 事件可回放'],
              ]} />
            </Card>
            <Card title="纳入 / 排除" size="small">
              {result === null
                ? <Typography.Text type="secondary" style={{ fontSize: 12 }}>执行检索后展示逐条原因。</Typography.Text>
                : (
                  <>
                    <Typography.Text strong style={{ fontSize: 12 }}>纳入 {result.items.length} 条</Typography.Text>
                    {result.items.slice(0, 3).map((i) => (
                      <div key={i.id} style={{ background: 'rgba(92,90,86,.06)', borderRadius: 6, padding: '10px 12px', marginTop: 6 }}>
                        <div style={{ fontSize: 12 }}><b>{i.title || i.id}</b></div>
                        <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11, opacity: 0.6 }}>{i.id}</div>
                        <div style={{ fontSize: 11, opacity: 0.5 }}>{(i.matchReason ?? []).join(' · ') || '词法命中'} · RRF 排名 {result.items.indexOf(i) + 1}</div>
                      </div>
                    ))}
                    <Typography.Text strong style={{ fontSize: 12, display: 'block', marginTop: 10 }}>排除 {excluded.length} 条（透明可查）</Typography.Text>
                    {excluded.length === 0
                      ? <Typography.Text type="secondary" style={{ fontSize: 11 }}>无排除项</Typography.Text>
                      : excluded.slice(0, 3).map((i) => (
                        <div key={i.id} style={{ background: 'rgba(92,90,86,.06)', borderRadius: 6, padding: '10px 12px', marginTop: 6 }}>
                          <div style={{ fontSize: 12 }}><b>{i.title || i.id}</b></div>
                          <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11, opacity: 0.6 }}>{i.id}</div>
                          <div style={{ fontSize: 11, opacity: 0.5 }}>{i.status === 'draft' ? 'draft 未确认 —— 默认不进入召回（include_draft 可见并降权）' : '词法 / 语义相关度未进入前 k —— 见候选池对比'}</div>
                        </div>
                      ))}
                  </>
                )}
            </Card>
            <Card size="small" style={{ background: 'rgba(92,90,86,.05)', borderColor: 'var(--ant-color-primary, #5C5A56)' }}>
              <Typography.Text strong style={{ fontSize: 13 }}>权重与降级</Typography.Text>
              <div style={{ fontSize: 12, opacity: 0.75, lineHeight: 1.6, margin: '8px 0 12px' }}>
                {result !== null
                  ? `${result.note} · semantic_mode=${result.semanticMode} · semanticAvailable=${result.semanticAvailable} · scope=${result.scope}`
                  : 'equal-weight RRF（词法 0.5 / 语义 0.5）。语义不可用时自动降级纯 FTS5 并记录降级审计。include_draft 打开时结果标记并降权（×0.5）。'}
              </div>
              <Button
                icon={<DownloadOutlined />}
                onClick={() => {
                  const last = lastResult.current;
                  if (last === null) { toast('warn', '暂无结果', '先执行一次检索'); return; }
                  downloadFile('taga-search-trace.json', JSON.stringify(last, null, 2), 'application/json');
                  toast('ok', '已下载调试 JSON', '包含召回结果与纳入/排除说明');
                }}
              >
                导出调试 JSON
              </Button>
            </Card>
          </Space>
        </Col>
      </Row>
    </Space>
  );
}
