import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { api, type Page } from '../lib/api';
import type { CompactAudit, MemoryDetail, RelatedItem } from '../lib/types';
import { Badge, Button, EmptyState, Panel, SkeletonRows } from '../components/ui';
import '../styles/pages.css';

const STATUS_TONE: Record<string, 'neutral' | 'ok' | 'warn' | 'danger' | 'info'> = {
  active: 'ok',
  draft: 'warn',
  candidate: 'info',
  stale: 'neutral',
  superseded: 'neutral',
  forgotten: 'danger',
};

type TabKey = 'body' | 'related' | 'audit' | 'dedup';

/**
 * 记忆详情 = API 拆分的样板页：详情本身只等 GET /api/memories/:id，
 * 关联记忆 / 审计 / 去重三个子面板各自懒加载（首次切到才请求、独立缓存）。
 */
export function MemoryDetailPage() {
  const { id = '' } = useParams();
  const [tab, setTab] = useState<TabKey>('body');

  const detail = useQuery({
    queryKey: ['memory', id],
    queryFn: () => api.get<MemoryDetail>(`/api/memories/${encodeURIComponent(id)}`),
    enabled: id !== '',
  });

  return (
    <div>
      {detail.isPending ? <SkeletonRows rows={5} /> : detail.isError ? (
        <Panel title="记忆详情"><EmptyState title="无法读取记忆" hint={detail.error.message} /></Panel>
      ) : (
        <>
          <DetailHeader data={detail.data} />
          <div className="tab-row" role="tablist" aria-label="记忆详情面板">
            {([
              ['body', '内容'],
              ['related', '关联记忆'],
              ['audit', '审计'],
              ['dedup', '去重裁决'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                className="tab"
                data-active={tab === key}
                aria-selected={tab === key}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
          </div>
          {tab === 'body' ? <BodyTab data={detail.data} /> : null}
          {tab === 'related' ? <RelatedTab id={id} /> : null}
          {tab === 'audit' ? <AuditTab id={id} /> : null}
          {tab === 'dedup' ? <DedupTab id={id} /> : null}
        </>
      )}
    </div>
  );
}

function DetailHeader({ data }: { data: MemoryDetail }) {
  const queryClient = useQueryClient();
  const [confirmingForget, setConfirmingForget] = useState(false);
  const memory = data.memory;

  const transition = useMutation({
    mutationFn: (input: { type: string; confirm?: boolean; reason: string }) =>
      api.post(`/api/memories/${encodeURIComponent(memory.id)}/transition`, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['memory', memory.id] });
      void queryClient.invalidateQueries({ queryKey: ['memories'] });
    },
  });

  const feedback = useMutation({
    mutationFn: (kind: string) =>
      api.post(`/api/memories/${encodeURIComponent(memory.id)}/feedback`, { kind, note: `${kind} via web workbench` }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['memory', memory.id] });
    },
  });

  const canPromote = memory.status === 'draft' || memory.status === 'candidate';
  const canStale = memory.status === 'active';
  const canRefresh = memory.status === 'stale';

  return (
    <header className="detail-header">
      <div className="detail-meta">
        <Badge tone={STATUS_TONE[memory.status] ?? 'neutral'}>{memory.status}</Badge>
        <span className="mono">{memory.id}</span>
        <span>scope: {memory.scope.kind}{memory.scope.id !== undefined ? `:${memory.scope.id}` : ''}</span>
        <span>type: {memory.type}</span>
        <span className="ledger-strip" title={`content-hash ${memory.contentHash}`}>
          ⛓ {memory.contentHash.slice(7, 19)}
        </span>
      </div>
      <h1>{memory.title}</h1>
      <p className="muted">{memory.summary}</p>
      <div className="detail-meta">
        <span>创建 {memory.created.slice(0, 10)}</span>
        <span>更新 {memory.updated.slice(0, 10)}</span>
        <span>useful / not_useful：{memory.usefulCount} / {memory.notUsefulCount}</span>
        <span>sourceTrust: {memory.sourceTrust}</span>
      </div>
      <div className="detail-actions">
        {canPromote ? (
          <Button variant="primary" disabled={transition.isPending} onClick={() => transition.mutate({ type: 'activate', reason: 'promoted via web workbench' })}>
            晋升为 active
          </Button>
        ) : null}
        {canStale ? (
          <Button disabled={transition.isPending} onClick={() => transition.mutate({ type: 'mark_stale', reason: 'marked stale via web workbench' })}>
            标记 stale
          </Button>
        ) : null}
        {canRefresh ? (
          <Button disabled={transition.isPending} onClick={() => transition.mutate({ type: 'refresh', reason: 'refreshed via web workbench' })}>
            刷新为 active
          </Button>
        ) : null}
        <Button disabled={feedback.isPending} onClick={() => feedback.mutate('useful')}>
          反馈 · 有用
        </Button>
        <div className="spacer" />
        {confirmingForget ? (
          <>
            <span className="muted">确认遗忘？此操作会从召回中移除。</span>
            <Button variant="danger" disabled={transition.isPending} onClick={() => transition.mutate({ type: 'forget', confirm: true, reason: 'forgotten via web workbench' })}>
              确认遗忘
            </Button>
            <Button variant="ghost" onClick={() => setConfirmingForget(false)}>取消</Button>
          </>
        ) : (
          <Button variant="danger" onClick={() => setConfirmingForget(true)}>遗忘…</Button>
        )}
      </div>
      {transition.isError ? <p className="muted">操作失败：{transition.error.message}</p> : null}
    </header>
  );
}

