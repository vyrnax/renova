import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'node:path';

// Vite 构建配置：React + Tailwind v4，路径别名 @ -> src
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // PWA：装到 iPhone 主屏后像原生 App（全屏、有图标、离线可开壳）。
    // devOptions 故意关掉：开发时注册 Service Worker 会和刚修好的
    // "切页面不查库"问题叠成更难查的缓存玄学，只在生产构建生效。
    VitePWA({
      // autoUpdate：发布后用户下次打开自动接管新版本，不需要手动点"更新"。
      // 装修期间用户是反复打开同一个地址，prompt 式提示只会被忽略掉。
      registerType: 'autoUpdate',
      includeAssets: [
        'icons/app-icon.svg', 'icons/logo.svg',
        'icons/apple-touch-icon.png', 'icons/touch-icon-152x152.png', 'icons/touch-icon-167x167.png',
      ],
      manifest: {
        name: 'Renova · 装修进度管理',
        short_name: 'Renova',
        description: '装修进度、预算与采购清单，打开手机看清一切',
        lang: 'zh-CN',
        // 纯前端 + Supabase：数据永远在线，壳离线可开但需要网络取数
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#f7f6f4',
        theme_color: '#1c1917',
        // 矢量优先：SVG 在任意 DPI 都清晰，Chrome/Edge/Firefox 均支持；
        // PNG 必须同时保留 —— iOS 的 apple-touch-icon 不认 SVG，
        // Android 的 maskable 也要位图才不会被裁掉边缘。
        icons: [
          { src: 'icons/app-icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: 'icons/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // 配合 autoUpdate：新版本一装好就 skipWaiting 接管，并立刻控制现有页面
        skipWaiting: true,
        clientsClaim: true,
        // SPA 路由回落到 index.html。此前把 /auth/ 列进 denylist 是多余的：
        // Supabase 鉴权都在 *.supabase.co 跨域地址上，SW 拦不到本站路由；
        // /node_modules、/src 只存在于 dev server，而 SW 只在生产构建注册。
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/robots\.txt$/],
        globPatterns: ['**/*.{js,css,html,png,svg,ico,woff2}'],
        // 数据一律 NetworkOnly：装修台账最怕读到旧数据，缓存只给静态资源
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.hostname.endsWith('supabase.co'),
            handler: 'NetworkOnly',
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: { '@': path.resolve(__dirname, 'src') },
  },
});