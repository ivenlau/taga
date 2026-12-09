import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Page } from '../lib/api';
import { Badge, Button, EmptyState, Panel, SkeletonRows } from '../components/ui';
import { ConfigTab } from './config-tab';
import '../styles/pages.css';

type TabKey = 'ops' | 'config' | 'advanced';

interface JobRecord {
  id: string;
  kind: string;
  status: string;
  attempts: number;
  lastError?: string | null;
  updatedAt: string;
}

interface SystemResponse {
  brainPath: string;
  databasePath: string;
  integrity: { ok: boolean };
  memories: number;
  indexed: number;
  jobs: number;
  cursors: number;
  daemon: { running: boolean; stale: boolean; pid?: number };
  runtime: Record<string, unknown>;
  semantic: Record<string, unknown>;
  llm: Record<string, unknown>;
  notes: string[];
}

export function SystemPage() {
  const [tab, setTab] = useState<TabKey>('ops');
  return (
    <div>
      <div className="tab-row" role="tablist" aria-label="系统面板">
        {([
          ['ops', '运维'],
          ['config', '配置'],
          ['advanced', '高级'],
        ] as const).map(([key, label]) => (
          <button key={key} type="button" role="tab" className="tab" data-active={tab === key} aria-selected={tab === key} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'ops' ? <OpsTab /> : null}
      {tab === 'config' ? <ConfigTab /> : null}
      {tab === 'advanced' ? <AdvancedTab /> : null}
    </div>
  );
}

function OpsTab() {
  const queryClient = useQueryClient();
  const [confirmAction, setConfirmAction] = useState<'reindex' | 'vector-rebuild' | 'daemon-restart' | null>(null);
  const [jobFilter, setJobFilter] = useState('');
  const [showDoctor, setShowDoctor] = useState(false);

  const system = useQuery({ queryKey: ['system'], queryFn: () => api.get<SystemResponse>('/api/system') });
  const jobs = useQuery({
    queryKey: ['jobs', jobFilter],
    queryFn: () => api.get<Page<JobRecord>>(`/api/jobs?limit=10${jobFilter === '' ? '' : `&status=${jobFilter}`}`),
  });
  const doctor = useQuery({
    queryKey: ['system', 'doctor'],
    queryFn: () => api.get<Record<string, unknown>>('/api/system/doctor'),
    enabled: showDoctor,
  });

  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['system'] });
    void queryClient.invalidateQueries({ queryKey: ['jobs'] });
  };

  const maintenance = useMutation({
    mutationFn: (action: 'reindex' | 'vector-rebuild' | 'daemon-restart') =>
      api.post(`/api/system/${action}`, { confirm: true }),
    onSuccess: () => {
      setConfirmAction(null);
      invalidate();
    },
  });

  const retry = useMutation({
    mutationFn: (id: string) => api.post(`/api/jobs/${encodeURIComponent(id)}/retry`),
    onSuccess: invalidate,
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      {system.isPending ? <SkeletonRows rows={4} /> : system.isError ? (
        <Panel title="系统状态"><EmptyState title="无法读取系统状态" hint={system.error.message} /></Panel>
      ) : (
        <>
          <Panel title="运行状态">
            <div className="stat-row">
              <div className="stat"><div className="stat-value">{system.data.memories}</div><div className="stat-label">记忆（磁盘）</div></div>
              <div className="stat"><div className="stat-value">{system.data.indexed}</div><div className="stat-label">记忆（索引）</div></div>
              <div className="stat"><div className="stat-value">{system.data.jobs}</div><div className="stat-label">任务</div></div>
              <div className="stat"><div className="stat-value">{system.data.cursors}</div><div className="stat-label">游标</div></div>
            </div>
            <div className="detail-meta">
              <Badge tone={system.data.integrity.ok ? 'ok' : 'danger'}>SQLite {system.data.integrity.ok ? '完好' : '异常'}</Badge>
              <Badge tone={system.data.daemon.running ? 'ok' : system.data.daemon.stale ? 'warn' : 'neutral'}>
                daemon {system.data.daemon.running ? '运行中' : system.data.daemon.stale ? '失联' : '未运行'}
              </Badge>
              <Badge tone={String(system.data.semantic.indexStatus) === 'ready' ? 'ok' : 'neutral'}>语义索引 {String(system.data.semantic.indexStatus)}</Badge>
              <span className="mono faint">{system.data.brainPath}</span>
            </div>
            {system.data.notes.map((note) => <p key={note} className="faint">{note}</p>)}
          </Panel>

          <Panel title="维护">
            <div className="detail-actions">
              {confirmAction !== null ? (
                <>
                  <span className="muted">确认执行 {confirmAction}？</span>
                  <Button variant="danger" disabled={maintenance.isPending} onClick={() => maintenance.mutate(confirmAction)}>确认</Button>
                  <Button variant="ghost" onClick={() => setConfirmAction(null)}>取消</Button>
                </>
              ) : (
                <>
                  <Button onClick={() => setConfirmAction('reindex')}>重建全文索引…</Button>
                  <Button onClick={() => setConfirmAction('vector-rebuild')}>重建向量索引…</Button>
                  <Button onClick={() => setConfirmAction('daemon-restart')}>重启 daemon…</Button>
                </>
              )}
              <Button onClick={() => setShowDoctor(!showDoctor)}>{showDoctor ? '收起 doctor' : '运行 doctor'}</Button>
            </div>
            {maintenance.isError ? <p className="muted">执行失败：{maintenance.error.message}</p> : null}
            {showDoctor ? (
              doctor.isPending ? <SkeletonRows rows={4} /> : doctor.isError ? (
                <p className="muted">doctor 失败：{doctor.error.message}</p>
              ) : (
                <div className="body-block">{JSON.stringify(doctor.data, null, 2)}</div>
              )
            ) : null}
          </Panel>
        </>
      )}

      <Panel title="任务">
        <div className="filter-bar" style={{ marginBottom: 0 }}>
          <select aria-label="任务状态" value={jobFilter} onChange={(event) => setJobFilter(event.target.value)}>
            <option value="">全部状态</option>
            {['queued', 'running', 'failed', 'dead', 'done', 'cancelled'].map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </div>
        {jobs.isPending ? <SkeletonRows rows={4} /> : jobs.isError ? (
          <EmptyState title="无法读取任务" hint={jobs.error.message} />
        ) : jobs.data.items.length === 0 ? (
          <EmptyState title="没有任务" />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>任务</th>
                  <th>状态</th>
                  <th>尝试</th>
                  <th>更新</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {jobs.data.items.map((job) => (
                  <tr key={job.id}>
                    <td className="mono">{job.kind}</td>
                    <td><Badge tone={job.status === 'done' ? 'ok' : job.status === 'failed' || job.status === 'dead' ? 'danger' : 'neutral'}>{job.status}</Badge></td>
                    <td className="cell-meta">{job.attempts}</td>
                    <td className="cell-meta">{job.updatedAt.slice(0, 16).replace('T', ' ')}</td>
                    <td>
                      {job.status === 'failed' || job.status === 'dead' || job.status === 'cancelled' ? (
                        <Button size="sm" disabled={retry.isPending} onClick={() => retry.mutate(job.id)}>重试</Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}

function AdvancedTab() {
  const queryClient = useQueryClient();
  const [text, setText] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [validation, setValidation] = useState<string | null>(null);

  const snapshot = useQuery({ queryKey: ['config'], queryFn: () => api.get<{ raw: string; configPath: string }>('/api/config') });

  const validate = useMutation({
    mutationFn: (raw: string) => api.post<{ ok: boolean; errors: string[]; warnings: string[] }>('/api/config/validate', { text: raw }),
    onSuccess: (result) => setValidation(result.ok ? `校验通过${result.warnings.length > 0 ? `（${result.warnings.length} 条警告）` : ''}` : `校验失败：${result.errors.join('；')}`),
  });

  const save = useMutation({
    mutationFn: (raw: string) => api.put('/api/config/raw', { text: raw, reason: 'raw edit via web workbench' }),
    onSuccess: () => {
      setConfirming(false);
      setText(null);
      setValidation(null);
      void queryClient.invalidateQueries({ queryKey: ['config'] });
    },
  });

  if (snapshot.isPending) return <SkeletonRows rows={6} />;
  if (snapshot.isError) return <EmptyState title="无法读取配置" hint={snapshot.error.message} />;

  const current = text ?? snapshot.data.raw;
  return (
    <Panel title={`原始配置（${snapshot.data.configPath}）`}>
      <textarea
        rows={22}
        value={current}
        spellCheck={false}
        onChange={(event) => {
          setText(event.target.value);
          setValidation(null);
        }}
        aria-label="config.yaml 原文"
      />
      <div className="detail-actions">
        <Button disabled={validate.isPending} onClick={() => validate.mutate(current)}>校验</Button>
        {validation !== null ? <span className="muted">{validation}</span> : null}
        <div className="spacer" />
        {text !== null ? (
          confirming ? (
            <>
              <span className="muted">整体替换 config.yaml？建议先校验。</span>
              <Button variant="primary" disabled={save.isPending} onClick={() => save.mutate(current)}>确认保存</Button>
              <Button variant="ghost" onClick={() => setConfirming(false)}>取消</Button>
            </>
          ) : (
            <>
              <Button variant="primary" disabled={save.isPending} onClick={() => setConfirming(true)}>保存</Button>
              <Button variant="ghost" onClick={() => setText(null)}>放弃</Button>
            </>
          )
        ) : null}
      </div>
      {save.isError ? <p className="muted">保存失败：{save.error.message}</p> : null}
    </Panel>
  );
}