function BodyTab({ data }: { data: MemoryDetail }) {
  return (
    <div>
      <div className="body-block">{data.body ?? data.memory.summary}</div>
      {data.evidence.length > 0 ? (
        <Panel title={`证据（${data.evidence.length}）`}>
          <ul className="related-list">
            {data.evidence.map((item) => (
              <li key={item.id} className="related-item">
                <span className="mono">{item.source}</span>
                <span className="faint">{item.occurredAt.slice(0, 10)}</span>
                <Badge tone={item.sensitivity === 'redacted' ? 'warn' : 'neutral'}>{item.sensitivity}</Badge>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </div>
  );
}

function RelatedTab({ id }: { id: string }) {
  const related = useQuery({
    queryKey: ['memory', id, 'related'],
    queryFn: () => api.get<{ items: RelatedItem[] }>(`/api/memories/${encodeURIComponent(id)}/related`),
  });

  if (related.isPending) return <SkeletonRows rows={3} />;
  if (related.isError) return <EmptyState title="无法读取关联记忆" hint={related.error.message} />;
  if (related.data.items.length === 0) return <EmptyState title="暂无关联记忆" />;
  return (
    <ul className="related-list">
      {related.data.items.map((item) => (
        <li key={item.id}>
          <Link to={`/memories/${item.id}`} className="related-item">
            <div className="score-track" aria-hidden="true">
              <div className="score-fill" style={{ width: `${Math.round(Math.min(1, Math.max(0, item.score)) * 100)}%` }} />
            </div>
            <span className="mono">{item.id}</span>
            <Badge tone={item.source === 'hybrid' ? 'info' : 'neutral'}>{item.source}</Badge>
            <span className="faint">{item.reason.join(' · ')}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function AuditTab({ id }: { id: string }) {
  const [offset, setOffset] = useState(0);
  const limit = 20;
  const audit = useQuery({
    queryKey: ['memory', id, 'audit', offset],
    queryFn: () => api.get<Page<CompactAudit>>(`/api/memories/${encodeURIComponent(id)}/audit?limit=${limit}&offset=${offset}`),
  });

  if (audit.isPending) return <SkeletonRows rows={4} />;
  if (audit.isError) return <EmptyState title="无法读取审计记录" hint={audit.error.message} />;
  if (audit.data.items.length === 0) return <EmptyState title="暂无审计记录" />;
  return (
    <>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>事件</th>
              <th>操作者</th>
              <th>时间</th>
              <th>留痕</th>
            </tr>
          </thead>
          <tbody>
            {audit.data.items.map((event) => (
              <tr key={event.eventHash}>
                <td className="mono">{event.eventType}</td>
                <td className="cell-meta">{event.actor}</td>
                <td className="cell-meta">{event.occurredAt.slice(0, 16).replace('T', ' ')}</td>
                <td className="mono faint">{event.eventHash.slice(0, 12)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="pager">
        <button type="button" className="btn btn-sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - limit))}>← 上一页</button>
        <span>{offset + 1} – {Math.min(offset + limit, audit.data.total)} / {audit.data.total}</span>
        <button type="button" className="btn btn-sm" disabled={offset + limit >= audit.data.total} onClick={() => setOffset(offset + limit)}>下一页 →</button>
      </div>
    </>
  );
}

function DedupTab({ id }: { id: string }) {
  const dedup = useQuery({
    queryKey: ['memory', id, 'dedup'],
    queryFn: () => api.get<{ dedup: Record<string, unknown> | null }>(`/api/memories/${encodeURIComponent(id)}/dedup`),
  });

  if (dedup.isPending) return <SkeletonRows rows={2} />;
  if (dedup.isError) return <EmptyState title="无法读取去重裁决" hint={dedup.error.message} />;
  if (dedup.data.dedup === null) return <EmptyState title="暂无去重裁决" hint="整理扫描生成裁决后会显示在这里" />;
  return (
    <Panel title="去重裁决">
      <div className="body-block">{JSON.stringify(dedup.data.dedup, null, 2)}</div>
    </Panel>
  );
}
