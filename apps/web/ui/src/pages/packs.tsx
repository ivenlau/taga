import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { Badge, Button, EmptyState, Panel, SkeletonRows } from '../components/ui';
import '../styles/pages.css';

interface DomainPack {
  id: string;
  title: string;
  defaultMemoryType?: string;
  sourceKinds?: string[];
  contextSection?: string;
  enabled?: boolean;
  builtin?: boolean;
}

/** 知识包：启停、自定义包的创建与移除、文本摄取为 draft。 */
export function PacksPage() {
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [newId, setNewId] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [ingestText, setIngestText] = useState('');
  const [ingestPackId, setIngestPackId] = useState('');
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);

  const packs = useQuery({
    queryKey: ['packs'],
    queryFn: () => api.get<{ items: DomainPack[] }>('/api/packs'),
  });

  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['packs'] });
  };

  const toggle = useMutation({
    mutationFn: (input: { id: string; enabled: boolean }) => api.post(`/api/packs/${encodeURIComponent(input.id)}/toggle`, { enabled: input.enabled }),
    onSuccess: invalidate,
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.post(`/api/packs/${encodeURIComponent(id)}/remove`),
    onSuccess: () => {
      setConfirmRemove(null);
      invalidate();
    },
  });

  const create = useMutation({
    mutationFn: () => api.post('/api/packs', { id: newId, title: newTitle }),
    onSuccess: () => {
      setCreating(false);
      setNewId('');
      setNewTitle('');
      invalidate();
    },
  });

  const ingest = useMutation({
    mutationFn: () => api.post<{ count: number }>('/api/knowledge/ingest', {
      text: ingestText,
      ...(ingestPackId === '' ? {} : { packId: ingestPackId }),
    }),
    onSuccess: () => setIngestText(''),
  });

  return (
    <div>
      <div className="filter-bar">
        <Button variant="primary" onClick={() => setCreating(!creating)}>新建知识包</Button>
      </div>

      {creating ? (
        <Panel title="新建知识包">
          <div className="filter-bar" style={{ marginBottom: 0 }}>
            <input placeholder="id（小写字母与连字符）" aria-label="包 ID" value={newId} onChange={(event) => setNewId(event.target.value)} />
            <input placeholder="标题" aria-label="标题" value={newTitle} onChange={(event) => setNewTitle(event.target.value)} />
            <Button variant="primary" disabled={create.isPending || newId.trim() === ''} onClick={() => create.mutate()}>创建</Button>
            <Button variant="ghost" onClick={() => setCreating(false)}>取消</Button>
          </div>
          {create.isError ? <p className="muted">创建失败：{create.error.message}</p> : null}
        </Panel>
      ) : null}

      {packs.isPending ? <SkeletonRows rows={4} /> : packs.isError ? (
        <Panel title="知识包"><EmptyState title="无法读取知识包" hint={packs.error.message} /></Panel>
      ) : packs.data.items.length === 0 ? (
        <Panel title="知识包"><EmptyState title="暂无知识包" hint="知识包定义自动学习的来源类型与上下文归属" /></Panel>
      ) : (
        <ul className="related-list">
          {packs.data.items.map((pack) => (
            <li key={pack.id}>
              <Panel
                title={pack.title}
                actions={
                  <>
                    <Badge tone={pack.enabled === true ? 'ok' : 'neutral'}>{pack.enabled === true ? '已启用' : '未启用'}</Badge>
                    <Button
                      size="sm"
                      disabled={toggle.isPending}
                      onClick={() => toggle.mutate({ id: pack.id, enabled: pack.enabled !== true })}
                    >
                      {pack.enabled === true ? '停用' : '启用'}
                    </Button>
                    {pack.builtin !== true ? (
                      confirmRemove === pack.id ? (
                        <>
                          <Button variant="danger" size="sm" disabled={remove.isPending} onClick={() => remove.mutate(pack.id)}>确认删除</Button>
                          <Button variant="ghost" size="sm" onClick={() => setConfirmRemove(null)}>取消</Button>
                        </>
                      ) : (
                        <Button variant="danger" size="sm" onClick={() => setConfirmRemove(pack.id)}>删除</Button>
                      )
                    ) : null}
                  </>
                }
              >
                <div className="detail-meta">
                  <span className="mono">{pack.id}</span>
                  {pack.defaultMemoryType !== undefined ? <span>type: {pack.defaultMemoryType}</span> : null}
                  {pack.sourceKinds !== undefined ? <span>sources: {pack.sourceKinds.join(', ')}</span> : null}
                  {pack.builtin === true ? <Badge tone="info">内置</Badge> : null}
                </div>
              </Panel>
            </li>
          ))}
        </ul>
      )}

      <Panel title="摄取文本为 draft">
        <div className="filter-bar" style={{ marginBottom: 0 }}>
          <input placeholder="归入知识包 id（可选）" aria-label="知识包 ID" value={ingestPackId} onChange={(event) => setIngestPackId(event.target.value)} />
        </div>
        <textarea
          rows={5}
          placeholder="粘贴文本，多条用单独一行的 --- 分隔（最多 20 条）…"
          aria-label="摄取文本"
          value={ingestText}
          onChange={(event) => setIngestText(event.target.value)}
        />
        <div className="detail-actions">
          <Button variant="primary" disabled={ingest.isPending || ingestText.trim() === ''} onClick={() => ingest.mutate()}>
            {ingest.isPending ? '摄取中…' : '摄取为 draft'}
          </Button>
        </div>
        {ingest.isSuccess ? <p className="muted">已创建 {ingest.data.count} 条 draft 记忆</p> : null}
        {ingest.isError ? <p className="muted">摄取失败：{ingest.error.message}</p> : null}
      </Panel>
    </div>
  );
}
