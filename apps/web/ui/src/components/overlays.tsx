import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { Button, Input, Modal, notification, Typography } from 'antd';
import { useNavigate } from 'react-router-dom';

const TOAST_ROUTES: Record<string, string> = { '去审核队列': '/review', '查看审计': '/audit', '查看规则': '/packs' };

interface ConfirmOptions {
  title: string;
  sub?: string;
  body?: string;
  impact?: string[];
  confirmLabel?: string;
  danger?: boolean;
  typed?: string | null;
}

interface ConfirmState extends ConfirmOptions {
  readonly resolve: (result: boolean) => void;
}

interface PreviewOptions {
  title: string;
  sub?: string;
  content?: ReactNode;
}

interface OverlayState {
  toast(kind: 'ok' | 'warn' | 'danger' | 'info', title: string, body: string, action?: string): void;
  confirmAction(options: ConfirmOptions): Promise<boolean>;
  previewModal(options: PreviewOptions): void;
  closePreview(): void;
}

const OverlayContext = createContext<OverlayState | null>(null);

const TOAST_TYPE = { ok: 'success', warn: 'warning', danger: 'error', info: 'info' } as const;

export function OverlayProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const [api, contextHolder] = notification.useNotification();
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [preview, setPreview] = useState<PreviewOptions | null>(null);

  const toast = useCallback((kind: 'ok' | 'warn' | 'danger' | 'info', title: string, body: string, action?: string): void => {
    const route = action !== undefined ? TOAST_ROUTES[action] : undefined;
    api[TOAST_TYPE[kind]]({
      message: title,
      description: body,
      duration: 6,
      ...(action !== undefined
        ? {
          btn: route !== undefined
            ? <Button size="small" onClick={() => { api.destroy(); navigate(route); }}>{action}</Button>
            : <span style={{ fontSize: 12 }}>{action}</span>,
        }
        : {}),
    });
  }, [api, navigate]);

  const confirmAction = useCallback((options: ConfirmOptions): Promise<boolean> =>
    new Promise((resolve) => setConfirm({ ...options, resolve })), []);

  const previewModal = useCallback((options: PreviewOptions): void => setPreview(options), []);
  const closePreview = useCallback((): void => setPreview(null), []);

  return (
    <OverlayContext.Provider value={{ toast, confirmAction, previewModal, closePreview }}>
      {contextHolder}
      {confirm !== null ? <ConfirmDialog state={confirm} onClose={(result) => { confirm.resolve(result); setConfirm(null); }} /> : null}
      {preview !== null ? <PreviewDialog state={preview} onClose={closePreview} /> : null}
      {children}
    </OverlayContext.Provider>
  );
}

export function useOverlay(): OverlayState {
  const context = useContext(OverlayContext);
  if (context === null) throw new Error('useOverlay outside OverlayProvider');
  return context;
}

function ConfirmDialog({ state, onClose }: { state: ConfirmState; onClose: (result: boolean) => void }) {
  const [typedValue, setTypedValue] = useState('');
  const typed = state.typed ?? null;
  const typedOk = typed === null || typedValue.trim() === typed;
  return (
    <Modal
      open
      title={state.title}
      onCancel={() => onClose(false)}
      onOk={() => onClose(true)}
      okText={state.confirmLabel ?? '确认'}
      cancelText="取消"
      okButtonProps={{ danger: state.danger === true, disabled: !typedOk }}
    >
      {state.sub !== undefined && state.sub !== '' ? <Typography.Text type="secondary" style={{ fontFamily: 'JetBrains Mono, Consolas, monospace', fontSize: 12 }}>{state.sub}</Typography.Text> : null}
      {state.body !== undefined && state.body !== '' ? <p style={{ marginTop: 8, color: 'var(--ant-color-text-secondary, #87857F)', lineHeight: 1.6, fontSize: 13 }}>{state.body}</p> : null}
      {(state.impact ?? []).length > 0 ? (
        <div style={{ marginTop: 12, padding: '12px 16px', borderRadius: 6, background: state.danger === true ? 'rgba(222,112,101,.12)' : 'rgba(92,90,86,.08)', display: 'flex', flexDirection: 'column', gap: 5, fontFamily: 'JetBrains Mono, Consolas, monospace', fontSize: 11 }}>
          {(state.impact ?? []).map((line) => <div key={line}><span style={{ color: '#DE7065' }}>—</span> {line}</div>)}
        </div>
      ) : null}
      {typed !== null ? (
        <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderRadius: 6, border: '1px solid #DE7065', background: 'rgba(222,112,101,.06)' }}>
          <span style={{ fontSize: 12 }}>输入 <b>{typed}</b> 以确认</span>
          <Input
            size="small"
            placeholder={typed}
            autoComplete="off"
            value={typedValue}
            onChange={(event) => setTypedValue(event.target.value)}
            style={{ flex: 1 }}
          />
          <span style={{ fontSize: 11, opacity: 0.6 }}>{typedValue.trim().length} / {typed.length}</span>
        </div>
      ) : null}
    </Modal>
  );
}

function PreviewDialog({ state, onClose }: { state: PreviewOptions; onClose: () => void }) {
  return (
    <Modal
      open
      title={state.title}
      onCancel={onClose}
      footer={<Button onClick={onClose}>关闭</Button>}
      width="80vw"
      styles={{ body: { maxHeight: '70vh', overflowY: 'auto' } }}
    >
      {state.sub !== undefined && state.sub !== '' ? <Typography.Text type="secondary" style={{ fontFamily: 'JetBrains Mono, Consolas, monospace', fontSize: 12 }}>{state.sub}</Typography.Text> : null}
      <div style={{ marginTop: 12 }}>{state.content}</div>
    </Modal>
  );
}
