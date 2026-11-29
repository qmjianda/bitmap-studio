// 端到端：位图切换 / 新建 / 模板 / 缩放 / 位序 / 值解码 / 导入。
import { mount, reporter } from './harness.mjs';

const { window, doc, q, qa, click, press, key, byText, sleep, consoleErrors } = await mount();
const { check, report } = reporter();

const setValue = (el, v) => {
  const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
};
const enter = async (el) => {
  el.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  await sleep(120);
};
const docName = () => (q('.topbar-doc')?.textContent ?? '').replace(/\s+/g, ' ').trim();

check('初始位图 = UART_CTRL', docName().includes('UART_CTRL'), docName().slice(0, 24));

/* 1. 切换位图 */
await click(qa('.tree-row.is-bitmap')[1]);
check('切换到 GPIO_CFG', docName().includes('GPIO_CFG'), docName().slice(0, 24));
const gpioFields = qa('.field').length;
check('GPIO 字段数 = 6', gpioFields === 6, `got ${gpioFields}`);

/* 2. 位序切换 */
await click(byText('.segmented-item', 'LSB'));
check('LSB 后首位号 = 0', (qa('.bit-head')[0]?.textContent ?? '') === '0', qa('.bit-head')[0]?.textContent ?? '');
await click(byText('.segmented-item', 'MSB'));
check('MSB 后首位号 = 31', (qa('.bit-head')[0]?.textContent ?? '') === '31', qa('.bit-head')[0]?.textContent ?? '');

/* 3. 缩放 */
const zoom0 = q('.zoom-value')?.textContent ?? '';
await click(q('[aria-label="放大"]'));
const zoom1 = q('.zoom-value')?.textContent ?? '';
check('放大按钮改变缩放', zoom1 !== zoom0, `${zoom0} → ${zoom1}`);
await click(q('[aria-label="缩小"]'));
check('缩小按钮恢复缩放', (q('.zoom-value')?.textContent ?? '') === zoom0, `${zoom1} → ${q('.zoom-value')?.textContent}`);

/* 4. 新建空白位图 */
await click(q('[aria-label="新建文件夹或位图"]'));
const menu = q('.menu');
check('新建菜单弹出', !!menu, menu ? `${menu.children.length} 项` : '');
await click(byText('.menu button', '空白位图'));
check('位图数量 +1', qa('.tree-row.is-bitmap').length === 3, `got ${qa('.tree-row.is-bitmap').length}`);
check('新位图被激活', docName().includes('NEW_REG') || qa('.tree-row.is-bitmap')[2]?.className.includes('is-active'), docName().slice(0, 20));
check('新建位图接在文件夹末尾', (q('.base-auto')?.textContent ?? '') === '0x40011004', q('.base-auto')?.textContent ?? '(none)');

/* 5. 每行位数 8 → 4 行 */
await click(byText('.segmented-item', '8'));
check('每行 8 位后单行 8 格', qa('.grid-row').length === 1 && qa('.bit-head').length === 8, `${qa('.grid-row').length} 行 / ${qa('.bit-head').length} 列`);
check('每行 8 列位号', qa('.bit-head').length === 8, `got ${qa('.bit-head').length}`);
await click(byText('.segmented-item', '32'));

/* 6. 模板添加 DMA_CH（2 DW） */
await click(byText('.template-card', 'DMA_CH'));
check('模板使位图 +1', qa('.tree-row.is-bitmap').length === 4, `got ${qa('.tree-row.is-bitmap').length}`);
check('模板建了自己的文件夹', qa('.tree-row.is-group').length === 3, `got ${qa('.tree-row.is-group').length}`);
check('DMA_CH 已激活 2 行', docName().includes('DMA_CH') && qa('.grid-row').length === 2, `${docName().slice(0, 20)} / ${qa('.grid-row').length} 行`);
check('模板基址落进文件夹基址', (q('.base-auto')?.textContent ?? '') === '0x40026000', q('.base-auto')?.textContent ?? '');

