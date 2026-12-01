// 左右面板宽度：存在、拖拽、键盘微调、双击恢复、持久化。
import { mount, reporter } from './harness.mjs';

const h = await mount();
const { check, report } = reporter();

const body = h.q('.app-body');
if (!body) throw new Error('没有 .app-body');
const widthVar = (side) => Number.parseFloat(body.style.getPropertyValue(`--${side}-w`).replace('px', ''));

const left = h.q('.resizer--left');
const right = h.q('.resizer--right');
check('左侧拖拽条存在', !!left);
check('右侧拖拽条存在', !!right);
check('拖拽条是可聚焦的分隔器', left?.getAttribute('role') === 'separator' && left?.tabIndex === 0);
check('初始宽度写入 CSS 变量', widthVar('library') > 0 && widthVar('inspector') > 0, `${widthVar('library')} / ${widthVar('inspector')}`);

const start = widthVar('library');
left.dispatchEvent(new h.window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: start, button: 0 }));
await h.sleep(40);
h.window.dispatchEvent(new h.window.MouseEvent('pointermove', { bubbles: true, clientX: start + 64 }));
await h.sleep(60);
const dragged = widthVar('library');
check('向左拖拽后位图库变宽', dragged > start, `${start} → ${dragged}`);
h.window.dispatchEvent(new h.window.MouseEvent('pointerup', { bubbles: true }));
await h.sleep(240);
const stored = JSON.parse(h.window.localStorage.getItem('bitmapstudio.panels.v1') || '{}');
check('拖拽结果持久化', Math.abs((stored.library ?? 0) - dragged) <= 1, JSON.stringify(stored));

left.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
await h.sleep(60);
check('方向键可微调宽度', widthVar('library') > dragged, `${dragged} → ${widthVar('library')}`);

left.dispatchEvent(new h.window.MouseEvent('dblclick', { bubbles: true }));
await h.sleep(60);
check('双击恢复默认宽度', Math.abs(widthVar('library') - 208) <= 1, String(widthVar('library')));

const startRight = widthVar('inspector');
right.dispatchEvent(new h.window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 1024 - startRight, button: 0 }));
await h.sleep(40);
h.window.dispatchEvent(new h.window.MouseEvent('pointermove', { bubbles: true, clientX: 1024 - startRight - 50 }));
await h.sleep(60);
check('向左拖拽后属性面板变宽', widthVar('inspector') > startRight, `${startRight} → ${widthVar('inspector')}`);
h.window.dispatchEvent(new h.window.MouseEvent('pointerup', { bubbles: true }));

report();
if (h.consoleErrors.length) {
  console.error('console errors:', h.consoleErrors);
  process.exitCode = 1;
}
