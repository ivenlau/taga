import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, Checkbox, Flex, Input, Modal, Select, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { api, type Page } from '../lib/api';
import { useOverlay } from '../components/overlays';
import { EmptyState, fmtTime, Kv } from '../components/ui';
import { ListPagination, ListShell } from '../components/list-kit';
import { TYPE_OPTIONS } from './memories';

const SOURCE_KINDS = ['file', 'line', 'symbol', 'url', 'commit', 'test', 'tool_call'];

interface DomainPack {
  id: string;
  name?: string;
  title?: string;
  custom?: boolean;
  contextSection?: string;
  domain?: string;
  defaultMemoryType?: string;
  sourceKinds?: string[];
  privacyDefault?: string;
  enabled?: boolean;
}

interface JobRow {
  id: string;
  kind: string;
  status: string;
  updatedAt?: string;
  createdAt?: string;
}

export function PacksPage() {
  const queryClient = useQueryClient();
  const { toast, confirmAction, previewModal } = useOverlay();
  const [ingestText, setIngestText] = useState('');
  const [ingestPack, setIngestPack] = useState('');
  const [ingestType, setIngestType] = useState('lessons');
  const [newPackOpen, setNewPackOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorText, setEditorText] = useState('');
  const [jobOffset, setJobOffset] = useState(0);
  const [jobLimit, setJobLimit] = useState(20);

  const jobsQuery = useQuery({ queryKey: ['jobs', 'all'], queryFn: () => api.get<Page<JobRow>>('/api/jobs') });
  const packsQuery = useQuery({
    queryKey: ['packs'],
    queryFn: () => api.get<{ items: DomainPack[] }>('/api/packs').catch(() => ({ items: [] })),
  });

  const refresh = (): void => {
    void packsQuery.refetch();
    void jobsQuery.refetch();
    void queryClient.invalidateQueries({ queryKey: ['overview'] });
  };

  const wireFileDrop = (event: React.DragEvent<HTMLTextAreaElement>, apply: (value: string) => void, current: string): void => {
    event.preventDefault();
    const files = [...(event.dataTransfer?.files ?? [])].filter((file) => /\.(md|txt|markdown)$/i.test(file.name));
    if (files.length === 0) { toast('warn', '未读取文件', '仅支持拖放 .md / .txt 文件'); return; }
    void Promise.all(files.map((file) => file.text()))
      .then((chunks) => {
        const filled = chunks.join('\n\n---\n\n');
        apply(current.trim().length === 0 ? filled : `${current.replace(/\s+$/, '')}\n\n---\n\n${filled}`);
        toast('ok', '已填充', `读取 ${files.length} 个文件（${files.map((file) => file.name).join('、')}）`);
      })
      .catch((error: unknown) => toast('danger', '读取失败', error instanceof Error ? error.message : String(error)));
  };

  const runIngest = async (): Promise<void> => {
    const text = ingestText.trim();
    if (text === '') { toast('warn', '内容为空', '先粘贴要摄取的 Markdown 内容'); return; }
    try {
      const result = await api.post<{ count: number }>('/api/knowledge/ingest', {
        text,
        type: ingestType,
        ...(ingestPack !== '' ? { packId: ingestPack } : {}),
      });
      toast('ok', '已写入审计', `actor=web · knowledge.ingest · 生成 ${result.count} 条 draft`, '去审核队列');
      setIngestText('');
      refresh();
    } catch (error) {
      toast('danger', '摄取被拒绝', error instanceof Error ? error.message : String(error));
    }
  };

  const jobs = (jobsQuery.data?.items ?? []).filter((job) => String(job.kind).includes('knowledge'));
  const packs = packsQuery.data?.items ?? [];

  const packColumns: ColumnsType<DomainPack> = [
    {
      title: 'pack', dataIndex: 'id', width: 180, render: (v: string, pack) => (
        <Space size={6}><span className="cell-mono" title={v}>{v}</span>{pack.custom === true ? <Tag color="blue">custom</Tag> : null}</Space>
      ),
    },
    { title: '名称', key: 'name', width: 180, render: (_, pack) => <span className="cell-ellip" title={pack.name || pack.title || pack.id}>{pack.name || pack.title || pack.id}</span> },
    { title: '范围', key: 'scope', render: (_, pack) => <span className="cell-mono" style={{ opacity: 0.6 }} title={pack.contextSection || pack.domain || '—'}>{pack.contextSection || pack.domain || '—'}</span> },
    {
      title: '状态', key: 'enabled', width: 110,
      render: (_, pack) => <Tag color={pack.enabled === true ? 'green' : 'default'}>{pack.enabled === true ? 'enabled' : 'disabled'}</Tag>,
    },
    {
      title: '操作', key: 'actions', width: 230, fixed: 'right',
      render: (_, pack) => (
        <Flex gap={8} justify="flex-end">
          <Button
            size="small"
            onClick={() => previewModal({
              title: pack.title || pack.name || pack.id,
              sub: `${pack.id} · ${pack.enabled === true ? 'enabled' : 'disabled'}`,
              content: <Kv rows={[
                ['默认记忆类型', pack.defaultMemoryType ?? '—'],
                ['上下文段', pack.contextSection ?? '—'],
                ['支持来源', (pack.sourceKinds ?? []).join(' · ') || '—'],
                ['隐私默认', pack.privacyDefault ?? 'private'],
                ['定义来源', pack.custom === true ? '自定义（Brain 数据库）' : '内置（随发行）'],
              ]} />,
            })}
          >
            预览
          </Button>
          <Button
            size="small"
            onClick={async () => {
              try {
                await api.post(`/api/packs/${encodeURIComponent(pack.id)}/toggle`, { enabled: pack.enabled !== true });
                toast('ok', '已写入审计', `actor=web · pack.toggle · ${pack.id}`, '查看审计');
                refresh();
              } catch (error) {
                toast('danger', '操作失败', error instanceof Error ? error.message : String(error));
              }
            }}
          >
            {pack.enabled === true ? '停用' : '启用'}
          </Button>
          {pack.custom === true ? (
            <Button
              size="small"
              danger
              onClick={async () => {
                const confirmed = await confirmAction({
                  title: '删除自定义知识包',
                  sub: pack.id,
                  body: `将移除知识包定义「${pack.title || pack.id}」。已生成的证据、候选与审计记录不受影响。`,
                  impact: ['定义从 Brain 数据库移除', '该 pack 不再参与采集与上下文建议'],
                  confirmLabel: '删除',
                  danger: true,
                });
                if (!confirmed) return;
                try {
                  await api.post(`/api/packs/${encodeURIComponent(pack.id)}/remove`, {});
                  toast('ok', '已删除', `知识包 ${pack.id} 已移除`, '查看审计');
                  refresh();
                } catch (error) {
                  toast('danger', '删除失败', error instanceof Error ? error.message : String(error));
                }
              }}
            >
              删除
            </Button>
          ) : null}
        </Flex>
      ),
    },
  ];

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Alert type="info" showIcon message="知识包是领域模块：内置 writing / research / office，也可自定义添加；支持启用 / 停用、定义预览与自定义增删，采集证据经 pack 记录并生成建议。" />

      <Card
        title="知识包"
        extra={<Button size="small" type="primary" onClick={() => setNewPackOpen(true)}>新建知识包</Button>}
        styles={{ body: { padding: 0 } }}
      >
        <Table<DomainPack>
          rowKey="id"
          size="small"
          columns={packColumns}
          dataSource={packs}
          loading={packsQuery.isPending}
          locale={{ emptyText: <EmptyState text="暂无知识包" /> }}
          pagination={false}
          scroll={{ x: 900 }}
        />
      </Card>

      <Card
        title="摄取知识"
        extra={(
          <Space>
            <Typography.Text type="secondary" style={{ fontSize: 11 }}>多个条目用 --- 分隔 · 首行作为标题</Typography.Text>
            <Button size="small" onClick={() => { setEditorText(ingestText); setEditorOpen(true); }}>放大编辑</Button>
          </Space>
        )}
      >
        <Input.TextArea
          rows={10}
          placeholder={'粘贴 Markdown 知识条目，或拖放 .md / .txt 文件填充。例如：\n\n## 发布流程\n发布前必须执行 release:smoke…\n\n---\n\n## 路径比较\nWindows 路径比较前需归一化…'}
          value={ingestText}
          onChange={(event) => setIngestText(event.target.value)}
          onDrop={(event) => wireFileDrop(event, setIngestText, ingestText)}
          onDragOver={(event) => event.preventDefault()}
        />
        <Flex gap={12} align="center" wrap style={{ marginTop: 12 }}>
          <Select
            style={{ maxWidth: 220 }}
            value={ingestPack}
            options={[{ value: '', label: '不关联知识包' }, ...packs.map((pack) => ({ value: pack.id, label: pack.id }))]}
            onChange={setIngestPack}
          />
          <Select
            style={{ maxWidth: 160 }}
            value={ingestType}
            options={TYPE_OPTIONS.map((t) => ({ value: t, label: t }))}
            onChange={setIngestType}
          />
          <div style={{ flex: 1 }} />
          <Button type="primary" onClick={() => void runIngest()}>摄取为 draft</Button>
        </Flex>
        <Alert type="warning" showIcon style={{ marginTop: 12 }} message="生成 draft 记忆（不直接进入召回，需到审核队列确认）；命中敏感值规则的内容会被整体拒绝且不落盘。" />
      </Card>

      <Card title="摄取任务队列" extra={<span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11, opacity: 0.6 }}>jobs · knowledge.*</span>}>
        <ListShell height={420} pagination={<ListPagination total={jobs.length} offset={jobOffset} limit={jobLimit} onPage={setJobOffset} onLimit={(next) => { setJobLimit(next); setJobOffset(0); }} />}>
        <Table<JobRow>
          rowKey="id"
          size="small"
          dataSource={jobs.slice(jobOffset, jobOffset + jobLimit)}
          locale={{ emptyText: <EmptyState text="暂无摄取任务" /> }}
          pagination={false}
          columns={[
            { title: '任务', dataIndex: 'id', width: 220, render: (v: string) => <span className="cell-mono" title={v}>{v}</span> },
            { title: '来源', dataIndex: 'kind', width: 160, render: (v: string) => <span className="cell-mono" title={v}>{v}</span> },
            { title: '状态', dataIndex: 'status', width: 100, render: (v: string) => <Tag color={v === 'dead' || v === 'failed' ? 'red' : 'blue'}>{v}</Tag> },
            { title: '生成', key: 'out', width: 100, render: () => <span className="cell-mono" style={{ opacity: 0.6 }}>draft 候选</span> },
            { title: '时间', key: 'time', width: 130, render: (_, job) => <span className="cell-mono" style={{ opacity: 0.6 }}>{fmtTime(job.updatedAt || job.createdAt).slice(0, 16)}</span> },
          ]}
        />
        </ListShell>
      </Card>

      <Modal open={editorOpen} width="80vw" title="摄取知识" onCancel={() => setEditorOpen(false)} onOk={() => { setIngestText(editorText); setEditorOpen(false); toast('ok', '已应用', '编辑内容已同步到摄取文本框'); }} okText="应用">
        <Typography.Text type="secondary" style={{ fontSize: 11 }}>多个条目用 --- 分隔 · 可拖放 .md / .txt 文件填充</Typography.Text>
        <Input.TextArea
          rows={18}
          style={{ marginTop: 8, fontFamily: 'JetBrains Mono, Consolas, monospace', fontSize: 13 }}
          value={editorText}
          onChange={(event) => setEditorText(event.target.value)}
          onDrop={(event) => wireFileDrop(event, setEditorText, editorText)}
          onDragOver={(event) => event.preventDefault()}
        />
      </Modal>

      <NewPackModal
        open={newPackOpen}
        onClose={() => setNewPackOpen(false)}
        onCreated={(id) => {
          setNewPackOpen(false);
          toast('ok', '已创建', `自定义知识包 ${id} 已写入`, '查看审计');
          refresh();
        }}
      />
    </Space>
  );
}

function NewPackModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const { toast } = useOverlay();
  const [id, setId] = useState('');
  const [title, setTitle] = useState('');
  const [type, setType] = useState('lessons');
  const [section, setSection] = useState('');
  const [kinds, setKinds] = useState<ReadonlySet<string>>(new Set(['file', 'line', 'url']));

  return (
    <Modal
      open={open}
      title="新建知识包"
      onCancel={onClose}
      onOk={async () => {
        try {
          await api.post('/api/packs', {
            id: id.trim(),
            title: title.trim(),
            defaultMemoryType: type,
            sourceKinds: [...kinds],
            contextSection: section.trim(),
          });
          onCreated(id.trim());
        } catch (error) {
          toast('danger', '创建失败', error instanceof Error ? error.message : String(error));
        }
      }}
      okText="创建"
    >
      <Space direction="vertical" size={12} style={{ width: '100%' }}>
        <div>
          <Typography.Text type="secondary" style={{ fontSize: 11 }}>pack id（小写字母开头，可含数字与 -）</Typography.Text>
          <Input style={{ marginTop: 4 }} placeholder="teaching" autoComplete="off" value={id} onChange={(event) => setId(event.target.value)} />
        </div>
        <div>
          <Typography.Text type="secondary" style={{ fontSize: 11 }}>名称</Typography.Text>
          <Input style={{ marginTop: 4 }} placeholder="Teaching" autoComplete="off" value={title} onChange={(event) => setTitle(event.target.value)} />
        </div>
        <div>
          <Typography.Text type="secondary" style={{ fontSize: 11 }}>默认记忆类型</Typography.Text>
          <Select style={{ width: '100%', marginTop: 4 }} value={type} options={TYPE_OPTIONS.map((t) => ({ value: t, label: t }))} onChange={setType} />
        </div>
        <div>
          <Typography.Text type="secondary" style={{ fontSize: 11 }}>上下文段</Typography.Text>
          <Input style={{ marginTop: 4 }} placeholder="Teaching procedures and lesson plans" autoComplete="off" value={section} onChange={(event) => setSection(event.target.value)} />
        </div>
        <div>
          <Typography.Text type="secondary" style={{ fontSize: 11 }}>支持来源（点选）</Typography.Text>
          <div style={{ marginTop: 6 }}>
            <Checkbox.Group
              value={[...kinds]}
              options={SOURCE_KINDS}
              onChange={(values) => setKinds(new Set(values as string[]))}
            />
          </div>
        </div>
      </Space>
    </Modal>
  );
}
