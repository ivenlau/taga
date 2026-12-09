import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { api, type Page } from '../lib/api';
import type { Memory } from '../lib/types';
import { Badge, EmptyState, Panel, SkeletonRows } from '../components/ui';
import '../styles/pages.css';

const TYPES = ['preferences', 'environment', 'procedures', 'lessons', 'projects'] as const;
const STATUSES = ['candidate', 'draft', 'active', 'stale', 'superseded', 'forgotten'] as const;

const STATUS_TONE: Record<string, 'neutral' | 'ok' | 'warn' | 'danger' | 'info'> = {
  active: 'ok',
  draft: 'warn',
  candidate: 'info',
  stale: 'neutral',
  superseded: 'neutral',
  forgotten: 'danger',
};

/**
 * 记忆列表：过滤条件全部进 URL（可分享、可回退），分页走服务端
 * （GET /api/memories?limit=&offset=&type=&status=&q=&sort=）。
 */
export function MemoriesPage() {
  const [params, setParams] = useSearchParams();
  const offset = Math.max(0, Number(params.get('offset') ?? '0') || 0);
  const limit = 10;
  const type = params.get('type') ?? '';
  const status = params.get('status') ?? '';
  const q = params.get('q') ?? '';
  const sort = params.get('sort') ?? 'updated-desc';

  const query = new URLSearchParams({ limit: String(limit), offset: String(offset), sort });
  if (type !== '') query.set('type', type);
  if (status !== '') query.set('status', status);
  if (q !== '') query.set('q', q);

  const memories = useQuery({
    queryKey: ['memories', query.toString()],
    queryFn: () => api.get<Page<Memory>>(`/api/memories?${query.toString()}`),
    placeholderData: keepPreviousData,
  });

  const update = (key: string, value: string): void => {
    const next = new URLSearchParams(params);
    if (value === '') next.delete(key);
    else next.set(key, value);
    next.delete('offset');
    setParams(next);
  };

  return (
    <div>
      <div className="filter-bar">
        <input
          type="search"
          className="search-wide"
          placeholder="按标题 / 摘要 / ID 过滤…"
          aria-label="过滤记忆"
          defaultValue={q}
          onKeyDown={(event) => {
            if (event.key === 'Enter') update('q', event.currentTarget.value.trim());
          }}
        />
        <select aria-label="类型" value={type} onChange={(event) => update('type', event.target.value)}>
          <option value="">全部类型</option>
          {TYPES.map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
        <select aria-label="状态" value={status} onChange={(event) => update('status', event.target.value)}>
          <option value="">全部状态</option>
          {STATUSES.map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
        <select aria-label="排序" value={sort} onChange={(event) => update('sort', event.target.value)}>
          <option value="updated-desc">最近更新</option>
          <option value="updated-asc">最早更新</option>
          <option value="title">按标题</option>
        </select>
      </div>

      {memories.isPending ? <SkeletonRows rows={6} /> : memories.isError ? (
        <Panel title="记忆"><EmptyState title="无法读取记忆列表" hint={memories.error.message} /></Panel>
      ) : memories.data.items.length === 0 ? (
        <Panel title="记忆"><EmptyState title="没有匹配的记忆" hint="调整过滤条件，或从审核队列晋升新的记忆" /></Panel>
      ) : (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>状态</th>
                  <th>标题</th>
                  <th>类型</th>
                  <th>更新</th>
                </tr>
              </thead>
              <tbody>
                {memories.data.items.map((memory) => (
                  <tr key={memory.id}>
                    <td><Badge tone={STATUS_TONE[memory.status] ?? 'neutral'}>{memory.status}</Badge></td>
                    <td className="cell-title">
                      <Link to={`/memories/${memory.id}`}>{memory.title}</Link>
                    </td>
                    <td className="cell-meta">{memory.type}</td>
                    <td className="cell-meta">{memory.updated.slice(0, 10)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pager">
            <button
              type="button"
              className="btn btn-sm"
              disabled={offset === 0}
              onClick={() => update('offset', String(Math.max(0, offset - limit)))}
            >
              ← 上一页
            </button>
            <span>{offset + 1} – {Math.min(offset + limit, memories.data.total)} / {memories.data.total}</span>
            <button
              type="button"
              className="btn btn-sm"
              disabled={offset + limit >= memories.data.total}
              onClick={() => update('offset', String(offset + limit))}
            >
              下一页 →
            </button>
          </div>
        </>
      )}
    </div>
  );
}
