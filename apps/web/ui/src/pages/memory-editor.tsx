import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import type { MemoryDetail } from '../lib/types';
import { Button, EmptyState, Panel, SkeletonRows } from '../components/ui';
import '../styles/pages.css';

const TYPES = ['preferences', 'environment', 'procedures', 'lessons', 'projects'] as const;

/**
 * 记忆编辑器：新建走 POST /api/memories，编辑走 PUT /api/memories/:id；
 * active / stale 记忆的改写需要显式确认（服务端也会 409 校验）。
 */
export function MemoryEditorPage() {
  const { id } = useParams();
  const isNew = id === undefined;
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const detail = useQuery({
    queryKey: ['memory', id ?? ''],
    queryFn: () => api.get<MemoryDetail>(`/api/memories/${encodeURIComponent(id ?? '')}`),
    enabled: !isNew,
  });

  const [type, setType] = useState<string>('lessons');
  const [scopeKind, setScopeKind] = useState<string>('global');
  const [scopeId, setScopeId] = useState('');
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [body, setBody] = useState('');
  const [tags, setTags] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [confirming, setConfirming] = useState(false);

  // 编辑模式：一次性把服务端数据灌入表单
  if (!isNew && detail.isSuccess && !loaded) {
    setLoaded(true);
    const memory = detail.data.memory;
    setType(memory.type);
    setScopeKind(memory.scope.kind);
    setScopeId(memory.scope.id ?? '');
    setTitle(memory.title);
    setSummary(memory.summary);
    setBody(detail.data.body ?? memory.summary);
    setTags(memory.tags.join(', '));
  }

  const save = useMutation({
    mutationFn: () => {
      const scope = scopeKind === 'global'
        ? { kind: 'global' }
        : { kind: scopeKind, id: scopeId === '' ? 'default' : scopeId };
      const payload = {
        ...(isNew ? { type, scope } : { scope }),
        title,
        summary,
        body,
        tags: tags.split(',').map((item) => item.trim()).filter((item) => item.length > 0),
        ...(confirming ? { confirm: true } : {}),
      };
      return isNew
        ? api.post<{ memory: MemoryDetail['memory'] }>('/api/memories', payload)
        : api.put<{ memory: MemoryDetail['memory']; superseded?: string }>(`/api/memories/${encodeURIComponent(id ?? '')}`, payload);
    },
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ['memories'] });
      void queryClient.invalidateQueries({ queryKey: ['memory'] });
      navigate(`/memories/${result.memory.id}`);
    },
  });

  const needsConfirm = !isNew
    && detail.isSuccess
    && (detail.data.memory.status === 'active' || detail.data.memory.status === 'stale');

  return (
    <div>
      {!isNew && detail.isPending ? <SkeletonRows rows={5} /> : !isNew && detail.isError ? (
        <Panel title="编辑记忆"><EmptyState title="无法读取记忆" hint={detail.error.message} /></Panel>
      ) : (
        <Panel title={isNew ? '新建记忆' : `编辑 ${id ?? ''}`}>
          <div className="filter-bar" style={{ marginBottom: 0 }}>
            <select aria-label="类型" value={type} disabled={!isNew} onChange={(event) => setType(event.target.value)}>
              {TYPES.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
            <select aria-label="作用域" value={scopeKind} onChange={(event) => setScopeKind(event.target.value)}>
              <option value="global">global</option>
              <option value="domain">domain</option>
              <option value="project">project</option>
            </select>
            {scopeKind !== 'global' ? (
              <input placeholder="scope id" aria-label="作用域 ID" value={scopeId} onChange={(event) => setScopeId(event.target.value)} />
            ) : null}
            <input placeholder="tags（逗号分隔）" aria-label="标签" value={tags} onChange={(event) => setTags(event.target.value)} style={{ minWidth: 180 }} />
          </div>
          <input placeholder="标题" aria-label="标题" value={title} onChange={(event) => setTitle(event.target.value)} />
          <input placeholder="摘要" aria-label="摘要" value={summary} onChange={(event) => setSummary(event.target.value)} />
          <textarea rows={14} placeholder="正文（Markdown）…" aria-label="正文" value={body} onChange={(event) => setBody(event.target.value)} />
          <div className="detail-actions">
            {needsConfirm && save.isIdle && !confirming ? (
              <span className="muted">此记忆为 active / stale，保存会产生 supersede 变更。</span>
            ) : null}
            {needsConfirm && !confirming ? (
              <Button variant="primary" disabled={save.isPending || title.trim() === ''} onClick={() => setConfirming(true)}>
                保存…
              </Button>
            ) : (
              <>
                <Button variant="primary" disabled={save.isPending || title.trim() === ''} onClick={() => save.mutate()}>
                  {save.isPending ? '保存中…' : confirming ? '确认保存' : '保存'}
                </Button>
                {confirming ? <Button variant="ghost" onClick={() => setConfirming(false)}>取消</Button> : null}
              </>
            )}
            <Button variant="ghost" onClick={() => navigate(isNew ? '/memories' : `/memories/${id ?? ''}`)}>返回</Button>
          </div>
          {save.isError ? <p className="muted">保存失败：{save.error.message}</p> : null}
        </Panel>
      )}
    </div>
  );
}
