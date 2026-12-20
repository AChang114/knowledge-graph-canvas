import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    // 启动时先预转换入口依赖图，首屏不用等模块一个个按需编译
    warmup: {
      clientFiles: ['./src/main.tsx'],
    },
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
  },
})
