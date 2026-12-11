import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { ConfigProvider, Dropdown, theme as antdTheme } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { DownOutlined } from '@ant-design/icons';
import { api } from './api';

export interface Theme {
  readonly id: string;
  readonly name: string;
  readonly mode: string;
  readonly colors: Readonly<Record<string, string>>;
}

interface ThemeState {
  readonly themes: readonly Theme[];
  readonly defaultTheme: string;
  readonly themeId: string;
  setThemeId(id: string): void;
}

const ThemeContext = createContext<ThemeState | null>(null);

/** 旧 8 主题的语义色 → antd design token（保留每套主题的色彩身份）。 */
function tokensFor(theme: Theme): Record<string, string | number> {
  const c = theme.colors;
  return {
    colorPrimary: c.accent ?? '#5C5A56',
    colorSuccess: c.ok ?? '#6FBEA4',
    colorWarning: c.warn ?? '#E8BC62',
    colorError: c.danger ?? '#DE7065',
    colorInfo: c.info ?? '#8FAFD8',
    colorBgBase: c.bg ?? '#F5F4F2',
    colorBgContainer: c.surface ?? '#FCFBFA',
    colorBgElevated: c.surfaceElevated ?? '#FFFFFF',
    colorFillTertiary: c.input ?? '#ECEBE8',
    colorBorder: c.border ?? '#DEDCD8',
    colorBorderSecondary: c.borderSoft ?? '#DEDCD8AA',
    colorText: c.text ?? '#3A3A38',
    colorTextSecondary: c.textMuted ?? '#87857F',
    colorTextTertiary: c.textFaint ?? '#AAA8A2',
    colorLink: c.accent ?? '#5C5A56',
    borderRadius: 8,
    fontFamily: '"Noto Sans SC", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif',
  };
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [themes, setThemes] = useState<readonly Theme[]>([]);
  const [defaultTheme, setDefaultTheme] = useState('forest');
  const [themeId, setThemeId] = useState(() => localStorage.getItem('taga.theme') ?? '');

  useEffect(() => {
    api.get<{ themes: Theme[]; default: string }>('/api/themes')
      .then((data) => {
        setThemes(data.themes);
        setDefaultTheme(data.default);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (themeId !== '') localStorage.setItem('taga.theme', themeId);
  }, [themeId]);

  const active = themes.find((t) => t.id === themeId) ?? themes.find((t) => t.id === defaultTheme);

  return (
    <ThemeContext.Provider value={{ themes, defaultTheme, themeId, setThemeId }}>
      <ConfigProvider
        locale={zhCN}
        {...(active === undefined ? {} : { theme: { algorithm: antdTheme.defaultAlgorithm, token: tokensFor(active) } })}
      >
        {children}
      </ConfigProvider>
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeState {
  const context = useContext(ThemeContext);
  if (context === null) throw new Error('useTheme outside ThemeProvider');
  return context;
}

export function ThemePicker() {
  const { themes, themeId, setThemeId } = useTheme();
  const active = themes.find((t) => t.id === themeId);
  return (
    <Dropdown
      trigger={['click']}
      menu={{
        items: themes.map((t) => ({
          key: t.id,
          label: (
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 12, height: 12, borderRadius: '50%', background: t.colors.accent, border: '1px solid rgba(0,0,0,.1)' }} />
              {t.name}
            </span>
          ),
        })),
        onClick: ({ key }) => setThemeId(key),
        selectedKeys: active === undefined ? [] : [active.id],
      }}
    >
      <span style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8, fontFamily: 'JetBrains Mono, Consolas, monospace', fontSize: 12 }}>
        <span style={{ width: 12, height: 12, borderRadius: '50%', background: active?.colors.accent ?? '#999', border: '1px solid rgba(0,0,0,.1)' }} />
        {active?.name ?? '主题'}
        <DownOutlined style={{ fontSize: 10 }} />
      </span>
    </Dropdown>
  );
}
