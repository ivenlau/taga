import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import type { GardenMemoryPanel, GardenProposal } from '../lib/types';
import { Badge, Button, EmptyState, Panel, SkeletonRows } from '../components/ui';
import '../styles/pages.css';

const STATUSES = ['', 'pending', 'accepted', 'rejected', 'ignored'] as const;

/**
 * 整理花园：重复 / 冲突提案的审阅。
 * 列表用 ?brief=true（不带 A/B 面板），展开单项才 GET /api/garden/:id 拉全文面板。
 */
export function GardenPage() {
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const [openId, setOpenId] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const list = useQuery({
    queryKey: ['garden', status],
    queryFn: () => api.get<{ proposals: GardenProposal[] }>(`/api/garden?brief=true${status === '' ? '' : `&status=${status}`}`),
  });

  const scan = useMutation({
    mutationFn: () => api.post('/api/garden/scan'),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['garden'] });
    },
  });

  return (
    <div>
      <div className="filter-bar">
        <select
          aria-label="提案状态"
          value={status}
          onChange={(event) => setParams(event.target.value === '' ? {} : { status: event.target.value })}
        >
          {STATUSES.map((value) => (
            <option key={value} value={value}>{value === '' ? '全部状态' : value}</option>
          ))}
        </select>
        <Button disabled={scan.isPending} onClick={() => scan.mutate()}>
          {scan.isPending ? '扫描中…' : '重新扫描'}
        </Button>
      </div>

      {list.isPending ? <SkeletonRows rows={4} /> : list.isError ? (
        <Panel title="整理花园"><EmptyState title="无法读取提案" hint={list.error.message} /></Panel>
      ) : list.data.proposals.length === 0 ? (
        <Panel title="整理花园"><EmptyState title="暂无提案" hint="重复与冲突的提案会出现在这里，可点击「重新扫描」生成" /></Panel>
      ) : (
        <ul className="related-list">
          {list.data.proposals.map((proposal) => (
            <li key={proposal.id}>
              <Panel
                title={proposal.id}
                actions={<Badge tone={proposal.status === 'pending' ? 'warn' : 'neutral'}>{proposal.status}</Badge>}
              >
                <div className="detail-meta">
                  <span>影响记忆：{proposal.affectedIds.join('、')}</span>
                  {proposal.action !== undefined ? <span>建议动作：{String(proposal.action)}</span> : null}
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setOpenId(openId === proposal.id ? null : proposal.id)}
                  >
                    {openId === proposal.id ? '收起' : '展开对比'}
                  </button>
                </div>
                {openId === proposal.id ? <GardenDetail id={proposal.id} /> : null}
              </Panel>
            </li>
          ))}
        </ul>
      )}
      {scan.isError ? <p className="muted">扫描失败：{scan.error.message}</p> : null}
    </div>
  );
}

function GardenDetail({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const detail = useQuery({
    queryKey: ['garden', 'detail', id],
    queryFn: () => api.get<{ proposal: GardenProposal }>(`/api/garden/${encodeURIComponent(id)}`),
  });

  const review = useMutation({
    mutationFn: (input: { decision: string; action?: string; targetId?: string }) =>
      api.post(`/api/garden/${encodeURIComponent(id)}/review`, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['garden'] });
    },
  });

  if (detail.isPending) return <SkeletonRows rows={3} />;
  if (detail.isError) return <EmptyState title="无法读取提案详情" hint={detail.error.message} />;
  const proposal = detail.data.proposal;

  return (
    <div className="detail-header">
      {(proposal.memories ?? []).map((panel) => (
        <MemoryPanel key={panel.id} panel={panel} />
      ))}
      {proposal.llm !== null && proposal.llm !== undefined ? (
        <div className="body-block">{JSON.stringify(proposal.llm, null, 2)}</div>
      ) : null}
      {proposal.adjudication !== null && proposal.adjudication !== undefined ? (
        <div className="body-block">{JSON.stringify(proposal.adjudication, null, 2)}</div>
      ) : null}
      {proposal.status === 'pending' ? (
        <div className="detail-actions">
          <Button variant="primary" disabled={review.isPending} onClick={() => review.mutate({ decision: 'accepted', ...(proposal.action === undefined ? {} : { action: String(proposal.action) }), ...(proposal.targetId === undefined ? {} : { targetId: proposal.targetId }) })}>
            采纳
          </Button>
          <Button disabled={review.isPending} onClick={() => review.mutate({ decision: 'ignored' })}>忽略</Button>
          <Button variant="danger" disabled={review.isPending} onClick={() => review.mutate({ decision: 'rejected' })}>拒绝</Button>
        </div>
      ) : null}
      {review.isError ? <p className="muted">操作失败：{review.error.message}</p> : null}
    </div>
  );
}

function MemoryPanel({ panel }: { panel: GardenMemoryPanel }) {
  if (panel.missing === true) {
    return (
      <div className="related-item">
        <span className="mono">{panel.id}</span>
        <Badge tone="danger">缺失</Badge>
      </div>
    );
  }
  return (
    <div className="related-item" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 'var(--space-2)' }}>
      <div className="detail-meta">
        <Badge tone={panel.role === 'candidate' ? 'info' : 'neutral'}>{panel.role}</Badge>
        <Link to={`/memories/${panel.id}`}>{panel.title}</Link>
        <span className="mono faint">{panel.status}</span>
        <span className="faint">useful {panel.usefulCount ?? 0} / not {panel.notUsefulCount ?? 0}</span>
      </div>
      <p className="muted">{panel.summary}</p>
      {panel.excerpt !== undefined ? <div className="body-block">{panel.excerpt}</div> : null}
    </div>
  );
}
