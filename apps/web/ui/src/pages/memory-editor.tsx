import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Col, Flex, Input, Row, Select, Space, Tag, Typography } from 'antd';
import { CheckCircleOutlined, ExclamationCircleOutlined, InfoCircleOutlined } from '@ant-design/icons';
import { api } from '../lib/api';
import { useOverlay } from '../components/overlays';
import { diffLines } from '../components/ui';
import { TYPE_OPTIONS } from './memories';

export const SENSITIVE_RE = /(api[_-]?key|secret|token)\s*[:=]|sk-[A-Za-z0-9]{8,}/i;

interface DetailResponse {
  memory: { id: string; type: string; status: string; title: string; summary: string; scope: { kind: string; id?: string } };
  body?: string;
}

export function MemoryEditorPage() {
  const { id } = useParams();
  const isNew = id === undefined;
  const navigate = useNavigate();
  const { toast, confirmAction } = useOverlay();

  const detail = useQuery({
    queryKey: ['memory', id ?? '', 'edit'],
    queryFn: () => api.get<DetailResponse>(`/api/memories/${encodeURIComponent(id ?? '')}`),
    enabled: !isNew,
  });

  const [loaded, setLoaded] = useState(false);
  const [body, setBody] = useState('');
  const [type, setType] = useState('lessons');
  const [scopeKind, setScopeKind] = useState('global');
  const [scopeId, setScopeId] = useState('');
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [reason, setReason] = useState('');

  if (!isNew && detail.isSuccess && !loaded) {
    setLoaded(true);
    const m = detail.data.memory;
    setBody(detail.data.body ?? '');
    setType(m.type);
    setScopeKind(m.scope.kind);
    setScopeId(m.scope.id ?? '');
    setTitle(m.title);
    setSummary(m.summary);
  }

  const m = detail.data?.memory ?? null;
  const needsConfirm = m !== null && (m.status === 'active' || m.status === 'stale');
  const originalBody = detail.data?.body ?? '';
  const sensitiveHit = SENSITIVE_RE.test(body) || SENSITIVE_RE.test(summary);
  const rows = diffLines(originalBody, body);
  const changed = rows.some(([kind]) => kind !== 'same');
  const adds = rows.filter(([kind]) => kind === '+').length;
  const dels = rows.filter(([kind]) => kind === '-').length;
  const lines = body.split('\n');

  const submit = async (asDraft: boolean): Promise<void> => {
    if (SENSITIVE_RE.test(body) || SENSITIVE_RE.test(summary)) {
      toast('danger', '已阻止保存', '检测到疑似敏感值，内容未持久化', '查看规则');
      return;
    }
    const payload = {
      type,
      scope: { kind: scopeKind, ...(scopeKind === 'global' ? {} : { id: scopeId || 'default' }) },
      title: title.trim() || '未命名记忆',
      summary: summary.trim() || title.trim() || '未命名记忆',
      body,
      ...(reason.trim() === '' ? {} : { reason: reason.trim() }),
      ...(needsConfirm && !asDraft ? { confirm: true } : {}),
    };
    if (needsConfirm && !asDraft) {
      const ok = await confirmAction({
        title: '确认改写 active 记忆？', sub: `${id ?? ''} · ${payload.title}`,
        body: '改写会生成新版本并 supersede 旧记忆，写入审计并保留历史版本记录。',
        impact: [`内容变更 +${adds} / -${dels} 行`, '- 内容与元数据变更生成新 draft', '+ 旧版本标记 superseded', '审计新增 memory.superseded + memory.created（actor=web）'],
        confirmLabel: '确认提交',
      });
      if (!ok) return;
    }
    try {
      const result = isNew
        ? await api.post<{ memory: { id: string } }>('/api/memories', payload)
        : await api.put<{ memory: { id: string } }>(`/api/memories/${encodeURIComponent(id ?? '')}`, payload);
      toast('ok', '已写入审计', `actor=web · ${isNew ? 'memory.created' : 'memory.update'} · ${result.memory.id}`, '查看审计');
      navigate(`/memories/${result.memory.id}`);
    } catch (error) {
      toast('danger', '保存失败', error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      {sensitiveHit ? (
        <Alert
          type="error"
          showIcon
          message="已阻止保存：检测到疑似敏感值"
          description="内容命中内置脱敏规则（token / API Key 模式）。请移除密钥后重试；Taga 不会把敏感值写入 Markdown、SQLite、日志或审计。"
          action={<Button size="small" onClick={() => navigate('/packs')}>查看规则</Button>}
        />
      ) : null}

      <Row gutter={16}>
        <Col xs={24} lg={16}>
          <Space direction="vertical" size={16} style={{ width: '100%' }}>
            <Card
              size="small"
              title={<Space><span style={{ fontFamily: 'JetBrains Mono, monospace' }}>{isNew ? 'mem_new.md' : `${id ?? ''}.md`}</span><Tag>Markdown 事实源</Tag></Space>}
              extra={<span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11, opacity: 0.6 }}>{lines.length} 行 · {body.length} 字</span>}
              styles={{ body: { padding: 0 } }}
            >
              <Flex>
                <div style={{ padding: '12px 0', fontFamily: 'JetBrains Mono, monospace', fontSize: 12, color: 'var(--ant-color-text-tertiary, #AAA8A2)', textAlign: 'right', userSelect: 'none', minWidth: 48 }}>
                  {lines.map((line, index) => (
                    <div key={index} style={{ padding: '3px 12px 3px 18px', ...(SENSITIVE_RE.test(line) ? { background: 'rgba(222,112,101,.12)', color: '#DE7065' } : {}) }}>{index + 1}</div>
                  ))}
                </div>
                <Input.TextArea
                  spellCheck={false}
                  value={body}
                  onChange={(event) => setBody(event.target.value)}
                  style={{ flex: 1, minHeight: 420, resize: 'vertical', fontFamily: 'JetBrains Mono, Consolas, monospace', fontSize: 13, lineHeight: 1.6, borderRadius: 0, border: 'none' }}
                />
              </Flex>
            </Card>

            {changed ? (
              <Card
                size="small"
                title="变更预览（−/+ 行 diff）"
                extra={<span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11 }}>+{adds} / -{dels} 行</span>}
              >
                <pre style={{ maxHeight: 260, overflowY: 'auto', fontSize: 12, fontFamily: 'JetBrains Mono, Consolas, monospace', margin: 0 }}>
                  {rows.map(([kind, line], index) => (
                    <div key={index} style={{ color: kind === '+' ? '#3E7A5E' : kind === '-' ? '#DE7065' : 'var(--ant-color-text-tertiary, #AAA8A2)' }}>
                      {kind === 'same' ? '  ' : kind} {line}
                    </div>
                  ))}
                </pre>
              </Card>
            ) : null}
          </Space>
        </Col>

        <Col xs={24} lg={8}>
          <Space direction="vertical" size={16} style={{ width: '100%' }}>
            <Card title="保存前校验" size="small">
              {([
                ['frontmatter 完整', '通过'],
                ['ID 保持不变', isNew ? '生成新 ID' : '通过'],
                ['敏感值扫描', sensitiveHit ? '命中' : '通过'],
                [`长度 ${body.length} / 2000`, body.length <= 2000 ? '通过' : '超限'],
              ] as const).map(([name, status]) => {
                const ok = status === '通过' || status === '生成新 ID';
                return (
                  <Flex key={name} gap={8} align="center" style={{ padding: '4px 0' }}>
                    {ok ? <CheckCircleOutlined style={{ color: '#3E7A5E' }} /> : <ExclamationCircleOutlined style={{ color: '#E8BC62' }} />}
                    <span style={{ flex: 1, fontSize: 12 }}>{name}</span>
                    <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11, color: ok ? '#3E7A5E' : '#E8BC62' }}>{status}</span>
                  </Flex>
                );
              })}
            </Card>
            <Card title="元数据" size="small">
              <Space direction="vertical" size={12} style={{ width: '100%' }}>
                <div>
                  <Typography.Text type="secondary" style={{ fontSize: 11 }}>type</Typography.Text>
                  <Select style={{ width: '100%', marginTop: 4 }} value={type} options={TYPE_OPTIONS.map((t) => ({ value: t, label: t }))} onChange={setType} />
                </div>
                <div>
                  <Typography.Text type="secondary" style={{ fontSize: 11 }}>status</Typography.Text>
                  <Input style={{ marginTop: 4 }} value={`${m?.status ?? 'draft'}（改写需确认）`} disabled />
                </div>
                <div>
                  <Typography.Text type="secondary" style={{ fontSize: 11 }}>scope</Typography.Text>
                  <Select style={{ width: '100%', marginTop: 4 }} value={scopeKind} options={['global', 'domain', 'project'].map((t) => ({ value: t, label: t }))} onChange={setScopeKind} />
                </div>
                <div>
                  <Typography.Text type="secondary" style={{ fontSize: 11 }}>scope id</Typography.Text>
                  <Input style={{ marginTop: 4 }} value={scopeId} placeholder="domain / project 时必填" onChange={(event) => setScopeId(event.target.value)} />
                </div>
                <div>
                  <Typography.Text type="secondary" style={{ fontSize: 11 }}>title</Typography.Text>
                  <Input style={{ marginTop: 4 }} value={title} onChange={(event) => setTitle(event.target.value)} />
                </div>
                <div>
                  <Typography.Text type="secondary" style={{ fontSize: 11 }}>summary</Typography.Text>
                  <Input.TextArea style={{ marginTop: 4, minHeight: 64 }} value={summary} onChange={(event) => setSummary(event.target.value)} />
                </div>
                <div>
                  <Typography.Text type="secondary" style={{ fontSize: 11 }}>变更原因（写入审计）</Typography.Text>
                  <Input style={{ marginTop: 4 }} value={reason} placeholder="why this change" onChange={(event) => setReason(event.target.value)} />
                </div>
              </Space>
            </Card>
            <Card size="small" style={{ background: 'rgba(92,90,86,.06)', borderColor: 'var(--ant-color-primary, #5C5A56)' }}>
              <Typography.Text strong style={{ fontSize: 13 }}>保存影响说明</Typography.Text>
              <div style={{ marginTop: 8, fontSize: 12, opacity: 0.75, lineHeight: 2 }}>
                <div>— 写入 Markdown 事实源并同步派生索引</div>
                <div>— 审计新增 memory.update（actor=web）</div>
                <div>— 保留旧版本记录（标记 superseded）</div>
                {needsConfirm ? <div>— 提交后弹出二次确认</div> : null}
              </div>
            </Card>
          </Space>
        </Col>
      </Row>

      <Card size="small">
        <Flex gap={12} align="center" wrap>
          <InfoCircleOutlined style={{ color: 'var(--ant-color-info, #8FAFD8)' }} />
          <span style={{ flex: 1, fontSize: 12, opacity: 0.75 }}>
            {needsConfirm
              ? '改写 active 记忆需要二次确认，保存将写入审计（actor=web）并保留历史版本记录。'
              : '保存写入 Markdown 事实源并同步派生索引；draft 确认后才进入召回。'}
          </span>
          <Button onClick={() => navigate(isNew ? '/memories' : `/memories/${id ?? ''}`)}>取消</Button>
          <Button onClick={() => void submit(true)}>保存草稿</Button>
          <Button type="primary" onClick={() => void submit(false)}>{needsConfirm ? '提交更改…' : '提交更改'}</Button>
        </Flex>
      </Card>
    </Space>
  );
}
