import './style.css';
import { Game } from './game';

// style.css 已注入完成，解除 index.html 中的无样式兜底（FOUC 防护）
document.documentElement.classList.add('styled');

const canvas = document.getElementById('game') as HTMLCanvasElement;
const startedAt = performance.now();
const game = new Game(canvas);

// 启动画面：至少展示 800ms 避免闪烁，之后渐隐并移除
const splash = document.getElementById('splash');
if (splash) {
  setTimeout(() => {
    splash.classList.add('splash-out');
    splash.addEventListener('transitionend', () => splash.remove(), { once: true });
  }, Math.max(0, 800 - (performance.now() - startedAt)));
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => game.destroy());
}
