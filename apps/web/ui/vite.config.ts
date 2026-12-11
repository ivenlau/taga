import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const here = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));

// 产物直接落到 dist/apps/web/public——web 服务与 npm 包的静态根（见 server.ts publicDir()）。
// vite 开发服务器（pnpm web:ui:dev）自带历史路由回退，/api 代理到本机 taga web。
export default defineConfig({
  root: here('.'),
  plugins: [react()],
  resolve: {
    // @antv/component 未声明 tslib 依赖（pnpm 严格隔离下解析不到）；显式指到根依赖。
    alias: { tslib: fileURLToPath(import.meta.resolve('tslib')) },
  },
  build: {
    outDir: here('../../../dist/apps/web/public'),
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': process.env.TAGA_WEB_ORIGIN ?? 'http://127.0.0.1:7391',
    },
  },
});
