// 一次性脚本：从应用导出示例 JSON，供 examples/json2h.py 做输入样例。
import { writeFileSync } from 'node:fs';
import { mount } from './harness.mjs';

const { click, byText, q, sleep } = await mount();

const btn = byText('.topbar-actions button', '导出');
if (!btn) {
  console.error('找不到导出按钮');
  process.exit(1);
}
await click(btn);
await sleep(200);
const box = q('.json-box');
const raw = box?.value ?? '';
if (!raw.trim().startsWith('{')) {
  console.error('未取到 JSON，长度', raw.length);
  process.exit(1);
}
writeFileSync('examples/sample-regs.json', raw + '\n', 'utf8');
console.log('wrote examples/sample-regs.json', raw.length, 'bytes');
