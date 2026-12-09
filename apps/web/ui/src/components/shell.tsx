import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import './shell.css';

interface NavItem {
  readonly to: string;
  readonly label: string;
  readonly icon: string;
  readonly match: (pathname: string) => boolean;
}

const NAV: readonly NavItem[] = [
  { to: '/', label: '总览', icon: '◫', match: (p) => p === '/' },
  { to: '/review', label: '审核队列', icon: '✓', match: (p) => p.startsWith('/review') },
  { to: '/memories', label: '记忆', icon: '▤', match: (p) => p.startsWith('/memories') },
  { to: '/search', label: '搜索', icon: '⌕', match: (p) => p.startsWith('/search') },
  { to: '/garden', label: '整理花园', icon: '✂', match: (p) => p.startsWith('/garden') },
  { to: '/candidates', label: '候选', icon: '◇', match: (p) => p.startsWith('/candidates') },
  { to: '/context', label: '上下文', icon: '¶', match: (p) => p.startsWith('/context') },
  { to: '/packs', label: '知识包', icon: '▦', match: (p) => p.startsWith('/packs') },
  { to: '/projects', label: '项目', icon: '⬡', match: (p) => p.startsWith('/projects') },
  { to: '/audit', label: '审计', icon: '⛓', match: (p) => p.startsWith('/audit') },
  { to: '/system', label: '系统', icon: '⚙', match: (p) => p.startsWith('/system') },
];

const TITLES: readonly (readonly [string, string])[] = [
  ['/', '总览'],
  ['/review', '审核队列'],
  ['/memories', '记忆'],
  ['/search', '搜索'],
  ['/garden', '整理花园'],
  ['/candidates', '候选'],
  ['/context', '上下文'],
  ['/packs', '知识包'],
  ['/projects', '项目'],
  ['/audit', '审计'],
  ['/system', '系统'],
];

type Appearance = 'auto' | 'light' | 'dark';

function applyAppearance(appearance: Appearance): void {
  if (appearance === 'auto') document.documentElement.removeAttribute('data-appearance');
  else document.documentElement.setAttribute('data-appearance', appearance);
}

export function Shell() {
  const location = useLocation();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState<boolean>(() => localStorage.getItem('taga.sidebar') === 'collapsed');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [appearance, setAppearance] = useState<Appearance>(() => (localStorage.getItem('taga.appearance') as Appearance | null) ?? 'auto');
  const [searchText, setSearchText] = useState('');

  useEffect(() => {
    applyAppearance(appearance);
    localStorage.setItem('taga.appearance', appearance);
  }, [appearance]);

  // 路由切换关闭移动端抽屉
  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  // 窗口变窄自动收起侧栏（sidebars.md › macOS：Mail 式随窗口收放）
  useEffect(() => {
    const media = window.matchMedia('(max-width: 1100px)');
    const onChange = (): void => setCollapsed(media.matches);
    onChange();
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  const toggleCollapsed = (): void => {
    setCollapsed((value) => {
      const next = !value;
      localStorage.setItem('taga.sidebar', next ? 'collapsed' : 'expanded');
      return next;
    });
  };

  const title = TITLES.find(([prefix]) => (prefix === '/' ? location.pathname === '/' : location.pathname.startsWith(prefix)))?.[1] ?? 'Taga';

  const runSearch = (): void => {
    const q = searchText.trim();
    if (q.length > 0) navigate(`/search?q=${encodeURIComponent(q)}`);
  };

  return (
    <div className={`shell${collapsed ? ' shell-collapsed' : ''}${drawerOpen ? ' shell-drawer-open' : ''}`}>
      <aside className="sidebar" aria-label="主导航">
        <div className="sidebar-brand">
          <span className="brand-mark" aria-hidden="true">▣</span>
          <span className="brand-name">Taga</span>
          <button type="button" className="sidebar-toggle" onClick={toggleCollapsed} aria-label={collapsed ? '展开侧栏' : '收起侧栏'}>
            {collapsed ? '»' : '«'}
          </button>
        </div>
        <nav className="sidebar-nav">
          {NAV.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.to === '/'} className="nav-item" aria-current={item.match(location.pathname) ? 'page' : undefined}>
              <span className="nav-icon" aria-hidden="true">{item.icon}</span>
              <span className="nav-label">{item.label}</span>
            </NavLink>
          ))}
        </nav>
      </aside>

      {drawerOpen ? <button type="button" className="drawer-backdrop" aria-label="关闭导航" onClick={() => setDrawerOpen(false)} /> : null}

      <div className="main">
        <header className="topbar">
          <button type="button" className="drawer-toggle" aria-label="打开导航" onClick={() => setDrawerOpen(true)}>☰</button>
          <h1 className="topbar-title">{title}</h1>
          <div className="spacer" />
          <form
            className="top-search"
            role="search"
            onSubmit={(event) => {
              event.preventDefault();
              runSearch();
            }}
          >
            <input
              type="search"
              placeholder="搜索记忆…"
              aria-label="搜索记忆"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
            />
          </form>
          <label className="appearance-picker">
            <span className="visually-hidden">外观</span>
            <select value={appearance} onChange={(event) => setAppearance(event.target.value as Appearance)}>
              <option value="auto">外观 · 跟随系统</option>
              <option value="light">外观 · 浅色</option>
              <option value="dark">外观 · 深色</option>
            </select>
          </label>
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
