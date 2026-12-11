import { Descriptions, Empty, Pagination, Tag, type DescriptionsProps } from 'antd';

/** 状态徽章：颜色 + 文字双通道（沿用旧版状态色语义）。 */
export function StatusBadge({ status }: { status: string }) {
  const color = ({ active: 'green', draft: 'gold', candidate: 'blue', stale: 'default', superseded: 'default', forgotten: 'red' } as Record<string, string>)[status] ?? 'default';
  return <Tag color={color}>{status}</Tag>;
}

export function Kv({ rows }: { rows: readonly (readonly [string, string])[] }) {
  const items: DescriptionsProps['items'] = rows.map(([key, value], index) => ({
    key: index,
    label: <span style={{ fontFamily: 'JetBrains Mono, Consolas, monospace', fontSize: 11 }}>{key}</span>,
    children: <span style={{ fontFamily: 'JetBrains Mono, Consolas, monospace', fontSize: 12, wordBreak: 'break-all' }}>{value}</span>,
  }));
  return (
    <Descriptions
      size="small"
      column={1}
      labelStyle={{ width: 132, verticalAlign: 'top' }}
      contentStyle={{ paddingBottom: 4 }}
      items={items}
    />
  );
}

export function EmptyState({ text }: { text: string }) {
  return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={text} style={{ margin: '24px 0' }} />;
}

/** 分页条（数字式，总数十进制展示）。 */
export function Pager({ total, offset, limit, onPage }: { total: number; offset: number; limit: number; onPage: (offset: number) => void }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '12px 0' }}>
      <Pagination
        size="small"
        current={Math.floor(offset / limit) + 1}
        pageSize={limit}
        total={total}
        showTotal={(t, range) => `显示 ${range[0]}–${range[1]} / ${t}`}
        onChange={(page) => onPage((page - 1) * limit)}
      />
    </div>
  );
}

export function fmtTime(value: string | undefined | null): string {
  const date = new Date(value ?? '');
  if (value === undefined || value === null || value === '' || Number.isNaN(date.getTime())) return String(value ?? '');
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function downloadFile(name: string, content: string, mime?: string): void {
  const blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function diffLines(oldText: string, newText: string): (readonly [string, string])[] {
  const oldLines = String(oldText ?? '').split('\n');
  const newLines = String(newText ?? '').split('\n');
  let start = 0;
  while (start < oldLines.length && start < newLines.length && oldLines[start] === newLines[start]) start += 1;
  let endOld = oldLines.length - 1;
  let endNew = newLines.length - 1;
  while (endOld >= start && endNew >= start && oldLines[endOld] === newLines[endNew]) { endOld -= 1; endNew -= 1; }
  const rows: (readonly [string, string])[] = [];
  for (let i = 0; i < start; i += 1) rows.push(['same', oldLines[i] ?? '']);
  for (let i = start; i <= endOld; i += 1) rows.push(['-', oldLines[i] ?? '']);
  for (let i = start; i <= endNew; i += 1) rows.push(['+', newLines[i] ?? '']);
  for (let i = endNew + 1; i < newLines.length; i += 1) rows.push(['same', newLines[i] ?? '']);
  return rows;
}
