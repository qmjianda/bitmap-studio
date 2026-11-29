// 冒烟测试：首屏结构 + 基本编辑动作。
import { mount, reporter } from './harness.mjs';

const { q, qa, text, click, press, key, byText, sleep, consoleErrors } = await mount();
const { check, report } = reporter();

check('root 已挂载 .app', !!q('.app'));
check('顶栏存在', !!q('.topbar'));
check('左侧位图库', !!q('.sidebar'));
check('画布与网格', !!q('.canvas') && !!q('.grid-scroll'));
check('位图表头 32 列', qa('.bit-head').length === 32, `got ${qa('.bit-head').length}`);
check('网格行数 = 1 (当前 DW)', qa('.grid-row').length === 1, `got ${qa('.grid-row').length}`);
check('字段单元已渲染', qa('.field').length >= 6, `got ${qa('.field').length}`);
check('右侧检查器', !!q('.inspector'));
check('底部面板', !!q('.bp'));
check('状态栏', !!q('.statusbar'));
check('位图列表 2 项', qa('.tree-row.is-bitmap').length === 2, `got ${qa('.tree-row.is-bitmap').length}`);
check('文件夹 2 个', qa('.tree-row.is-group').length === 2, `got ${qa('.tree-row.is-group').length}`);
check('模板卡 ≥ 4', qa('.template-card').length >= 4, `got ${qa('.template-card').length}`);
check('文本含 UART_CTRL', text().includes('UART_CTRL'));
check('文本含 schema', text().includes('schema v4'));

check('位号首列为 31 (MSB)', (qa('.bit-head')[0]?.textContent ?? '') === '31', qa('.bit-head')[0]?.textContent ?? '');

// 选中字段 → 进入字段属性
await press(qa('.field')[0]);
const insp = q('.insp-body')?.textContent ?? '';
check('点击字段后进入字段属性', insp.includes('起始位') && insp.includes('位宽'), insp.slice(0, 24));

// 底部标签切换
const issuesTab = byText('.bp-tab', '检查');
await click(issuesTab);
check('检查标签可切换', !!q('.bp-body'));

// 删除 + 撤销提示
const base = qa('.field').length;
await key('Delete');
check('Delete 先要求确认', !!q('.modal') && (q('.modal-title')?.textContent ?? '').includes('删除'), (q('.modal-title')?.textContent ?? '').slice(0, 20));
await click(byText('.modal button', '删除'));
await sleep(60);
check('Delete 删除选中字段', qa('.field').length === base - 1, `${base} → ${qa('.field').length}`);
check('删除后有撤销提示', (q('.toast')?.textContent ?? '').includes('撤销'), (q('.toast')?.textContent ?? '').slice(0, 24));
await click(q('.toast-close'));
check('Toast 可关闭', !q('.toast'));

// 字段表选中 1 bit 字段 → 复制到腾出的位
await click(byText('.bp-tab', '字段表'));
const row = qa('.ftable tbody tr').find((tr) => (tr.textContent ?? '').includes('PARITY'));
await click(row);
check('字段表点击可选中字段', qa('.field.is-primary').length === 1, `got ${qa('.field.is-primary').length}`);
await key('d', { ctrlKey: true });
check('Ctrl+D 复制字段', qa('.field').length === base, `${base - 1} → ${qa('.field').length}`);
await key('z', { ctrlKey: true });
await key('z', { ctrlKey: true });
check('两次 Ctrl+Z 回到初始', qa('.field').length === base, `${qa('.field').length}`);

// 导出
await click(byText('.topbar-actions button', '导出'));
const box = q('.json-box');
check('导出对话框可打开', !!box);
let parsed = null;
try {
  parsed = JSON.parse(box?.textContent ?? '');
} catch {
  /* ignore */
}
check('导出 JSON 合法', !!parsed && parsed.schemaVersion === 4 && Array.isArray(parsed.groups) && Array.isArray(parsed.bitmaps));
await key('Escape');
check('Esc 关闭对话框', !q('.json-box'));

check('无 console.error', consoleErrors.length === 0, consoleErrors.slice(0, 2).join(' | '));

process.exit(report() ? 1 : 0);
