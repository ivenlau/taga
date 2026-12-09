import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { api, type Page } from '../lib/api';
import type { Candidate } from '../lib/types';
import { Badge, Button, EmptyState, Panel, SkeletonRows } from '../components/ui';
import '../styles/pages.css';

interface CandidateList extends Page<Candidate> {
  counts: Record<string, number>;
}

/**
 * 候选审阅：决策页签进 URL，接受 / 拒绝即时生效，展开看候选全文（渐进披露）。
 */
export function CandidatesPage() {
  const [params, setParams] = useSearchParams();
  const decision = params.get('decision') ?? 'pending';
  const [expanded, setExpanded] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const candidates = useQuery({
    queryKey: ['candidates', decision],
    queryFn: () => api.get<CandidateList>(`/api/candidates?decision=${encodeURIComponent(decision)}&limit=20`),
  });

  const decide = useMutation({
    mutationFn: (input: { id: string; action: 'accept' | 'reject' }) =>
      api.post(`/api/candidates/${encodeURIComponent(input.id)}/${input.action}`, { reason: `${input.action}ed via web workbench` }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['candidates'] });
      void queryClient.invalidateQueries({ queryKey: ['memories'] });
    },
  });

  return (
    <div>
      <div className="filter-bar" role="tablist" aria-label="候选决策">
        {(['pending', 'accepted', 'rejected'] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            className="tab"
            data-active={decision === value}
            aria-selected={decision === value}
            onClick={() => setParams({ decision: value })}
          >
            {value}
            {candidates.data !== undefined ? `（${candidates.data.counts[value] ?? 0}）` : ''}
          </button>
        ))}
      </div>

      {candidates.isPending ? <SkeletonRows rows={4} /> : candidates.isError ? (
        <Panel title="候选"><EmptyState title="无法读取候选" hint={candidates.error.message} /></Panel>
      ) : candidates.data.items.length === 0 ? (
        <Panel title="候选"><EmptyState title="没有候选" hint="学习流水线产生的候选会出现在这里" /></Panel>
      ) : (
        <ul className="related-list">
          {candidates.data.items.map((candidate) => (
            <li key={candidate.id}>
              <Panel
                title={candidate.title}
                actions={
                  candidate.decision === 'pending' ? (
                    <>
                      <Button variant="primary" size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ id: candidate.id, action: 'accept' })}>接受</Button>
                      <Button size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ id: candidate.id, action: 'reject' })}>拒绝</Button>
                    </>
                  ) : (
                    <Badge tone={candidate.decision === 'accepted' ? 'ok' : 'neutral'}>{candidate.decision}</Badge>
                  )
                }
              >
                <p className="muted">{candidate.summary}</p>
                <div className="detail-meta">
                  <span className="mono faint">{candidate.id}</span>
                  <Badge tone="info">{candidate.memoryType}</Badge>
                  <span>confidence {candidate.confidence.toFixed(2)}</span>
                  <span>{candidate.createdAt.slice(0, 10)}</span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setExpanded(expanded === candidate.id ? null : candidate.id)}>
                    {expanded === candidate.id ? '收起' : '展开全文'}
                  </button>
                </div>
                {expanded === candidate.id ? <div className="body-block">{candidate.body}</div> : null}
              </Panel>
            </li>
          ))}
        </ul>
      )}
      {decide.isError ? <p className="muted">操作失败：{decide.error.message}</p> : null}
    </div>
  );
}
