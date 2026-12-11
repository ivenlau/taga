import { Button, Typography } from 'antd';
import { useNavigate } from 'react-router-dom';
import { useOverlay } from './overlays';
import { api } from '../lib/api';
import { fmtTime, Kv } from './ui';

interface PreviewMemory {
  memory: { id: string; title: string; type: string; status: string; scope?: { kind: string; id?: string }; summary: string; updated: string; usefulCount?: number; notUsefulCount?: number; tags?: string[]; sourceTrust?: string };
  body?: string;
}

/** 记忆预览弹窗（骨架 → 内容，含详情/编辑入口）。 */
export function useMemoryPreview() {
  const { previewModal, closePreview } = useOverlay();
  const navigate = useNavigate();
  return async (id: string, fallbackTitle = ''): Promise<void> => {
    previewModal({ title: fallbackTitle || '加载中…', sub: id, content: <><div className="skeleton" style={{ width: '60%' }} /><div className="skeleton" style={{ width: '80%' }} /></> });
    try {
      const data = await api.get<PreviewMemory>(`/api/memories/${encodeURIComponent(id)}`);
      const m = data.memory;
      previewModal({
        title: m.title,
        sub: `${m.id} · ${m.type} · ${m.status} · ${m.scope?.kind ?? ''}${m.scope?.id ? `:${m.scope.id}` : ''}`,
        content: (
          <>
            <Typography.Paragraph type="secondary">{m.summary}</Typography.Paragraph>
            <pre style={{ background: 'rgba(120,120,110,.08)', borderRadius: 6, padding: '14px 16px', whiteSpace: 'pre-wrap', fontFamily: 'JetBrains Mono, Consolas, monospace', fontSize: 13, maxHeight: '40vh', overflowY: 'auto' }}>
              {data.body ?? ''}
            </pre>
            <Kv rows={[
              ['更新', fmtTime(m.updated)],
              ['useful / not_useful', `${m.usefulCount ?? 0} / ${m.notUsefulCount ?? 0}`],
              ['tags', (m.tags ?? []).join(', ') || '—'],
              ['sourceTrust', m.sourceTrust ?? ''],
            ]} />
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <Button size="small" onClick={() => { closePreview(); navigate(`/memories/${m.id}`); }}>查看详情页 →</Button>
              <Button size="small" onClick={() => { closePreview(); navigate(`/memories/${m.id}/edit`); }}>编辑 →</Button>
            </div>
          </>
        ),
      });
    } catch (error) {
      previewModal({
        title: fallbackTitle || '预览失败',
        sub: id,
        content: <Typography.Text type="danger">{error instanceof Error ? error.message : String(error)}</Typography.Text>,
      });
    }
  };
}
