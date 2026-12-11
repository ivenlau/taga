import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Badge, Breadcrumb, Input, Layout, Menu } from 'antd';
import {
  AppstoreOutlined, BookOutlined, BulbOutlined, DatabaseOutlined, DashboardOutlined,
  FolderOutlined, HistoryOutlined, InboxOutlined, SearchOutlined, SettingOutlined, ThunderboltOutlined,
} from '@ant-design/icons';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ThemePicker } from '../lib/theme';
import { OverlayProvider } from './overlays';

/* ---------- 侧栏计数 ---------- */

interface NavCounts {
  review: number;
  garden: number;
  setNavCounts(review: number, garden: number): void;
}

const NavCountsContext = createContext<NavCounts>({ review: 0, garden: 0, setNavCounts: () => undefined });

export function useNavCounts(): NavCounts {
  return useContext(NavCountsContext);
}

/* ---------- 路由 → 标题 / 面包屑 ---------- */

const PAGES: Record<string, { title: string; crumb: string[] }> = {
  overview: { title: '概览', crumb: ['brain', '总览'] },
  memories: { title: '记忆库', crumb: ['brain', '记忆库'] },
  review: { title: '审核队列', crumb: ['brain', '治理', '审核'] },
  candidates: { title: '知识候选', crumb: ['brain', '蒸馏与反思', '候选'] },
  garden: { title: '记忆花园', crumb: ['brain', '治理', '花园'] },
  search: { title: '搜索与召回调试', crumb: ['brain', '检索', '调试'] },
  context: { title: '上下文拓展包', crumb: ['brain', '会话', '上下文拓展包'] },
  audit: { title: '审计与时间线', crumb: ['brain', '审计'] },
  projects: { title: '项目与会话', crumb: ['brain', '项目'] },
  packs: { title: '知识包', crumb: ['brain', '知识包'] },
  system: { title: '系统与设置', crumb: ['brain', '系统'] },
};

function titleFor(pathname: string): { title: string; crumb: string[] } {
  const segments = pathname.split('/').filter(Boolean);
  const head = segments[0] ?? 'overview';
  if (head === 'memories' && segments[1] === 'new') return { title: '记忆编辑', crumb: ['brain', '记忆库', '新建'] };
  if (head === 'memories' && segments[1] !== undefined && segments[2] === 'edit') return { title: '记忆编辑', crumb: ['brain', '记忆库', segments[1], '编辑'] };
  if (head === 'memories' && segments[1] !== undefined) return { title: '记忆详情', crumb: ['brain', '记忆库', segments[1]] };
  return PAGES[head] ?? PAGES.overview!;
}

/* ---------- 导航 ---------- */

const NAV: readonly { readonly key: string; readonly to: string; readonly label: string; readonly icon: ReactNode }[] = [
  { key: 'overview', to: '/', label: '概览', icon: <DashboardOutlined /> },
  { key: 'memories', to: '/memories', label: '记忆库', icon: <DatabaseOutlined /> },
  { key: 'review', to: '/review', label: '审核队列', icon: <InboxOutlined /> },
  { key: 'candidates', to: '/candidates', label: '知识候选', icon: <ThunderboltOutlined /> },
  { key: 'garden', to: '/garden', label: '记忆花园', icon: <BulbOutlined /> },
  { key: 'search', to: '/search', label: '搜索调试', icon: <SearchOutlined /> },
  { key: 'context', to: '/context', label: '上下文拓展包', icon: <AppstoreOutlined /> },
  { key: 'audit', to: '/audit', label: '审计与时间线', icon: <HistoryOutlined /> },
  { key: 'projects', to: '/projects', label: '项目与会话', icon: <FolderOutlined /> },
  { key: 'packs', to: '/packs', label: '知识包', icon: <BookOutlined /> },
  { key: 'system', to: '/system', label: '系统与设置', icon: <SettingOutlined /> },
];

export function Shell() {
  const location = useLocation();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState<boolean>(() => localStorage.getItem('taga.sidebar') === 'collapsed');
  const [searchText, setSearchText] = useState('');
  const [counts, setCounts] = useState({ review: 0, garden: 0 });
  const { title, crumb } = titleFor(location.pathname);

  const setNavCounts = (review: number, garden: number): void => setCounts({ review, garden });

  const segments = location.pathname.split('/').filter(Boolean);
  const selectedKey = segments[0] ?? 'overview';

  return (
    <NavCountsContext.Provider value={{ review: counts.review, garden: counts.garden, setNavCounts }}>
      <OverlayProvider>
        {/* 固定视口外壳：侧栏与顶栏不随内容滚动，仅内容区内部滚动 */}
        <Layout style={{ height: '100vh', overflow: 'hidden' }}>
          <Layout.Sider
            collapsible
            collapsed={collapsed}
            onCollapse={(value) => {
              setCollapsed(value);
              localStorage.setItem('taga.sidebar', value ? 'collapsed' : 'expanded');
            }}
            width={224}
            breakpoint="lg"
            theme="light"
            style={{ height: '100vh', overflowY: 'auto' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '16px 16px 8px' }}>
              <div style={{ width: 30, height: 30, borderRadius: 8, background: 'var(--ant-color-primary, #5C5A56)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700 }}>▣</div>
              {!collapsed ? <span style={{ fontSize: 17, fontWeight: 700 }}>Taga</span> : null}
            </div>
            <Menu
              mode="inline"
              selectedKeys={[selectedKey]}
              items={NAV.map((item) => ({
                key: item.key,
                icon: item.icon,
                label: item.key === 'review'
                  ? <span>{item.label}{counts.review > 0 ? <Badge count={counts.review} size="small" style={{ marginLeft: 8 }} /> : null}</span>
                  : item.key === 'garden'
                    ? <span>{item.label}{counts.garden > 0 ? <Badge count={counts.garden} size="small" style={{ marginLeft: 8 }} /> : null}</span>
                    : item.label,
              }))}
              onClick={({ key }) => {
                const target = NAV.find((item) => item.key === key);
                if (target !== undefined) navigate(target.to);
              }}
            />
          </Layout.Sider>
          <Layout style={{ height: '100vh', minWidth: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <Layout.Header style={{ flex: 'none', display: 'flex', alignItems: 'center', gap: 16, padding: '0 28px', height: 72, lineHeight: 'normal', background: 'var(--ant-color-bg-container, #fff)', borderBottom: '1px solid var(--ant-color-border-secondary, rgba(0,0,0,.06))' }}>
              <div>
                <h1 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>{title}</h1>
                <Breadcrumb items={crumb.map((part) => ({ title: part }))} style={{ marginTop: 2, fontSize: 11 }} />
              </div>
              <div style={{ flex: 1 }} />
              <Input.Search
                placeholder="搜索记忆…"
                allowClear
                style={{ width: 320, maxWidth: '38vw' }}
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
                onSearch={(value) => {
                  const q = value.trim();
                  if (q !== '') navigate(`/search?q=${encodeURIComponent(q)}`);
                }}
              />
              <ThemePicker />
            </Layout.Header>
            {/* margin→padding：滚动容器全宽贴窗口右缘，滚动条出现在最右侧，内边距保持内容呼吸感 */}
            <Layout.Content style={{ flex: 1, minHeight: 0, minWidth: 0, overflowY: 'auto', overflowX: 'hidden', padding: 28 }}>
              <Outlet />
            </Layout.Content>
          </Layout>
        </Layout>
      </OverlayProvider>
    </NavCountsContext.Provider>
  );
}

export type { ReactNode };
