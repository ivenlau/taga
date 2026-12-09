import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Page } from '../lib/api';
import { Badge, Button, EmptyState, Panel, SkeletonRows } from '../components/ui';
import '../styles/pages.css';

interface ProjectContext {
  id: string;
  root: string;
  name: string;
  source: string;
  canonicalKey?: string;
  gitRemote?: string;
  lastSeenAt?: string;
}

interface SessionObservation {
  id: string;
  sessionId: string;
  occurredAt: string;
  kind: string;
  summary: string;
  memoryIds: string[];
}

/** 项目：绑定的仓库 + 采集入口 + 会话观察时间线（有界分页）。 */
export function ProjectsPage() {
  const queryClient = useQueryClient();

  const projects = useQuery({
    queryKey: ['projects'],
    queryFn: () => api.get<{ items: ProjectContext[] }>('/api/projects'),
  });

  const observations = useQuery({
    queryKey: ['sessions', 'observations'],
    queryFn: () => api.get<Page<SessionObservation>>('/api/sessions/observations?limit=20'),
  });

  const collect = useMutation({
    mutationFn: () => api.post<{ enqueued: number; agents: string[] }>('/api/projects/collect'),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
      void queryClient.invalidateQueries({ queryKey: ['jobs'] });
    },
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      <Panel
        title="项目"
        actions={
          <Button variant="primary" disabled={collect.isPending} onClick={() => collect.mutate()}>
            {collect.isPending ? '采集中…' : '立即采集'}
          </Button>
        }
      >
        {collect.isSuccess ? <p className="muted">已为 {collect.data.agents.length} 个 agent 入队 {collect.data.enqueued} 个采集任务</p> : null}
        {collect.isError ? <p className="muted">采集失败：{collect.error.message}</p> : null}
        {projects.isPending ? <SkeletonRows rows={3} /> : projects.isError ? (
          <EmptyState title="无法读取项目" hint={projects.error.message} />
        ) : projects.data.items.length === 0 ? (
          <EmptyState title="暂无项目" hint="运行采集或在 Agent 会话中使用 taga 后，项目会自动登记" />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>项目</th>
                  <th>根目录</th>
                  <th>来源</th>
                  <th>最近出现</th>
                </tr>
              </thead>
              <tbody>
                {projects.data.items.map((project) => (
                  <tr key={project.id}>
                    <td className="cell-title">{project.name}</td>
                    <td className="cell-meta mono">{project.root}</td>
                    <td className="cell-meta">{project.source}</td>
                    <td className="cell-meta">{project.lastSeenAt?.slice(0, 10) ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="会话观察">
        {observations.isPending ? <SkeletonRows rows={4} /> : observations.isError ? (
          <EmptyState title="无法读取观察" hint={observations.error.message} />
        ) : observations.data.items.length === 0 ? (
          <EmptyState title="暂无观察" hint="Agent 会话的观察记录会出现在这里" />
        ) : (
          <ul className="related-list">
            {observations.data.items.map((observation) => (
              <li key={observation.id} className="related-item" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                <div className="detail-meta">
                  <Badge tone="info">{observation.kind}</Badge>
                  <span className="mono faint">{observation.sessionId}</span>
                  <span className="faint">{observation.occurredAt.slice(0, 16).replace('T', ' ')}</span>
                  {observation.memoryIds.length > 0 ? <span className="faint">→ {observation.memoryIds.length} 条记忆</span> : null}
                </div>
                <p className="muted">{observation.summary}</p>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
