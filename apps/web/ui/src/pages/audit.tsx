import { useState } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { api, type Page } from '../lib/api';
import type { CompactAudit } from '../lib/types';
import { EmptyState, Panel, SkeletonRows } from '../components/ui';
import '../styles/pages.css';

/**
 * 审计：过滤与分页全部下推 SQL（GET /api/audit?actor=&eventType=&subject=&since=&limit=&offset=），
 * 选中行展开显示 reason / 留痕详情。
 */
export function AuditPage() {
  const [params, setParams] = useSearchParams();
  const offset = Math.max(0, Number(params.get('offset') ?? '0') || 0);
  const limit = 20;
  const actor = params.get('actor') ?? '';
  const eventType = params.get('eventType') ?? '';
  const subject = params.get('subject') ?? '';
  const days = params.get('days') ?? '';
  const [openHash, setOpenHash] = useState<string | null>(null);

  const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (actor !== '') query.set('actor', actor);
  if (eventType !== '') query.set('eventType', eventType);
  if (subject !== '') query.set('subject', subject);
  if (days !== '') query.set('since', new Date(Date.now() - Number(days) * 86_400_000).toISOString());

  const audit = useQuery({
    queryKey: ['audit', query.toString()],
    queryFn: () => api.get<Page<CompactAudit & { payload?: unknown }>>(`/api/audit?${query.toString()}`),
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
          placeholder="事件类型（子串匹配）…"
          aria-label="事件类型"
          defaultValue={eventType}
          onKeyDown={(event) => {
            if (event.key === 'Enter') update('eventType', event.currentTarget.value.trim());
          }}
        />
        <input
          placeholder="操作者"
          aria-label="操作者"
          defaultValue={actor}
          onKeyDown={(event) => {
            if (event.key === 'Enter') update('actor', event.currentTarget.value.trim());
          }}
        />
        <input
          placeholder="主题 ID"
          aria-label="主题 ID"
          defaultValue={subject}
          onKeyDown={(event) => {
            if (event.key === 'Enter') update('subject', event.currentTarget.value.trim());
          }}
        />
        <select aria-label="时间范围" value={days} onChange={(event) => update('days', event.target.value)}>
          <option value="">全部时间</option>
          <option value="1">最近 24 小时</option>
          <option value="7">最近 7 天</option>
          <option value="30">最近 30 天</option>
        </select>
      </div>

      {audit.isPending ? <SkeletonRows rows={6} /> : audit.isError ? (
        <Panel title="审计"><EmptyState title="无法读取审计记录" hint={audit.error.message} /></Panel>
      ) : audit.data.items.length === 0 ? (
        <Panel title="审计"><EmptyState title="没有匹配的审计记录" /></Panel>
      ) : (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>事件</th>
                  <th>操作者</th>
                  <th>主题</th>
                  <th>时间</th>
                  <th>留痕</th>
                </tr>
              </thead>
              <tbody>
                {audit.data.items.map((event) => (
                  <tr key={event.eventHash} onClick={() => setOpenHash(openHash === event.eventHash ? null : event.eventHash)}>
                    <td className="mono">{event.eventType}</td>
                    <td className="cell-meta">{event.actor}</td>
                    <td className="cell-meta">
                      {event.subjectType === 'memory' ? (
                        <Link to={`/memories/${event.subjectId}`} onClick={(e) => e.stopPropagation()}>{event.subjectId}</Link>
                      ) : event.subjectId}
                    </td>
                    <td className="cell-meta">{event.occurredAt.slice(0, 16).replace('T', ' ')}</td>
                    <td className="mono faint">{event.eventHash.slice(0, 12)}</td>
                  </tr>
                ))}
                {audit.data.items.map((event) => (
                  openHash === event.eventHash ? (
                    <tr key={`${event.eventHash}-detail`}>
                      <td colSpan={5}>
                        <div className="body-block">
                          {event.reason !== undefined ? `reason: ${event.reason}\n` : ''}
                          {JSON.stringify(event.payload ?? {}, null, 2)}
                        </div>
                      </td>
                    </tr>
                  ) : null
                ))}
              </tbody>
            </table>
          </div>
          <div className="pager">
            <button type="button" className="btn btn-sm" disabled={offset === 0} onClick={() => update('offset', String(Math.max(0, offset - limit)))}>← 上一页</button>
            <span>{offset + 1} – {Math.min(offset + limit, audit.data.total)} / {audit.data.total}</span>
            <button type="button" className="btn btn-sm" disabled={offset + limit >= audit.data.total} onClick={() => update('offset', String(offset + limit))}>下一页 →</button>
          </div>
        </>
      )}
    </div>
  );
}
