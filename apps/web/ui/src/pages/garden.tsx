import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Progress, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { api } from '../lib/api';
import { useOverlay } from '../components/overlays';
import { useMemoryPreview } from '../components/memory-preview';
import { useNavCounts } from '../components/shell';
import { EmptyState, fmtTime, StatusBadge } from '../components/ui';
import { FilterBar, ListPagination, ListShell, type FilterSelect } from '../components/list-kit';

interface GardenMemory {
  id: string;
  missing?: boolean;
  role?: string;
  title?: string;
  summary?: string;
  excerpt?: string;
  status?: string;
  type?: string;
  updated?: string;
  usefulCount?: number;
  notUsefulCount?: number;
  contentHash?: string;
}

interface GardenProposalItem {
  id: string;
  category: string;
  status: string;
  suggestedAction: string;
  score: number;
  threshold: number;
  reason: string;
  affectedIds: string[];
  memories?: GardenMemory[];
  llm?: { verdict?: string; score?: number; bestMatchId?: string; mergedText?: string } | null;
  adjudication?: { verdict?: string; reason?: string; mergedText?: string; adjudicated?: boolean } | null;
}

export function GardenPage() {
  const queryClient = useQueryClient();
  const { toast, confirmAction, previewModal } = useOverlay();
  const openMemoryPreview = useMemoryPreview();
  const { review, setNavCounts } = useNavCounts();
  const [cat, setCat] = useState('all');
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const [limit, setLimit] = useState(20);

  const garden = useQuery({
    queryKey: ['garden'],
    queryFn: () => api.get<{ proposals: GardenProposalItem[] }>('/api/garden'),
  });

  const refresh = (): void => {
    void garden.refetch();
    void queryClient.invalidateQueries({ queryKey: ['overview'] });
    void queryClient.invalidateQueries({ queryKey: ['memory'] });
  };

  const scan = async (): Promise<void> => {
    try {
      const result = await api.post<{ generated: number; unchanged: number }>('/api/garden/scan', {});
      toast('ok', '扫描完成', `新提案 ${result.generated} 条 · 未变化 ${result.unchanged}`, '查看审计');
      refresh();
    } catch (error) {
      toast('danger', '扫描失败', error instanceof Error ? error.message : String(error));
    }
  };

  const reviewProposal = async (proposal: GardenProposalItem, decision: string, action?: string, target?: string): Promise<void> => {
    try {
      const payload: Record<string, unknown> = { decision };
      if (decision === 'accepted') {
        if (action !== undefined) payload.action = action;
        if (target !== undefined && target !== '') payload.targetId = target;
        const ok = await confirmAction({
          title: '接受该治理提案？', sub: proposal.id,
          body: '接受会按建议动作执行治理变更（例如标记 stale / supersede），全部写入审计，可追溯。',
          impact: [`proposal: ${proposal.id}`, `action: ${action ?? ''}`, 'actor=web · 写入审计'],
          confirmLabel: '确认接受',
        });
        if (!ok) return;
      }
      await api.post(`/api/garden/${encodeURIComponent(proposal.id)}/review`, payload);
      toast('ok', '已写入审计', `actor=web · garden.${decision} · ${proposal.id}`, '查看审计');
      refresh();
    } catch (error) {
      toast('danger', '裁决失败', error instanceof Error ? error.message : String(error));
    }
  };

  const adopt = async (proposal: GardenProposalItem): Promise<void> => {
    const members = (proposal.memories ?? []).filter((m) => m.missing !== true);
    const primary = members.find((m) => m.role === 'primary') ?? members[0];
    const candidate = members.find((m) => m !== primary);
    const mergedText = proposal.adjudication?.mergedText ?? proposal.llm?.mergedText;
    if (!primary || !mergedText) { toast('warn', '无法采纳', '缺少主记忆或合并稿'); return; }
    const ok = await confirmAction({
      title: '采纳 LLM 合并稿？', sub: `提案 ${proposal.id}`,
      body: '这将执行一次受治理的合并：改写主记忆为合并稿并淘汰重复候选。合并稿以新版本形式生成，需在审核队列确认后进入召回。',
      impact: [
        `主记忆 ${primary.id} → 正文改为合并稿（supersede + 审计）`,
        candidate ? `候选 ${candidate.id} → forgotten（审计）` : '候选淘汰（审计）',
        '合并稿进入审核队列，确认后生效',
        'actor=web · 全部留痕',
      ],
      confirmLabel: '确认采纳并合并',
    });
    if (!ok) return;
    try {
      const edited = await api.put<{ memory: { id: string } }>(`/api/memories/${encodeURIComponent(primary.id)}`, {
        body: String(mergedText),
        summary: String(mergedText).slice(0, 200),
        confirm: true,
        reason: `采纳 LLM 合并稿（garden 提案 ${proposal.id}）`,
      });
      if (candidate !== undefined) {
        await api.post(`/api/memories/${encodeURIComponent(candidate.id)}/transition`, {
          type: 'forget',
          confirm: true,
          reason: `合并后淘汰重复候选（garden 提案 ${proposal.id}）`,
        });
      }
      toast('ok', '合并已执行（受治理）', `合并稿 ${edited.memory.id} 待确认 · 全程留审计`, '去审核队列');
      refresh();
    } catch (error) {
      toast('danger', '合并失败', error instanceof Error ? error.message : String(error));
    }
  };

  /** 行点击 → 提案对比弹窗（A/B 面板 + LLM 裁决）。 */
  const openDetail = (p: GardenProposalItem): void => {
    previewModal({
      title: `提案 ${p.id}`,
      sub: `${p.category} · ${p.status} · 建议动作 ${p.suggestedAction} · 相似度 ${Number(p.score).toFixed(2)} / 阈值 ${Number(p.threshold).toFixed(2)}`,
      content: (
        <>
          <Typography.Paragraph type="secondary">{p.reason}</Typography.Paragraph>
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            {(p.memories ?? []).map((m) => {
              const role = m.role ?? 'candidate';
              return (
                <div key={m.id} style={{ border: `1px solid ${role === 'primary' ? '#6FBEA4' : '#E8BC62'}`, borderRadius: 8, padding: 14 }}>
                  <Space size={8} wrap>
                    <Tag color={role === 'primary' ? 'green' : 'gold'}>{role === 'primary' ? 'A · 主记忆' : 'B · 重复候选'}</Tag>
                    {m.missing === true ? <Tag color="red">记忆已不存在</Tag> : <>{m.status !== undefined ? <StatusBadge status={m.status} /> : null}<Tag>{m.type ?? ''}</Tag></>}
                  </Space>
                  {m.missing === true ? (
                    <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11, opacity: 0.6, marginTop: 8 }}>{m.id}</div>
                  ) : (
                    <>
                      <div style={{ fontWeight: 600, marginTop: 8 }}>{m.title}</div>
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>{m.summary}</Typography.Text>
                      <pre style={{ background: 'rgba(120,120,110,.08)', borderRadius: 6, padding: 10, fontSize: 11, maxHeight: 140, overflowY: 'auto', whiteSpace: 'pre-wrap' }}>{m.excerpt}</pre>
                      <Typography.Text type="secondary" style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11 }}>
                        {m.id} · useful {m.usefulCount ?? 0} / {m.notUsefulCount ?? 0} · {fmtTime(m.updated).slice(0, 10)}
                      </Typography.Text>
                    </>
                  )}
                </div>
              );
            })}
            {p.llm != null ? (
              <div style={{ background: 'rgba(92,90,86,.06)', borderRadius: 8, padding: 12 }}>
                <Tag color={p.llm.verdict === 'merge' ? 'gold' : p.llm.verdict === 'duplicate' ? 'red' : 'green'}>LLM 裁决：{String(p.llm.verdict)}</Tag>
                {p.llm.mergedText ? <pre style={{ background: 'rgba(120,120,110,.08)', borderRadius: 6, padding: 10, fontSize: 11, whiteSpace: 'pre-wrap', marginTop: 8 }}>{String(p.llm.mergedText)}</pre> : null}
              </div>
            ) : null}
            {p.adjudication != null && p.adjudication.adjudicated !== false ? (
              <div style={{ background: 'rgba(232,188,98,.08)', borderRadius: 8, padding: 12 }}>
                <Tag color={p.adjudication.verdict === 'merge' ? 'gold' : p.adjudication.verdict === 'keep-both' ? 'green' : 'red'}>裁决建议：{String(p.adjudication.verdict)}</Tag>
                <span style={{ fontSize: 12, opacity: 0.7, marginLeft: 8 }}>{String(p.adjudication.reason ?? '')}</span>
                {p.adjudication.mergedText ? <pre style={{ background: 'rgba(120,120,110,.08)', borderRadius: 6, padding: 10, fontSize: 11, whiteSpace: 'pre-wrap', marginTop: 8 }}>{String(p.adjudication.mergedText)}</pre> : null}
              </div>
            ) : null}
            <Button size="small" onClick={() => void openMemoryPreview((p.memories ?? []).find((m) => m.missing !== true)?.id ?? '')}>查看主记忆详情</Button>
          </Space>
        </>
      ),
    });
  };

  const counts: Record<string, number> = { duplicate: 0, stale: 0, conflict: 0, unproven: 0 };
  (garden.data?.proposals ?? []).filter((p) => p.status === 'pending').forEach((p) => { counts[p.category] = (counts[p.category] ?? 0) + 1; });
  const pendingTotal = (counts.duplicate ?? 0) + (counts.stale ?? 0) + (counts.conflict ?? 0) + (counts.unproven ?? 0);
  useEffect(() => {
    setNavCounts(review, pendingTotal);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 计数随数据变化
  }, [review, pendingTotal]);

  if (garden.isPending) return <Alert type="info" message="加载中…" />;
  if (garden.isError) return <Alert type="error" showIcon message={`加载失败：${garden.error.message}`} />;

  const data = garden.data;
  const needle = q.trim().toLowerCase();
  const filtered = data.proposals
    .filter((p) => cat === 'all' || p.category === cat)
    .filter((p) => needle === ''
      || p.id.toLowerCase().includes(needle)
      || p.reason.toLowerCase().includes(needle)
      || p.suggestedAction.toLowerCase().includes(needle)
      || p.affectedIds.some((id) => id.toLowerCase().includes(needle)));
  const safeOffset = offset >= filtered.length ? 0 : offset;
  const visibleItems = filtered.slice(safeOffset, safeOffset + limit);

  const selects: FilterSelect[] = [
    {
      key: 'cat', label: '分类', value: cat === 'all' ? '' : cat,
      options: [
        ['duplicate', `重复 ${counts.duplicate ?? 0}`],
        ['stale', `过期 ${counts.stale ?? 0}`],
        ['conflict', `冲突 ${counts.conflict ?? 0}`],
        ['unproven', `未证实 ${counts.unproven ?? 0}`],
      ] as const,
      onChange: (value) => { setCat(value === '' ? 'all' : value); setOffset(0); },
    },
  ];

  const mergedTextOf = (p: GardenProposalItem): string | undefined => p.adjudication?.mergedText ?? p.llm?.mergedText ?? undefined;

  const columns: ColumnsType<GardenProposalItem> = [
    {
      title: '分类', dataIndex: 'category', width: 100,
      render: (v: string) => <Tag color={v === 'conflict' ? 'red' : v === 'stale' || v === 'unproven' ? 'gold' : 'blue'}>{v}</Tag>,
    },
    { title: '状态', dataIndex: 'status', width: 90, render: (v: string) => <Tag>{v}</Tag> },
    {
      title: '提案', key: 'proposal',
      render: (_, p) => (
        <>
          <div className="cell-ellip" style={{ fontWeight: 600 }} title={p.reason}>{p.reason}</div>
          <div className="cell-mono" title={`${p.id} · 动作 ${p.suggestedAction} · 影响 ${p.affectedIds.join('、')}`}>
            {p.id} · 动作 {p.suggestedAction} · 影响 {p.affectedIds.join('、')}
          </div>
        </>
      ),
    },
    {
      title: '相似度', key: 'score', width: 140,
      render: (_, p) => (
        <Space size={6}>
          <Progress percent={Math.round(Math.min(1, p.score) * 100)} showInfo={false} size="small" strokeColor="#E8BC62" style={{ width: 60 }} />
          <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11 }}>{Number(p.score).toFixed(2)} / {Number(p.threshold).toFixed(2)}</span>
        </Space>
      ),
    },
    {
      title: '操作', key: 'actions', width: 250, fixed: 'right',
      render: (_, p) => (p.status === 'pending'
        ? (
          <Space size={6}>
            {mergedTextOf(p) !== undefined ? <Button size="small" type="primary" onClick={(event) => { event.stopPropagation(); void adopt(p); }}>合并</Button> : null}
            <Button size="small" onClick={(event) => { event.stopPropagation(); void reviewProposal(p, 'accepted', p.suggestedAction, (p.affectedIds ?? [])[0] ?? ''); }}>接受</Button>
            <Button size="small" onClick={(event) => { event.stopPropagation(); void reviewProposal(p, 'ignored'); }}>忽略</Button>
            <Button size="small" danger onClick={(event) => { event.stopPropagation(); void reviewProposal(p, 'rejected'); }}>拒绝</Button>
          </Space>
        )
        : <span style={{ fontSize: 11, opacity: 0.6 }}>{p.status}</span>),
    },
  ];

  return (
    <ListShell
      header={(
        <>
          <FilterBar
            searchValue={q}
            searchPlaceholder="搜索提案 / 记忆 ID…"
            onSearch={(value) => { setQ(value); setOffset(0); }}
            selects={selects}
            actions={<Button onClick={() => void scan()}>重新扫描</Button>}
          />
          <Typography.Text type="secondary" style={{ fontSize: 11 }}>裁决不会自动执行：LLM 只出建议，接受才走治理服务并写审计</Typography.Text>
        </>
      )}
      pagination={<ListPagination total={filtered.length} offset={safeOffset} limit={limit} onPage={setOffset} onLimit={(next) => { setLimit(next); setOffset(0); }} />}
    >
      <Table<GardenProposalItem>
        rowKey="id"
        size="middle"
        columns={columns}
        dataSource={visibleItems}
        pagination={false}
        locale={{ emptyText: <EmptyState text="暂无提案 · 点击「重新扫描」生成" /> }}
        onRow={(p) => ({ onClick: () => openDetail(p), style: { cursor: 'pointer' } })}
        scroll={{ x: 900 }}
      />
    </ListShell>
  );
}
