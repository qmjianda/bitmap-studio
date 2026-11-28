/* 解析对话框的真实浏览器回归（Edge/CDP） */
export default async function (cdp) {
  const url = 'file:///D:/Project/bitfield-editor/dist/index.html';
  await cdp.goto(url + '?p=' + Date.now());
  await cdp.eval(`localStorage.clear()`);
  await cdp.goto(url + '?p=' + Date.now());

  const out = {};
  const lsBefore = await cdp.eval(`localStorage.getItem('bitmapstudio.v3')`);
  const docValueBefore = await cdp.eval(`document.querySelector('.vb-input input').value`);

  const center = async (sel, text) =>
    cdp.eval(
      `(() => { const b=[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>x.textContent.trim()===${JSON.stringify(text)}); if(!b) return null; const r=b.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`,
    );
  const clickAt = async (pos) => {
    if (!pos) return false;
    await cdp.mouse('mousePressed', pos.x, pos.y);
    await cdp.mouse('mouseReleased', pos.x, pos.y);
    await cdp.sleep(220);
    return true;
  };

  const open = await center('.topbar-actions button', '解析');
  out.topbarButton = await clickAt(open);
  out.dialogOpen = await cdp.eval(`!!document.querySelector('.parse-input')`);

  const type = async (text) => {
    await cdp.eval(`(() => { const t=document.querySelector('.parse-input'); t.focus(); t.select(); })()`);
    await cdp.key('Backspace');
    await cdp.send('Input.insertText', { text });
    await cdp.sleep(200);
  };

  /* 单值 */
  await type('0x00100013');
  out.singleRows = await cdp.eval(`document.querySelectorAll('.parse-table tbody tr').length`);
  out.firstField = await cdp.eval(`document.querySelector('.parse-table tbody tr .cell-name-text')?.textContent ?? ''`);
  out.enableCell = await cdp.eval(
    `(() => { const tr=[...document.querySelectorAll('.parse-table tbody tr')].find(t=>t.innerText.startsWith('ENABLE')); return tr ? tr.innerText.replace(/\\s+/g,' ').trim() : ''; })()`,
  );
  out.modeEnum = await cdp.eval(`document.querySelector('.parse-table .enum-name')?.textContent ?? ''`);
  out.usage = await cdp.eval(`document.querySelector('.parse-usage')?.textContent ?? ''`);

  /* 只读：文档值未变 */
  out.docValueSame = (await cdp.eval(`document.querySelector('.vb-input input').value`)) === docValueBefore;
  out.lsSameWhileParsing = (await cdp.eval(`localStorage.getItem('bitmapstudio.v3')`)) === lsBefore;

  /* 寄存器名补全 */
  await type('UA');
  out.sugItems = await cdp.eval(`document.querySelectorAll('.parse-suggest-item').length`);
  out.sugFirst = await cdp.eval(`document.querySelector('.parse-suggest-name')?.textContent ?? ''`);
  await cdp.key('Enter');
  out.afterEnter = await cdp.eval(`document.querySelector('.parse-input').value`);
  out.sugGone = await cdp.eval(`!document.querySelector('.parse-suggest')`);
  await type('UART_CTRL = 0x');
  out.sugInsideValue = await cdp.eval(`!!document.querySelector('.parse-suggest')`);

  /* 裸数字：双读数与切换 */
  await type('100013');
  out.ambNote = await cdp.eval(`document.querySelector('.parse-note')?.textContent ?? ''`);
  out.ambHex = await cdp.eval(`document.querySelector('.parse-head-hex')?.textContent ?? ''`);
  const decBtn = await center('.segmented-item', '按 DEC');
  out.decSwitch = await clickAt(decBtn);
  out.ambHexDec = await cdp.eval(`document.querySelector('.parse-head-hex')?.textContent ?? ''`);

  /* 多行：按寄存器分组 + 列对齐 */
  await type('UART_CTRL = 0x00100013\nUART_CTRL = 0x00100017\nGPIO_CFG = 0x0000000F');
  out.groups = await cdp.eval(`document.querySelectorAll('.parse-group').length`);
  out.pivotRows = await cdp.eval(`document.querySelectorAll('.parse-pivot tbody tr').length`);
  out.alignedBaud = await cdp.eval(
    `(() => { const heads=[...document.querySelectorAll('.parse-group')][0].querySelectorAll('.parse-pivot thead th'); const idx=[...heads].findIndex(h=>h.textContent.trim()==='BAUD_DIV'); const tr=[...document.querySelectorAll('.parse-group')][0].querySelector('.parse-pivot tbody tr'); return {idx, cell: tr.children[idx]?.textContent?.trim() ?? ''}; })()`,
  );

  /* 寄存器名：大小写/空格宽容、未知名报错并给建议、未登记地址报错 */
  await type('  uart_ctrl   = 0x00100013');
  out.nameLoose = await cdp.eval(`document.querySelectorAll('.parse-table tbody tr').length`);
  out.basisSwitchOnUnknown = await cdp.eval(`!!document.querySelector('.parse-basis-switch')`);

  await type('UART_CTRLY = 0x00100013');
  out.missRows = await cdp.eval(`document.querySelectorAll('.parse-table tbody tr').length`);
  out.missText = await cdp.eval(`document.querySelector('.parse-errors li')?.innerText.replace(/\\s+/g,' ').trim() ?? ''`);

  await type('0x40012000 = 0x00000001');
  out.addrMiss = await cdp.eval(`document.querySelector('.parse-errors li')?.innerText.replace(/\\s+/g,' ').trim() ?? ''`);

  /* 错误行 + 越界 */
  await type('0x00100013\nzzz-qqq\n0x100000013');
  out.errorRows = await cdp.eval(`document.querySelectorAll('.parse-errors li').length`);
  out.warn = await cdp.eval(`document.querySelector('.parse-warn')?.textContent?.trim() ?? ''`);

  /* 写入画布：换一个值，确认真的落盘 */
  await type('0x00100017');
  const applyBtn = await center('.modal-foot button', '写入画布');
  out.applyButton = await clickAt(applyBtn);
  out.barAfterApply = await cdp.eval(`document.querySelector('.vb-input input').value`);
  out.dialogClosed = await cdp.eval(`!document.querySelector('.parse-input')`);
  await cdp.sleep(700);
  out.lsChanged = (await cdp.eval(`localStorage.getItem('bitmapstudio.v3')`)) !== lsBefore;

  /* 跨寄存器写入：GPIO_CFG 的值应切到该位图 */
  await clickAt(await center('.topbar-actions button', '解析'));
  await type('GPIO_CFG = 0x0000000A');
  await clickAt(await center('.modal-foot button', '写入画布'));
  await cdp.sleep(500);
  out.activeAfterCross = await cdp.eval(`document.querySelector('.doc-name')?.textContent ?? ''`);
  out.crossValue = await cdp.eval(`document.querySelector('.vb-input input').value`);

  console.log(JSON.stringify(out, null, 2));
}
