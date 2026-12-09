import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { bulletinApiPlugin } from './server/bulletin-plugin'

// 各页面从本地数据服务读取记录，入口位于 src/api/local-service.ts。
// desk / brief / announce / notice 等根目录多页是「现场简报 + 综合公告段落
// 复用权限」功能的独立入口；bulletinApiPlugin 提供同源 /api 公开响应与持久化。
const htmlEntries = {
  app: 'index.html',
  desk: 'desk.html',
  brief: 'brief.html',
  briefing: 'briefing.html',
  announce: 'announce.html',
  announcement: 'announcement.html',
  compose: 'compose.html',
  comprehensive: 'comprehensive.html',
  bulletinEdit: 'bulletin-edit.html',
  notice: 'notice.html',
  bulletin: 'bulletin.html',
  publicNotice: 'public-notice.html',
}

export default defineConfig({
  plugins: [vue(), bulletinApiPlugin()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    // 关掉自动打开页面：起服务时只打印地址，不拉起浏览器
    open: false,
    strictPort: false,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: false,
  },
  build: {
    outDir: 'dist',
    rollupOptions: { input: htmlEntries },
    sourcemap: process.env.INTERNAL_DEBUG === '1' ? 'hidden' : false,
  },
})
