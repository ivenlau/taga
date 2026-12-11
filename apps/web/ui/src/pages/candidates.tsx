import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Checkbox, Progress, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { api } from '../lib/api';
import { useOverlay } from '../components/overlays';
import { EmptyState, fmtTime } from '../components/ui';
import { FilterBar, ListPagination, ListShell, type FilterSelect } from '../components/list-kit';

interface CandidateFact { text: string; evidenceIds?: string[]; confidence?: number }

interface CandidateItem {
  id: string; decision: string; decisionReason?: string; decidedAt?: string;
  title: string; summary: string; body: string; memoryType: string;
  confidence?: number; worthLearning?: boolean;
  scopeSuggestion?: { kind: string; id?: string };
  facts?: CandidateFact[];
  entities?: { name: string; type?: string }[];
  causalLinks?: { fromFact?: unknown; toFact?: unknown; relation?: string }[];
  evidenceIds?: string[];
  createdAt?: string;
}

interface CandidateList {
  items: CandidateItem[];
  counts: Record<string, number>;
  total: number;
}

function FactRow({ fact }: { fact: CandidateFact }) {
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
      <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--ant-color-primary, #5C5A56)', marginTop: 6, flex: 'none' }} />
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 12 }}>{fact.text}</div>
        <Typography.Text type="secondary" style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 10 }}>
          evidence: {(fact.evidenceIds ?? []).join(', ') || '—'} · confidence {fact.confidence !== undefined ? Number(fact.confidence).toFixed(2) : '—'}
        </Typography.Text>
      </div>
    </div>
  );
}

