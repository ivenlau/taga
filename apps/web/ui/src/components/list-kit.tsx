import { useEffect, useState, type ReactNode } from 'react';
import { Button, Flex, Input, Pagination, Select, Space } from 'antd';
import { DownOutlined, FilterOutlined, ReloadOutlined, SearchOutlined, UpOutlined } from '@ant-design/icons';

/*
 * 列表页统一框架：
 * - FilterBar：单一复合控件「筛选 → 搜索框 → 搜索按钮 →（动态）重置图标」；
 *   筛选项统一为下拉，可折叠（默认收起）。有筛选条件或搜索框有内容时才出现重置图标
 * - ListShell：搜索栏钉在顶部，列表区独立滚动，分页器钉在底部
 * - ListPagination：简洁分页条，默认 20 条/页可调，右对齐
 */

export interface FilterSelect {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly options: readonly (readonly [string, string])[];
  onChange(value: string): void;
}

export function FilterBar({ searchValue, searchPlaceholder = '搜索…', onSearch, selects = [], actions }: {
  searchValue?: string;
  searchPlaceholder?: string;
  onSearch?: (value: string) => void;
  selects?: readonly FilterSelect[];
  /** 功能按钮区：右对齐，与搜索控件分离（如 新建记忆 / 重新扫描 / 批量操作） */
  actions?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(searchValue ?? '');
  useEffect(() => { setText(searchValue ?? ''); }, [searchValue]);

  const activeCount = selects.filter((s) => s.value !== '').length;
  // 有筛选条件或搜索框有内容 → 重置图标可见；手动清回初始态后自动消失
  const dirty = text.trim() !== '' || activeCount > 0;
  const runSearch = (): void => onSearch?.(text.trim());
  const reset = (): void => {
    setText('');
    onSearch?.('');
    selects.forEach((s) => s.onChange(''));
  };

  return (
    <div>
      <Flex gap={8} align="center" wrap>
        <Space.Compact style={{ width: 'min(560px, 100%)' }}>
          {selects.length > 0 ? (
            <Button
              icon={<FilterOutlined />}
              aria-expanded={open}
              onClick={() => setOpen(!open)}
              style={{ flex: 'none' }}
            >
              {activeCount > 0 ? `筛选 · ${activeCount}` : '筛选'}
              {open ? <UpOutlined style={{ fontSize: 10, marginLeft: 4 }} /> : <DownOutlined style={{ fontSize: 10, marginLeft: 4 }} />}
            </Button>
          ) : null}
          <Input
            allowClear
            placeholder={searchPlaceholder}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onPressEnter={runSearch}
            suffix={<SearchOutlined style={{ opacity: 0.4 }} />}
            style={{ flex: 1, minWidth: 0 }}
          />
          <Button type="primary" onClick={runSearch} style={{ flex: 'none' }}>搜索</Button>
        </Space.Compact>
        {/* 重置为独立控件：与合并控件分割（gap 间距），位于搜索按钮右侧 */}
        {dirty ? (
          <Button icon={<ReloadOutlined />} aria-label="重置" title="重置" onClick={reset} />
        ) : null}
        <div style={{ flex: 1 }} />
        {actions}
      </Flex>
      {open && selects.length > 0 ? (
        <Flex gap={8} align="center" wrap style={{ marginTop: 12 }}>
          {selects.map((s) => (
            <Select
              key={s.key}
              aria-label={s.label}
              style={{ minWidth: 132 }}
              value={s.value}
              options={[{ value: '', label: `全部${s.label}` }, ...s.options.map(([value, label]) => ({ value, label }))]}
              onChange={s.onChange}
            />
          ))}
        </Flex>
      ) : null}
    </div>
  );
}

/**
 * 列表框架：header（搜索/筛选/操作）钉在顶部；列表区独立滚动（空间不够时出滚动条）；
 * pagination 钉在底部。页面级默认填满可视内容区；卡片级传 height 约束内滚。
 */
export function ListShell({ header, children, pagination, height }: {
  header?: ReactNode;
  children: ReactNode;
  pagination: ReactNode;
  height?: number | string;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: height ?? 'calc(100vh - 128px)', overflow: 'hidden' }}>
      {header !== undefined ? <div style={{ flex: 'none', paddingBottom: 14 }}>{header}</div> : null}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden' }}>{children}</div>
      <div style={{ flex: 'none', paddingTop: 4 }}>{pagination}</div>
    </div>
  );
}

/** 简洁分页条：共 N 条 · 页码 · 每页条数（默认 20 可调），整体右对齐。 */
export function ListPagination({ total, offset, limit, onPage, onLimit }: {
  total: number;
  offset: number;
  limit: number;
  onPage(offset: number): void;
  onLimit(limit: number): void;
}) {
  return (
    <div style={{ padding: '10px 0 0', borderTop: '1px solid var(--ant-color-border-secondary, rgba(0,0,0,.06))' }}>
      <Flex align="center" gap={16} wrap>
        <span style={{ fontSize: 12, opacity: 0.6 }}>共 {total} 条</span>
        <div style={{ flex: 1 }} />
        <Pagination
          size="small"
          current={Math.floor(offset / limit) + 1}
          pageSize={limit}
          total={total}
          showSizeChanger={false}
          onChange={(page) => onPage((page - 1) * limit)}
        />
        <Select
          size="small"
          style={{ width: 104 }}
          value={limit}
          options={[10, 20, 50, 100].map((n) => ({ value: n, label: `${n} 条/页` }))}
          onChange={(value) => {
            onLimit(value);
            onPage(0);
          }}
        />
      </Flex>
    </div>
  );
}
