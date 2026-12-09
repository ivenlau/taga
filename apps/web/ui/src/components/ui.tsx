import type { ButtonHTMLAttributes, ReactNode } from 'react';

/** 主操作用 primary；危险操作用 danger 并配文字确认。按钮文字说明结果（writing.md）。 */
export function Button({
  variant = 'default',
  size = 'md',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'default' | 'primary' | 'danger' | 'ghost'; size?: 'sm' | 'md' }) {
  return <button type="button" className={`btn btn-${variant} btn-${size}`} {...props} />;
}

/** 状态徽章：圆点 + 文字双通道，不以颜色单独表意（color.md › Inclusive color）。 */
export function Badge({ tone = 'neutral', children }: { tone?: 'neutral' | 'ok' | 'warn' | 'danger' | 'info'; children: ReactNode }) {
  return (
    <span className={`badge badge-${tone}`}>
      <span className="badge-dot" aria-hidden="true" />
      {children}
    </span>
  );
}

export function Panel({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="panel">
      <header className="panel-head">
        <h2>{title}</h2>
        {actions !== undefined ? <div className="row">{actions}</div> : null}
      </header>
      <div className="panel-body">{children}</div>
    </section>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="empty-state">
      <p className="empty-title">{title}</p>
      {hint !== undefined ? <p className="muted">{hint}</p> : null}
    </div>
  );
}

/** 加载骨架：先给内容形状（loading.md），不用整页转圈。 */
export function SkeletonRows({ rows = 3 }: { rows?: number }) {
  return (
    <div className="skeleton-rows" aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="skeleton" style={{ height: 16, width: `${90 - index * 12}%` }} />
      ))}
    </div>
  );
}
