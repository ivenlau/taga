import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { Badge, EmptyState, Panel, SkeletonRows } from '../components/ui';
import '../styles/pages.css';

interface SearchItem {
  id: string;
  status: string;
  type: string;
  title: string;
  summary: string;
  excerpt: string;
  score: number;
  relevance: string;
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

/**
 * 搜索：查询参数进 URL；explain=true 一次请求带回被 draft/candidate 排除的结果池
 * （旧版要打两次请求）。
 */
export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const semantic = params.get('semantic') ?? 'off';
  const includeDraft = params.get('includeDraft') === 'true';

  const query = new URLSearchParams({ q, semantic, explain: 'true' });
  if (includeDraft) query.set('includeDraft', 'true');

  const search = useQuery({
    queryKey: ['search', query.toString()],
    queryFn: () => api.get<SearchResponse>(`/api/search?${query.toString()}`),
    enabled: q.trim() !== '',
  });

  const update = (key: string, value: string): void => {
    const next = new URLSearchParams(params);
    if (value === '') next.delete(key);
    else next.set(key, value);
    setParams(next);
  };

  return (
    <div>
      <div className="filter-bar">
        <input
          type="search"
          className="search-wide"
          placeholder="搜索记忆…"
          aria-label="搜索"
          defaultValue={q}
          onKeyDown={(event) => {
            if (event.key === 'Enter') update('q', event.currentTarget.value.trim());
          }}
        />
        <select aria-label="语义检索" value={semantic} onChange={(event) => update('semantic', event.target.value)}>
          <option value="off">语义 · 关</option>
          <option value="shadow">语义 · 影子</option>
          <option value="on">语义 · 开</option>
        </select>
        <label className="row">
          <input type="checkbox" checked={includeDraft} onChange={(event) => update('includeDraft', event.target.checked ? 'true' : '')} />
          含 draft / 候选
        </label>
      </div>

      {q.trim() === '' ? (
        <Panel title="搜索"><EmptyState title="输入关键词开始搜索" hint="支持标题、摘要与正文的混合检索" /></Panel>
      ) : search.isPending ? <SkeletonRows rows={5} /> : search.isError ? (
        <Panel title="搜索"><EmptyState title="搜索失败" hint={search.error.message} /></Panel>
      ) : (
        <>
          <p className="muted" style={{ marginBottom: 'var(--space-3)' }}>{search.data.note}</p>
          {search.data.items.length === 0 ? (
            <Panel title="结果"><EmptyState title="没有匹配的记忆" /></Panel>
          ) : (
            <ul className="related-list">
              {search.data.items.map((item) => (
                <li key={item.id}>
                  <Link to={`/memories/${item.id}`} className="related-item" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                    <div className="detail-meta">
                      <Badge tone={item.status === 'active' ? 'ok' : 'warn'}>{item.status}</Badge>
                      <strong>{item.title}</strong>
                      <Badge tone="info">{item.source}</Badge>
                      <span className="faint">{item.relevance} · score {item.score.toFixed(3)}</span>
                    </div>
                    <p className="muted">{item.excerpt}</p>
                    <span className="faint">{item.matchReason.join(' · ')}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}

          {search.data.excluded !== undefined && search.data.excluded.items.length > 0 ? (
            <Panel title={`被排除的 draft / 候选（${search.data.excluded.total}）`}>
              <p className="muted">这些结果命中了查询，但按默认召回规则未进入结果。</p>
              <ul className="related-list">
                {search.data.excluded.items.map((item) => (
                  <li key={item.id}>
                    <Link to={`/memories/${item.id}`} className="related-item">
                      <Badge tone="warn">{item.status}</Badge>
                      <span>{item.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}
        </>
      )}
    </div>
  );
}
