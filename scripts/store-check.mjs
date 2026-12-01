// 定义商店的 jsdom 回归：目录加载、卡片、安装、错误态。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { mount, reporter } from './harness.mjs';

const h = await mount();
const r = reporter();

const jsonResponse = (text) => {
  const bytes = new TextEncoder().encode(text);
  return {
    ok: true,
    status: 200,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  };
};
const notFound = () => ({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) });

const catalogText = readFileSync(resolve(h.root, 'public/store/catalog.json'), 'utf8');
const packText = readFileSync(resolve(h.root, 'public/store/packs/nvme-1.4-ch4.json'), 'utf8');
let fetchLog = [];

globalThis.fetch = async (url) => {
  const href = String(url);
  fetchLog.push(href);
  if (href === 'http://localhost/store/catalog.json') return jsonResponse(catalogText);
  if (href.includes('/packs/')) return jsonResponse(packText);
  return notFound();
};

try {
  h.window.localStorage.clear();

  await h.click(h.button('商店'));
  await h.sleep(900);

  r.check('目录卡片出现', h.qa('.store-card').length === 1, `${h.qa('.store-card').length} 张`);
  r.check('卡片含 NVMe', h.text().includes('NVMe 1.4'), h.q('.store-name')?.textContent ?? '');
  r.check('目录请求了 catalog.json', fetchLog.some((u) => u.endsWith('/store/catalog.json')));

  const before = h.qa('.tree-row[data-bid]').length;
  await h.click(h.q('.store-card button'));
  await h.sleep(900);
  r.check('安装后出现已安装标记', h.text().includes('已安装 12'), h.q('.store-card .badge')?.textContent ?? '');
  r.check('安装请求了 pack', fetchLog.some((u) => u.includes('/packs/nvme-1.4-ch4.json')));

  await h.click(h.byText('.modal-foot button', '关闭'));
  await h.sleep(300);
  const after = h.qa('.tree-row[data-bid]').length;
  r.check('位图数量 +12', after === before + 12, `${before} → ${after}`);
  r.check('树里出现 NVME_SQE', h.text().includes('NVME_SQE'));
  r.check('树里出现 NVME_CQE', h.text().includes('NVME_CQE'));

  // 打开 64 位 SQE：8 行 × 64 列，MPTR 是单个 64 位字段。
  const sqeRow = [...h.qa('.tree-row[data-bid]')].find((el) => el.textContent.includes('NVME_SQE'));
  await h.click(sqeRow);
  await h.sleep(500);
  r.check('SQE 64 列', h.qa('.grid-head .bit-head').length === 64, `${h.qa('.grid-head .bit-head').length} 列`);
  r.check('SQE 8 行', h.qa('.grid-row').length === 8, `${h.qa('.grid-row').length} 行`);
  const mptr = h.q('.field[aria-label*="MPTR"]');
  r.check('MPTR 是 64 位字段', !!mptr && /bit 191:128/.test(mptr.getAttribute('aria-label') ?? ''), mptr?.getAttribute('aria-label') ?? '未找到');

  // 错误态
  await h.click(h.button('商店'));
  await h.sleep(700);
  const input = h.q('.store-url-row input');
  const setter = Object.getOwnPropertyDescriptor(h.window.HTMLInputElement.prototype, 'value').set;
  setter.call(input, 'http://localhost/nope/catalog.json');
  input.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  await h.click(h.byText('.store-url-row button', '连接'));
  await h.sleep(500);
  r.check('404 显示错误卡片', !!h.q('.store-alert'), h.q('.store-alert')?.textContent ?? '');

  r.check('无 JS 异常', h.consoleErrors.every((line) => !/TypeError|ReferenceError/.test(line)));
} catch (err) {
  r.check('脚本执行完成', false, String(err));
} finally {
  const failed = r.report();
  if (failed) process.exit(1);
}
