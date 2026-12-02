import { defineConfig } from 'vite';

// Windows 下 process.cwd() 返回的盘符可能是小写（d:/...），而 Rollup 生成的
// index.html 内联样式代理模块 id 使用大写盘符（D:/...），二者不一致会导致
// vite build 报 "No matching HTML proxy module found"。统一 root 的盘符大小写。
const root = process.cwd()
  .replace(/\\/g, '/')
  .replace(/^([a-z]):/, (_, drive: string) => `${drive.toUpperCase()}:`);

// 局域网访问：host 设为 true 监听 0.0.0.0，
// 同一 WiFi 下的设备可通过 http://<本机IP>:5173 访问（如 http://192.168.1.8:5173）
export default defineConfig({
  root,
  server: {
    host: true,
    port: 5173,
    strictPort: true,
  },
  preview: {
    host: true,
    port: 4173,
    strictPort: true,
  },
  build: {
    rollupOptions: {
      output: {
        // three.js 体积大且版本稳定，拆成独立 chunk 利用浏览器长期缓存
        manualChunks: { three: ['three'] },
      },
    },
  },
});