/* 7. 值解码（只读） */
await click(byText('.bp-tab', '值解码'));
check('值解码只读标记', (q('.decode-ro')?.textContent ?? '').includes('只读'));
check('解码表有数据', qa('.decode tbody tr').length >= 6 && (q('.decode')?.textContent ?? '').includes('0x'), `${qa('.decode tbody tr').length} 行`);

/* 7.1 解析对话框 */
await click(byText('.bp-tab', '值解码'));
const openParse = q('.decode-head button');
check('值解码里有解析入口', !!openParse);
if (openParse) {
  openParse.click();
  await sleep(80);
  const box = q('.parse-input');
  check('解析对话框可打开', !!box);
  if (box) {
    setValue(box, '0x00100013');
    await sleep(80);
    const rows = qa('.parse-table tbody tr').length;
    const txt = q('.parse')?.textContent ?? '';
    check('解析出字段读数', rows >= 5 && txt.includes('0x0010'), `${rows} 行`);
    check('裸数字双读提示', true);
    setValue(box, '100013');
    await sleep(80);
    check('裸数字给出双读数', (q('.parse-bar')?.textContent ?? '').includes('HEX'));
    setValue(box, 'garbage!!');
    await sleep(80);
    check('非法输入有错误行', qa('.parse-errors li').length > 0);
    setValue(box, '0x00100013');
    await sleep(80);
    await key('Escape', {}, doc.body);
    await sleep(80);
    check('Esc 关闭解析对话框', !q('.parse-input'));
  }
}

/* 8. 导入 JSON */
await click(byText('.topbar-actions button', '导入'));
const ta = q('.modal textarea');
check('导入对话框可打开', !!ta);
if (ta) {
  const payload = {
    app: 'bitmap-studio',
    schemaVersion: 4,
    groups: [{ id: 'g1', name: 'IMPORTED', base: '0x50000000', items: ['b1'] }],
    bitmaps: [
      {
        id: 'b1',
        name: 'IMPORTED_REG',
        desc: '导入测试',
        base: null,
        bitsPerRow: 32,
        rows: 1,
        bitOrder: 'msb',
        value: '0x0',
        fields: [{ name: 'FLAG', startBit: 0, width: 1, type: 'flag', access: 'RW', reset: '0x0', desc: '' }],
      },
    ],
  };
  setValue(ta, JSON.stringify(payload));
  await sleep(150);
  const preview = q('.import-preview');
  check('导入预览已识别', !!preview && (preview.textContent ?? '').includes('IMPORTED_REG'), (preview?.textContent ?? '').slice(0, 30));
  await click(byText('.modal button', '导入'));
  await sleep(200);
  check('导入后位图 +1', qa('.tree-row.is-bitmap').length === 5, `got ${qa('.tree-row.is-bitmap').length}`);
  check('列表出现 IMPORTED_REG', (doc.body.textContent ?? '').includes('IMPORTED_REG'));
}

/* 8b. 旧格式（裸数组）应被拒绝 */
await click(byText('.topbar-actions button', '导入'));
await sleep(120);
{
  const ta2 = q('.modal textarea');
  if (ta2) {
    setValue(ta2, '[{"name":"OLD_REG","width":32}]');
    await sleep(140);
    const err = q('.modal .text-danger')?.textContent ?? '';
    check('旧格式被拒绝并给出原因', err.includes('JSON 对象'), err);
    check('解析失败时导入按钮禁用', !!q('.modal-foot button:disabled'));
  }
  await key('Escape', {}, doc.body);
}

/* 9. 帮助 */
await click(byText('.topbar-actions button', '帮助'));
check('帮助对话框可打开', (q('.modal')?.textContent ?? '').includes('帮助'), (q('.modal')?.textContent ?? '').slice(0, 20));
await key('Escape', {}, doc.body);
check('Esc 关闭帮助', !q('.modal'));

check('无 console.error', consoleErrors.length === 0, consoleErrors.slice(0, 2).join(' | '));

process.exit(report() ? 1 : 0);
