import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Checkbox, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { api, type Page } from '../lib/api';
import type { Memory } from '../lib/types';
import { useOverlay } from '../components/overlays';
import { useMemoryPreview } from '../components/memory-preview';
import { useNavCounts } from '../components/shell';
import { fmtTime, StatusBadge } from '../components/ui';
import { FilterBar, ListPagination, ListShell, type FilterSelect } from '../components/list-kit';

export function ReviewPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast, confirmAction } = useOverlay();
  const openMemoryPreview = useMemoryPreview();
  const { setNavCounts, garden } = useNavCounts();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [offset, setOffset] = useState(0);
  const [limit, setLimit] = useState(20);

  const drafts = useQuery({
    queryKey: ['memories', 'review', 'draft'],
    queryFn: () => api.get<Page<Memory>>('/api/memories?status=draft&limit=50'),
  });
  const candidates = useQuery({
    queryKey: ['memories', 'review', 'candidate'],
    queryFn: () => api.get<Page<Memory>>('/api/memories?status=candidate&limit=50'),
  });

  const all = [...(drafts.data?.items ?? []), ...(candidates.data?.items ?? [])]
    .sort((left, right) => String(right.updated ?? '').localeCompare(String(left.updated ?? '')));
  const needle = q.trim().toLowerCase();
  const items = all
    .filter((m) => status === '' || m.status === status)
    .filter((m) => needle === '' || m.title.toLowerCase().includes(needle) || m.summary.toLowerCase().includes(needle) || m.id.toLowerCase().includes(needle));
  useEffect(() => {
    setNavCounts(all.length, garden);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 计数随列表数据变化
  }, [all.length, garden]);

  if (drafts.isPending || candidates.isPending) return <Alert type="info" message="加载中…" />;
  if (drafts.isError || candidates.isError) return <Alert type="error" showIcon message={`加载失败：${drafts.error?.message ?? candidates.error?.message}`} />;

  const refresh = (): void => {
    setSelected(new Set());
    void drafts.refetch();
    void candidates.refetch();
    void queryClient.invalidateQueries({ queryKey: ['overview'] });
  };

  const runBatch = async (ids: string[], forget: boolean): Promise<void> => {
    if (ids.length === 0) { toast('warn', '未选择条目', '先勾选要批量处理的记忆'); return; }
    try {
      if (forget) {
        const ok = await confirmAction({
          title: `确认丢弃 ${ids.length} 条候选记忆？`, sub: ids.slice(0, 3).join(' · ') + (ids.length > 3 ? ' …' : ''),
          body: '丢弃等同遗忘：退出召回并保留审计。批量操作逐条记录 actor 与 request_id。',
          impact: ids.map((i) => `${i} → forgotten`).slice(0, 4), confirmLabel: '确认丢弃', danger: true, typed: 'FORGET',
        });
        if (!ok) return;
        for (const memoryId of ids) {
          await api.post(`/api/memories/${encodeURIComponent(memoryId)}/transition`, { type: 'forget', confirm: true, reason: 'discarded via web workbench' });
        }
        toast('ok', '已批量丢弃', `actor=web · lifecycle.forget × ${ids.length}`, '查看审计');
      } else {
        for (const memoryId of ids) {
          await api.post(`/api/memories/${encodeURIComponent(memoryId)}/transition`, { type: 'activate', reason: 'promoted via web workbench' });
        }
        toast('ok', '已批量晋升', `actor=web · lifecycle.activate × ${ids.length}`, '查看审计');
      }
      refresh();
    } catch (error) {
      toast('danger', '操作失败', error instanceof Error ? error.message : String(error));
    }
  };

  const selects: FilterSelect[] = [
    {
      key: 'status', label: '状态', value: status,
      options: [['draft', `draft（${drafts.data.items.length})`], ['candidate', `candidate（${candidates.data.items.length})`]] as const,
      onChange: (value) => { setStatus(value); setOffset(0); },
    },
  ];

  const safeOffset = offset >= items.length ? 0 : offset;
  const visible = items.slice(safeOffset, safeOffset + limit);
  const allVisibleSelected = visible.length > 0 && visible.every((m) => selected.has(m.id));

  const toggleOne = (id: string): void => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const columns: ColumnsType<Memory> = [
    {
      title: (
        <Checkbox
          checked={allVisibleSelected}
          indeterminate={!allVisibleSelected && visible.some((m) => selected.has(m.id))}
          onChange={() => setSelected(allVisibleSelected ? new Set() : new Set(visible.map((m) => m.id)))}
        />
      ),
      key: 'sel',
      width: 40,
      render: (_, m) => (
        <Checkbox
          checked={selected.has(m.id)}
          onClick={(event) => event.stopPropagation()}
          onChange={() => toggleOne(m.id)}
        />
      ),
    },
    { title: '状态', dataIndex: 'status', width: 90, render: (v: string) => <StatusBadge status={v} /> },
    {
      title: '摘要 / 内容', key: 'title',
      render: (_, m) => (
        <>
          <div className="cell-ellip" style={{ fontWeight: 600 }} title={m.title}>{m.title}</div>
          <div className="cell-sub" title={m.summary}>{m.summary}</div>
        </>
      ),
    },
    { title: '类型', dataIndex: 'type', width: 100, render: (v: string) => <span className="cell-mono">{v}</span> },
    { title: '记忆 ID', dataIndex: 'id', width: 190, render: (v: string) => <span className="cell-mono" title={v}>{v}</span> },
    { title: '更新', dataIndex: 'updated', width: 100, render: (v: string) => <span className="cell-mono">{fmtTime(v).slice(0, 10)}</span> },
    {
      title: '操作', key: 'actions', width: 200, fixed: 'right',
      render: (_, m) => (
        <Space size={6}>
          <Button size="small" type="primary" onClick={(event) => { event.stopPropagation(); void runBatch([m.id], false); }}>晋升</Button>
          <Button size="small" onClick={(event) => { event.stopPropagation(); navigate(`/memories/${m.id}/edit`); }}>编辑</Button>
          <Button size="small" danger onClick={(event) => { event.stopPropagation(); void runBatch([m.id], true); }}>丢弃</Button>
        </Space>
      ),
    },
  ];

  return (
    <ListShell
      header={(
        <FilterBar
          searchValue={q}
          searchPlaceholder="搜索标题 / 摘要 / ID…"
          onSearch={(value) => { setQ(value); setOffset(0); }}
          selects={selects}
          actions={(
            <>
              {selected.size > 0 ? <Tag color="blue">已选 {selected.size}</Tag> : null}
              <Button disabled={selected.size === 0} onClick={() => void runBatch([...selected], false)}>批量晋升</Button>
              <Button danger disabled={selected.size === 0} onClick={() => void runBatch([...selected], true)}>批量丢弃</Button>
            </>
          )}
        />
      )}
      pagination={(
        <ListPagination
          total={items.length}
          offset={safeOffset}
          limit={limit}
          onPage={setOffset}
          onLimit={(next) => { setLimit(next); setOffset(0); }}
        />
      )}
    >
      <Table<Memory>
        rowKey="id"
        size="middle"
        columns={columns}
        dataSource={visible}
        pagination={false}
        onRow={(m) => ({ onClick: () => void openMemoryPreview(m.id), style: { cursor: 'pointer' } })}
        scroll={{ x: 1000 }}
      />
    </ListShell>
  );
}