export function CandidatesPage() {
  const [params, setParams] = useSearchParams();
  const decision = params.get('decision') ?? 'pending';
  const queryClient = useQueryClient();
  const { toast, confirmAction, previewModal } = useOverlay();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const [limit, setLimit] = useState(20);

  const candidates = useQuery({
    queryKey: ['candidates', decision],
    queryFn: () => api.get<CandidateList>(`/api/candidates${decision === 'all' ? '' : `?decision=${decision}`}`),
  });

  const originOf = (id: string): string => (String(id).includes('reflect') ? '反思' : '蒸馏');

  const refresh = (): void => {
    setSelected(new Set());
    void candidates.refetch();
    void queryClient.invalidateQueries({ queryKey: ['overview'] });
    void queryClient.invalidateQueries({ queryKey: ['memories'] });
  };

  const decideOne = async (item: CandidateItem, isAccept: boolean): Promise<void> => {
    const ok = await confirmAction({
      title: isAccept ? '采纳该知识候选？' : '拒绝该知识候选？',
      sub: item.id,
      body: isAccept
        ? '采纳将生成一条 draft 记忆（进入审核队列，确认后才参与召回），并把候选标记为 accepted。'
        : '拒绝将把候选标记为 rejected 并保留记录（可在筛选里查看，不会生成记忆）。',
      impact: isAccept
        ? [`候选 ${item.id} → decision: accepted`, '生成 draft 记忆（FTS / 语义索引入队）', '审计新增 candidate.accepted（actor=web）']
        : [`候选 ${item.id} → decision: rejected`, '审计新增 candidate.rejected（actor=web）'],
      confirmLabel: isAccept ? '确认采纳' : '确认拒绝',
      danger: !isAccept,
    });
    if (!ok) return;
    try {
      const result = await api.post<{ memory?: { id: string } }>(`/api/candidates/${encodeURIComponent(item.id)}/${isAccept ? 'accept' : 'reject'}`, {
        reason: isAccept ? 'accepted via web workbench' : 'rejected via web workbench',
      });
      if (isAccept) toast('ok', '已采纳为 draft', `${result.memory?.id ?? ''} 待审核确认`, '去审核队列');
      else toast('ok', '已拒绝候选', `${item.id} · 记录保留可追溯`, '查看审计');
      refresh();
    } catch (error) {
      toast('danger', '操作失败', error instanceof Error ? error.message : String(error));
    }
  };

  const runBatch = async (isAccept: boolean): Promise<void> => {
    const all = candidates.data?.items ?? [];
    const ids = [...selected].filter((id) => all.find((x) => x.id === id)?.decision === 'pending');
    const skipped = selected.size - ids.length;
    if (ids.length === 0) return;
    const ok = await confirmAction({
      title: isAccept ? `批量采纳 ${ids.length} 条知识候选？` : `批量拒绝 ${ids.length} 条知识候选？`,
      sub: ids.slice(0, 3).join(' · ') + (ids.length > 3 ? ' …' : ''),
      body: isAccept
        ? '采纳将为每条候选生成 draft 记忆（进入审核队列，确认后才参与召回），并标记为 accepted。'
        : '拒绝将把所选候选标记为 rejected 并保留记录（不会生成记忆）。',
      impact: [
        ...ids.slice(0, 4).map((id) => `${id} → ${isAccept ? 'accepted + draft 记忆' : 'rejected'}`),
        ...(ids.length > 4 ? [`${ids.length - 4} 条同理…`] : []),
        ...(skipped > 0 ? [`跳过 ${skipped} 条非待审项`] : []),
        '审计逐条记录（actor=web）',
      ],
      confirmLabel: isAccept ? '确认批量采纳' : '确认批量拒绝',
      danger: !isAccept,
    });
    if (!ok) return;
    let done = 0;
    let failed = 0;
    for (const id of ids) {
      try {
        await api.post(`/api/candidates/${encodeURIComponent(id)}/${isAccept ? 'accept' : 'reject'}`, {
          reason: isAccept ? 'batch accepted via web workbench' : 'batch rejected via web workbench',
        });
        done += 1;
      } catch {
        failed += 1;
      }
    }
    if (failed === 0) {
      toast('ok', isAccept ? '批量采纳完成' : '批量拒绝完成', `${done} 条${skipped > 0 ? ` · 跳过 ${skipped} 条非待审` : ''}${isAccept ? ' · draft 记忆待审核确认' : ''}`, isAccept ? '去审核队列' : '查看审计');
    } else {
      toast('warn', '批量操作部分失败', `成功 ${done} 条 · 失败 ${failed} 条${skipped > 0 ? ` · 跳过 ${skipped} 条非待审` : ''}`);
    }
    refresh();
  };

  const openPreview = (c: CandidateItem): void => {
    previewModal({
      title: c.title,
      sub: `${c.id} · ${originOf(c.id)} · ${c.memoryType} · confidence ${Number(c.confidence ?? 0.7).toFixed(2)}`,
      content: (
        <>
          <Typography.Paragraph type="secondary">{c.summary}</Typography.Paragraph>
          <pre style={{ background: 'rgba(120,120,110,.08)', borderRadius: 6, padding: 14, whiteSpace: 'pre-wrap', fontSize: 12, maxHeight: '40vh', overflowY: 'auto' }}>{c.body}</pre>
          {(c.facts ?? []).length > 0 ? (
            <>
              <Typography.Text type="secondary" style={{ fontSize: 11, letterSpacing: 1 }}>FACTS · 结构化事实（引用证据）</Typography.Text>
              <Space direction="vertical" size={8} style={{ width: '100%', margin: '6px 0 10px' }}>
                {(c.facts ?? []).map((fact, index) => <FactRow key={index} fact={fact} />)}
              </Space>
            </>
          ) : null}
          {(c.entities ?? []).length > 0 ? (
            <Space size={8} wrap style={{ marginBottom: 10 }}>
              <Typography.Text type="secondary" style={{ fontSize: 11, letterSpacing: 1 }}>ENTITIES</Typography.Text>
              {(c.entities ?? []).map((e) => <Tag key={e.name}>{e.name}{e.type ? ` · ${e.type}` : ''}</Tag>)}
            </Space>
          ) : null}
          {(c.causalLinks ?? []).length > 0 ? (
            <>
              <Typography.Text type="secondary" style={{ fontSize: 11, letterSpacing: 1 }}>CAUSAL LINKS</Typography.Text>
              {(c.causalLinks ?? []).map((l, index) => (
                <div key={index} style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11, opacity: 0.7 }}>{String(l.fromFact)} —[{l.relation}]→ {String(l.toFact)}</div>
              ))}
            </>
          ) : null}
        </>
      ),
    });
  };

  if (candidates.isPending) return <Alert type="info" message="加载中…" />;
  if (candidates.isError) return <Alert type="error" showIcon message={`加载失败：${candidates.error.message}`} />;

  const data = candidates.data;
  const needle = q.trim().toLowerCase();
  const filtered = data.items.filter((c) => needle === '' || c.title.toLowerCase().includes(needle) || c.summary.toLowerCase().includes(needle) || c.id.toLowerCase().includes(needle));
  const safeOffset = offset >= filtered.length ? 0 : offset;
  const visibleItems = filtered.slice(safeOffset, safeOffset + limit);
  const pendingSelected = [...selected].filter((id) => data.items.find((x) => x.id === id)?.decision === 'pending').length;
  const allVisibleSelected = visibleItems.length > 0 && visibleItems.every((c) => selected.has(c.id));

  const selects: FilterSelect[] = [
    {
      key: 'decision', label: '决策', value: decision === 'pending' ? '' : decision,
      options: [
        ['pending', `待审 ${data.counts.pending ?? 0}`],
        ['accepted', `已采纳 ${data.counts.accepted ?? 0}`],
        ['rejected', `已拒绝 ${data.counts.rejected ?? 0}`],
        ['all', `全部 ${data.total}`],
      ] as const,
      onChange: (value) => { setParams(value === '' || value === 'pending' ? {} : { decision: value }); setOffset(0); },
    },
  ];

  const columns: ColumnsType<CandidateItem> = [
    {
      title: (
        <Checkbox
          checked={allVisibleSelected}
          indeterminate={!allVisibleSelected && visibleItems.some((c) => selected.has(c.id))}
          onChange={() => setSelected(allVisibleSelected ? new Set() : new Set(visibleItems.map((c) => c.id)))}
        />
      ),
      key: 'sel',
      width: 40,
      render: (_, c) => (
        <Checkbox
          checked={selected.has(c.id)}
          onClick={(event) => event.stopPropagation()}
          onChange={() => setSelected((current) => {
            const next = new Set(current);
            if (next.has(c.id)) next.delete(c.id);
            else next.add(c.id);
            return next;
          })}
        />
      ),
    },
    {
      title: '决策', key: 'decision', width: 110,
      render: (_, c) => (
        <Space size={4} direction="vertical">
          <Tag color={c.decision === 'accepted' ? 'green' : c.decision === 'rejected' ? 'red' : 'default'}>{c.decision}</Tag>
          <Tag>{originOf(c.id)}</Tag>
        </Space>
      ),
    },
    {
      title: '摘要 / 内容', key: 'title',
      render: (_, c) => (
        <>
          <div className="cell-ellip" style={{ fontWeight: 600 }} title={c.title}>{c.title}</div>
          <div className="cell-sub" title={c.summary}>{c.summary}</div>
        </>
      ),
    },
    { title: '类型', dataIndex: 'memoryType', width: 100, render: (v: string) => <span className="cell-mono">{v}</span> },
    {
      title: '置信度', key: 'confidence', width: 130,
      render: (_, c) => (
        <Space size={6}>
          <Progress percent={Math.round((c.confidence ?? 0.7) * 100)} showInfo={false} size="small" style={{ width: 60 }} />
          <span className="cell-mono">{Number(c.confidence ?? 0.7).toFixed(2)}</span>
        </Space>
      ),
    },
    { title: '创建', dataIndex: 'createdAt', width: 100, render: (v?: string) => <span className="cell-mono">{v ? fmtTime(v).slice(0, 10) : '—'}</span> },
    {
      title: '操作', key: 'actions', width: 150, fixed: 'right',
      render: (_, c) => (c.decision === 'pending'
        ? (
          <Space size={6}>
            <Button size="small" type="primary" onClick={(event) => { event.stopPropagation(); void decideOne(c, true); }}>采纳</Button>
            <Button size="small" danger onClick={(event) => { event.stopPropagation(); void decideOne(c, false); }}>拒绝</Button>
          </Space>
        )
        : <span style={{ fontSize: 11, opacity: 0.6 }}>{c.decision}</span>),
    },
  ];

  return (
    <ListShell
      header={(
        <>
          <FilterBar
            searchValue={q}
            searchPlaceholder="搜索标题 / 摘要 / ID…"
            onSearch={(value) => { setQ(value); setOffset(0); }}
            selects={selects}
            actions={(
              <>
                {selected.size > 0 ? <Tag color="blue">已选 {selected.size}</Tag> : null}
                <Button type="primary" disabled={pendingSelected === 0} onClick={() => void runBatch(true)}>批量采纳</Button>
                <Button danger disabled={pendingSelected === 0} onClick={() => void runBatch(false)}>批量拒绝</Button>
              </>
            )}
          />
          <Alert
            type="info"
            showIcon
            style={{ marginTop: 12 }}
            message={<>候选由蒸馏（观察 → 结构化知识）与反思（记忆组 → 洞见）产出，<b>一律停在待审层</b>；采纳后生成 draft 记忆，经审核队列确认才进入召回。</>}
          />
        </>
      )}
      pagination={<ListPagination total={filtered.length} offset={safeOffset} limit={limit} onPage={setOffset} onLimit={(next) => { setLimit(next); setOffset(0); }} />}
    >
      <Table<CandidateItem>
        rowKey="id"
        size="middle"
        columns={columns}
        dataSource={visibleItems}
        pagination={false}
        locale={{ emptyText: <EmptyState text="暂无候选 · 蒸馏与反思产出会出现在这里" /> }}
        onRow={(c) => ({ onClick: () => openPreview(c), style: { cursor: 'pointer' } })}
        scroll={{ x: 900 }}
      />
    </ListShell>
  );
}
