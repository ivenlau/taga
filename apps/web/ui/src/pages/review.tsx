import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api, type Page } from '../lib/api';
import type { BacklogItem } from '../lib/types';
import { Badge, Button, EmptyState, Panel, SkeletonRows } from '../components/ui';
import '../styles/pages.css';

/**
 * 审核队列：draft / candidate 记忆的晋升与丢弃。
 * 数据来自专用端点 GET /api/overview/backlog（bounded page）。
 */
export function ReviewPage() {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState(false);

  const backlog = useQuery({
    queryKey: ['overview', 'backlog', 'review'],
    queryFn: () => api.get<Page<BacklogItem>>('/api/overview/backlog?limit=50'),
  });

  const transition = useMutation({
    mutationFn: async (input: { ids: string[]; type: string; confirm?: boolean }) => {
      for (const id of input.ids) {
        await api.post(`/api/memories/${encodeURIComponent(id)}/transition`, {
          type: input.type,
          ...(input.confirm === true ? { confirm: true } : {}),
          reason: `${input.type} via web workbench`,
        });
      }
    },
    onSuccess: () => {
      setSelected(new Set());
      setConfirming(false);
      void queryClient.invalidateQueries({ queryKey: ['overview'] });
      void queryClient.invalidateQueries({ queryKey: ['memories'] });
    },
  });

  const toggle = (id: string): void => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div>
      <div className="filter-bar">
        <Button
          variant="primary"
          disabled={selected.size === 0 || transition.isPending}
          onClick={() => transition.mutate({ ids: [...selected], type: 'activate' })}
        >
          晋升选中（{selected.size}）
        </Button>
        {confirming ? (
          <>
            <span className="muted">确认丢弃 {selected.size} 条记忆？将从召回中移除。</span>
            <Button variant="danger" disabled={transition.isPending} onClick={() => transition.mutate({ ids: [...selected], type: 'forget', confirm: true })}>
              确认丢弃
            </Button>
            <Button variant="ghost" onClick={() => setConfirming(false)}>取消</Button>
          </>
        ) : (
          <Button variant="danger" disabled={selected.size === 0} onClick={() => setConfirming(true)}>丢弃选中…</Button>
        )}
      </div>

      {backlog.isPending ? <SkeletonRows rows={5} /> : backlog.isError ? (
        <Panel title="审核队列"><EmptyState title="无法读取审核队列" hint={backlog.error.message} /></Panel>
      ) : backlog.data.items.length === 0 ? (
        <Panel title="审核队列"><EmptyState title="队列已清空" hint="新的 draft / 候选记忆会出现在这里" /></Panel>
      ) : (
        <Panel title={`待审（${backlog.data.total}）`}>
          <ul className="related-list">
            {backlog.data.items.map((item) => (
              <li key={item.id} className="related-item">
                <input
                  type="checkbox"
                  aria-label={`选择 ${item.title}`}
                  checked={selected.has(item.id)}
                  onChange={() => toggle(item.id)}
                />
                <Badge tone={item.status === 'draft' ? 'warn' : 'info'}>{item.status}</Badge>
                <Link to={`/memories/${item.id}`} className="backlog-title">{item.title}</Link>
                <span className="mono faint">{item.type}</span>
                <span className="faint">{item.updated.slice(0, 10)}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {transition.isError ? <p className="muted">操作失败：{transition.error.message}</p> : null}
    </div>
  );
}
