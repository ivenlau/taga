import { useState, type ReactNode } from 'react';
import { Card, Table, Typography } from 'antd';
import { Column, Line, Pie } from '@ant-design/charts';
import type { ColumnsType } from 'antd/es/table';

/*
 * 图表配色（dataviz 参考色板，已过 validate_palette.js 六项校验）：
 * - 分类色固定顺序 blue→orange→aqua→yellow→magenta（不随图表数量循环/生成新色）
 * - 状态图用保留状态色 + 文字标签（颜色从不单独表意）
 * - 浅色 4 槽对比度 WARN 以「可见标签 + 表格视图」消解（每张卡均带图/表切换）
 */

/** 分类槽 1–5（light） */
export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac'] as const;
/** 状态色（fixed）+ 中性 */
export const STATUS = {
  good: '#0aac23',
  warning: '#fbb315',
  serious: '#f18a59',
  critical: '#dc3c3d',
  neutral: '#c2c2c2',
} as const;
/** 图表铬色（light） */
export const CHROME = {
  ink: '#191919',
  inkSecondary: '#666666',
  grid: '#e7e7e7',
  baseline: '#c2c2c2',
  surface: '#ffffff',
} as const;

const AXIS_STYLE = {
  labelFill: CHROME.inkSecondary,
  titleFill: CHROME.inkSecondary,
  lineStroke: CHROME.baseline,
} as const;

/** 图表卡：标题 + 「图表 / 表格」切换（表格视图是对比度消解与无障碍要求）。 */
export function ChartCard({ title, extra, children, columns, rows, height = 260 }: {
  title: string;
  extra?: ReactNode;
  children: ReactNode;
  columns: ColumnsType<Record<string, unknown>>;
  rows: Record<string, unknown>[];
  height?: number;
}) {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  return (
    <Card
      size="small"
      title={<span style={{ fontSize: 13 }}>{title}</span>}
      extra={(
        <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
          {extra}
          <Typography.Link style={{ fontSize: 11 }} onClick={() => setView(view === 'chart' ? 'table' : 'chart')}>
            {view === 'chart' ? '查看数据' : '查看图表'}
          </Typography.Link>
        </span>
      )}
    >
      {view === 'chart'
        ? <div style={{ height, overflow: 'hidden', minWidth: 0 }}>{children}</div>
        : <Table size="small" columns={columns} dataSource={rows} pagination={false} scroll={{ y: height, x: 'max-content' }} />}
    </Card>
  );
}

/** 🍩 类型分布：环形饼图，中心总数。名称+数量进图例与 tooltip（5 个分片按系列数上限规则用图例，避免外圈标签碰撞）。 */
export function TypeDonut({ data, total }: { data: { name: string; value: number }[]; total: number }) {
  const rows = data.map((row) => ({ ...row, name: `${row.name} ${row.value}` }));
  return (
    <Pie
      data={rows}
      angleField="value"
      colorField="name"
      color={data.map((_, index) => SERIES[index % SERIES.length]!)}
      innerRadius={0.62}
      radius={0.95}
      style={{ stroke: CHROME.surface, lineWidth: 2 }}
      legend={{ color: { position: 'right', itemLabelFill: CHROME.inkSecondary } }}
      tooltip={{ title: (d: { name: string }) => d.name }}
      annotations={[
        { type: 'text', style: { x: '50%', y: '50%', text: String(total), textAlign: 'center', fontSize: 24, fontWeight: 700, fill: CHROME.ink, dy: -6 } },
        { type: 'text', style: { x: '50%', y: '50%', text: '记忆总数', textAlign: 'center', fontSize: 11, fill: CHROME.inkSecondary, dy: 16 } },
      ]}
    />
  );
}

/** 📊 状态分布：柱状图，状态色 + 数值标签（颜色从不单独表意）。 */
export function StatusColumn({ data, colorOf }: { data: { name: string; value: number }[]; colorOf: (name: string) => string }) {
  return (
    <Column
      data={data}
      xField="name"
      yField="value"
      colorField="name"
      color={(d: { name: string }) => colorOf(d.name)}
      style={{ radius: [4, 4, 0, 0], stroke: CHROME.surface, lineWidth: 1 }}
      label={{ text: 'value', position: 'outside', fill: CHROME.ink, fontSize: 11 }}
      axis={{
        x: { ...AXIS_STYLE, labelAutoHide: true, title: false },
        y: { ...AXIS_STYLE, title: false, gridStroke: CHROME.grid, gridLineDash: [0] },
      }}
      legend={false}
      tooltip={{ title: (d: { name: string }) => d.name }}
    />
  );
}

/** 📈 折线图（1–2 系列）：2px 线、≥8px 数据点、十字准线 tooltip、图例。 */
export function TrendLine({ data, colors, height }: { data: { x: string; series: string; value: number }[]; colors: string[]; height?: number }) {
  return (
    <div style={{ height: height ?? '100%' }}>
      <Line
        data={data}
        xField="x"
        yField="value"
        colorField="series"
        color={colors}
        style={{ lineWidth: 2 }}
        point={{ size: 4, style: { fill: CHROME.surface, lineWidth: 2 } }}
        axis={{
          x: { ...AXIS_STYLE, title: false, labelAutoHide: true },
          y: { ...AXIS_STYLE, title: false, gridStroke: CHROME.grid, gridLineDash: [0] },
        }}
        legend={{ color: { position: 'top', itemLabelFill: CHROME.inkSecondary } }}
        tooltip={{ crosshairs: true, crosshairsStroke: CHROME.baseline }}
      />
    </div>
  );
}
