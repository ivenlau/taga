import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api, type Page } from '../lib/api';
import type { CompactAudit } from '../lib/types';
import { Badge, EmptyState, Panel, SkeletonRows } from '../components/ui';
import './overview.css';

interface OverviewResponse {
  summary: { total: number; byType: Record<string, number>; byStatus: Record<string, number>; projects: string[] };
  reviewBacklog: { id: string; title: string; status: string; type: string; updated: string }[];
  reviewBacklogCount: number;
  jobs: Record<string, number>;
  index: { memories: number; indexed: number; drift: boolean };
  audit: { total: number; recent: CompactAudit[] };
}

interface BacklogItem {
  id: string;
  title: string;
  status: string;
  type: string;
  updated: string;
}

/**
 * 总览页 = API 拆分的样板：每个面板独立取数（TanStack Query 独立缓存/加载/失败），
 * 互不阻塞——这是拆分接口的直接收益。
 */
export function OverviewPage() {
  const overview = useQuery({ queryKey: ['overview'], queryFn: () => api.get<OverviewResponse>('/api/overview') });
  const backlog = useQuery({
    queryKey: ['overview', 'backlog'],
    queryFn: () => api.get<Page<BacklogItem>>('/api/overview/backlog?limit=5'),
  });
  const audit = useQuery({
    queryKey: ['audit', 'recent'],
    queryFn: () => api.get<Page<CompactAudit>>('/api/audit?limit=8'),
  });

  return (
    <div className="overview-grid">
      <Panel title="记忆库">
        {overview.isPending ? <SkeletonRows rows={2} /> : overview.isError ? (
          <EmptyState title="无法读取记忆库" hint={overview.error.message} />
        ) : (
          <div className="stat-row">
            <Stat label="记忆总数" value={overview.data.summary.total} />
            <Stat label="active" value={overview.data.summary.byStatus.active ?? 0} />
            <Stat label="draft / 候选" value={(overview.data.summary.byStatus.draft ?? 0) + (overview.data.summary.byStatus.candidate ?? 0)} />
            <Stat label="项目" value={overview.data.summary.projects.length} />
          </div>
        )}
      </Panel>

      <Panel
        title="审核队列"
        actions={<Link className="btn btn-ghost btn-sm" to="/review">全部 →</Link>}
      >
        {backlog.isPending ? <SkeletonRows rows={3} /> : backlog.isError ? (
          <EmptyState title="无法读取审核队列" hint={backlog.error.message} />
        ) : backlog.data.items.length === 0 ? (
          <EmptyState title="队列已清空" hint="新的 draft / 候选记忆会出现在这里" />
        ) : (
          <ul className="backlog-list">
            {backlog.data.items.map((item) => (
              <li key={item.id}>
                <Link to={`/memories/${item.id}`} className="backlog-item">
                  <Badge tone={item.status === 'draft' ? 'warn' : 'info'}>{item.status}</Badge>
                  <span className="backlog-title">{item.title}</span>
                  <span className="mono faint">{item.type}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="运行状态">
        {overview.isPending ? <SkeletonRows rows={2} /> : overview.isError ? null : (
          <>
            <div className="stat-row">
              <Stat label="任务总数" value={overview.data.jobs.total ?? 0} />
              <Stat label="排队 / 运行" value={`${overview.data.jobs.queued ?? 0} / ${overview.data.jobs.running ?? 0}`} />
              <Stat label="失败 / 死信" value={`${overview.data.jobs.failed ?? 0} / ${overview.data.jobs.dead ?? 0}`} />
            </div>
            <div className="row">
              {overview.data.index.drift ? (
                <Badge tone="warn">索引漂移 {overview.data.index.memories} / {overview.data.index.indexed}</Badge>
              ) : (
                <Badge tone="ok">索引一致 {overview.data.index.memories} / {overview.data.index.indexed}</Badge>
              )}
            </div>
          </>
        )}
      </Panel>

      <Panel
        title="最近审计"
        actions={<Link className="btn btn-ghost btn-sm" to="/audit">全部 →</Link>}
      >
        {audit.isPending ? <SkeletonRows rows={4} /> : audit.isError ? (
          <EmptyState title="无法读取审计记录" hint={audit.error.message} />
        ) : audit.data.items.length === 0 ? (
          <EmptyState title="暂无审计记录" />
        ) : (
          <ul className="audit-list">
            {audit.data.items.map((event) => (
              <li key={event.eventHash} className="audit-item">
                <span className="audit-type mono">{event.eventType}</span>
                <span className="muted">{event.actor}</span>
                <span className="mono faint hash" title={event.eventHash}>{event.eventHash.slice(0, 12)}</span>
                <span className="faint">{event.occurredAt.slice(0, 16).replace('T', ' ')}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="stat">
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}
