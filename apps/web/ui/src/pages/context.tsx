import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api } from '../lib/api';
import { Badge, Button, Panel, SkeletonRows } from '../components/ui';
import '../styles/pages.css';

interface PreviewResponse {
  pack: Record<string, unknown>;
  stats: Record<string, unknown>;
  trace: unknown;
  source: string;
  stale: boolean;
}

/**
 * 上下文预览：按需计算（POST /api/context/preview），结果面板一次性展示
 * pack + stats + trace；注入需要显式确认与目标路径。
 */
export function ContextPage() {
  const [agentId, setAgentId] = useState('web');
  const [projectId, setProjectId] = useState('');
  const [task, setTask] = useState('');
  const [tokenBudget, setTokenBudget] = useState('');
  const [targetPath, setTargetPath] = useState('');
  const [confirmingInject, setConfirmingInject] = useState(false);

  const preview = useMutation({
    mutationFn: () =>
      api.post<PreviewResponse>('/api/context/preview', {
        agentId,
        ...(projectId === '' ? {} : { projectId }),
        task,
        ...(tokenBudget === '' ? {} : { tokenBudget: Number(tokenBudget) }),
      }),
  });

  const inject = useMutation({
    mutationFn: () =>
      api.post<{ packId: string; injectedPath: string }>('/api/context/inject', {
        confirm: true,
        targetPath,
        agentId,
        ...(projectId === '' ? {} : { projectId }),
        task,
      }),
    onSuccess: () => setConfirmingInject(false),
  });

  const packText = (pack: Record<string, unknown>): string => {
    const content = pack.content;
    return typeof content === 'string' ? content : JSON.stringify(pack, null, 2);
  };

  return (
    <div>
      <Panel title="生成上下文包">
        <div className="filter-bar" style={{ marginBottom: 0 }}>
          <input aria-label="Agent ID" placeholder="agentId（默认 web）" value={agentId} onChange={(event) => setAgentId(event.target.value)} />
          <input aria-label="项目 ID" placeholder="projectId（可选）" value={projectId} onChange={(event) => setProjectId(event.target.value)} />
          <input aria-label="Token 预算" placeholder="tokenBudget（可选）" value={tokenBudget} onChange={(event) => setTokenBudget(event.target.value)} style={{ maxWidth: 160 }} />
        </div>
        <textarea
          rows={3}
          placeholder="任务描述…"
          aria-label="任务"
          value={task}
          onChange={(event) => setTask(event.target.value)}
        />
        <div className="detail-actions">
          <Button variant="primary" disabled={preview.isPending || task.trim() === ''} onClick={() => preview.mutate()}>
            {preview.isPending ? '生成中…' : '生成预览'}
          </Button>
        </div>
      </Panel>

      {preview.isPending ? <div style={{ marginTop: 'var(--space-4)' }}><SkeletonRows rows={5} /></div> : null}
      {preview.isError ? <p className="muted">生成失败：{preview.error.message}</p> : null}

      {preview.data !== undefined ? (() => {
        const data = preview.data;
        return (
        <div style={{ marginTop: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <Panel
            title="上下文包"
            actions={
              <>
                <Badge tone={data.stale ? 'warn' : 'ok'}>{data.stale ? '含过期项' : '新鲜'}</Badge>
                <Badge tone="neutral">{data.source}</Badge>
                <Button size="sm" onClick={() => void navigator.clipboard.writeText(packText(data.pack))}>复制</Button>
              </>
            }
          >
            <div className="body-block">{packText(data.pack)}</div>
          </Panel>
          <Panel title="统计">
            <div className="body-block">{JSON.stringify(data.stats, null, 2)}</div>
          </Panel>
          <Panel title="纳入轨迹">
            <div className="body-block">{JSON.stringify(data.trace, null, 2)}</div>
          </Panel>
          <Panel title="注入到 Agent 指令">
            <input
              placeholder="目标指令文件的绝对路径…"
              aria-label="目标路径"
              value={targetPath}
              onChange={(event) => setTargetPath(event.target.value)}
            />
            {confirmingInject ? (
              <div className="detail-actions">
                <span className="muted">将托管块写入 {targetPath}，确认？</span>
                <Button variant="primary" disabled={inject.isPending} onClick={() => inject.mutate()}>确认注入</Button>
                <Button variant="ghost" onClick={() => setConfirmingInject(false)}>取消</Button>
              </div>
            ) : (
              <div className="detail-actions">
                <Button disabled={targetPath.trim() === ''} onClick={() => setConfirmingInject(true)}>注入…</Button>
              </div>
            )}
            {inject.isSuccess ? <p className="muted">已写入 {inject.data.injectedPath}</p> : null}
            {inject.isError ? <p className="muted">注入失败：{inject.error.message}</p> : null}
          </Panel>
        </div>
        );
      })() : null}
    </div>
  );
}
