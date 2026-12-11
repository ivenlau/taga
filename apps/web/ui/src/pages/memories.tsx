import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Space, Table, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { PlusOutlined } from '@ant-design/icons';
import { api, type Page } from '../lib/api';
import type { Memory } from '../lib/types';
import { fmtTime, StatusBadge } from '../components/ui';
import { FilterBar, ListPagination, ListShell, type FilterSelect } from '../components/list-kit';

export const TYPE_OPTIONS = ['preferences', 'environment', 'procedures', 'lessons', 'projects'] as const;
export const STATUS_OPTIONS = ['draft', 'candidate', 'active', 'stale', 'superseded', 'forgotten'] as const;

export function MemoriesPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const type = params.get('type') ?? '';
  const status = params.get('status') ?? '';
  const q = params.get('q') ?? '';
  const projectId = params.get('projectId') ?? '';
  const scope = params.get('scope') ?? '';
  const days = params.get('days') ?? '';
  const sort = params.get('sort') ?? 'updated-desc';
  const offset = Math.max(0, Number(params.get('offset') ?? '0') || 0);
  const limit = Math.max(1, Number(params.get('limit') ?? '20') || 20);

  const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (type !== '') query.set('type', type);
  if (status !== '') query.set('status', status);
  if (q !== '') query.set('q', q);
  if (scope !== '') query.set('scope', scope);
  if (projectId !== '') query.set('projectId', projectId);
  if (days !== '') query.set('updatedAfter', new Date(Date.now() - Number(days) * 86_400_000).toISOString());
  if (sort !== 'updated-desc') query.set('sort', sort);

  const memories = useQuery({
    queryKey: ['memories', query.toString()],
    queryFn: () => api.get<Page<Memory>>(`/api/memories?${query.toString()}`),
  });
  const projects = useQuery({
    queryKey: ['projects'],
    queryFn: () => api.get<{ items: { id: string }[] }>('/api/projects').catch(() => ({ items: [] })),
  });

  const patch = (changes: Record<string, string | null>): void => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value === '') next.delete(key);
      else next.set(key, value);
    }
    setParams(next);
  };

  const selects: FilterSelect[] = [
    { key: 'type', label: '类型', value: type, options: TYPE_OPTIONS.map((t) => [t, t] as const), onChange: (value) => patch({ type: value, offset: null }) },
    { key: 'status', label: '状态', value: status, options: STATUS_OPTIONS.map((t) => [t, t] as const), onChange: (value) => patch({ status: value, offset: null }) },
    { key: 'scope', label: '范围', value: scope, options: ['global', 'domain', 'project'].map((t) => [t, t] as const), onChange: (value) => patch({ scope: value, offset: null }) },
    { key: 'projectId', label: '项目', value: projectId, options: (projects.data?.items ?? []).map((p) => [p.id, p.id] as const), onChange: (value) => patch({ projectId: value, offset: null }) },
    { key: 'days', label: '时间', value: days, options: [['7', '最近 7 天'], ['30', '最近 30 天'], ['90', '最近 90 天']] as const, onChange: (value) => patch({ days: value, offset: null }) },
    {
      key: 'sort', label: '排序', value: sort === 'updated-desc' ? '' : sort,
      options: [['updated-asc', '更新时间 ↑'], ['title', '标题 A→Z']] as const,
      onChange: (value) => patch({ sort: value === '' ? null : value, offset: null }),
    },
  ];

  const columns: ColumnsType<Memory> = [
    {
      title: '记忆 ID',
      dataIndex: 'id',
      width: 190,
      render: (value: string) => <span className="cell-mono" title={value}>{value}</span>,
    },
    {
      title: '摘要 / 内容',
      key: 'title',
      render: (_, m) => (
        <a onClick={() => navigate(`/memories/${m.id}`)} style={{ cursor: 'pointer', display: 'block', minWidth: 0 }}>
          <div className="cell-ellip" style={{ fontWeight: 600 }} title={m.title}>{m.title}</div>
          <div className="cell-sub" title={m.summary}>{m.summary}</div>
        </a>
      ),
    },
    { title: '类型', dataIndex: 'type', width: 100, render: (v: string) => <span className="cell-mono">{v}</span> },
    { title: '状态', dataIndex: 'status', width: 90, render: (v: string) => <StatusBadge status={v} /> },
    {
      title: '范围', key: 'scope', width: 120,
      render: (_, m) => <span className="cell-mono">{m.scope?.kind}{m.scope?.id ? `:${m.scope.id}` : ''}</span>,
    },
    {
      title: '有用/无用', key: 'useful', width: 100,
      render: (_, m) => <span className="cell-mono">{m.usefulCount ?? 0} / {m.notUsefulCount ?? 0}</span>,
    },
    {
      title: '更新', dataIndex: 'updated', width: 100,
      render: (v: string) => <span className="cell-mono">{fmtTime(v).slice(0, 10)}</span>,
    },
    {
      title: '操作', key: 'actions', width: 100, fixed: 'right',
      render: (_, m) => (
        <Button
          size="small"
          onClick={(event) => { event.stopPropagation(); navigate(`/memories/${m.id}/edit`); }}
        >
          编辑
        </Button>
      ),
    },
  ];

  return (
    <ListShell
      header={(
        <FilterBar
          searchValue={q}
          searchPlaceholder="搜索记忆内容、ID、标签…"
          onSearch={(value) => patch({ q: value, offset: null })}
          selects={selects}
          actions={<Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/memories/new')}>新建记忆</Button>}
        />
      )}
      pagination={(
        <ListPagination
          total={memories.data?.total ?? 0}
          offset={memories.data?.offset ?? offset}
          limit={memories.data?.limit ?? limit}
          onPage={(next) => patch({ offset: next === 0 ? null : String(next) })}
          onLimit={(next) => patch({ limit: String(next), offset: null })}
        />
      )}
    >
      <Table<Memory>
        rowKey="id"
        size="middle"
        columns={columns}
        loading={memories.isPending}
        dataSource={memories.data?.items ?? []}
        pagination={false}
        onRow={(m) => ({ onClick: () => navigate(`/memories/${m.id}`), style: { cursor: 'pointer' } })}
        scroll={{ x: 900 }}
      />
    </ListShell>
  );
}
