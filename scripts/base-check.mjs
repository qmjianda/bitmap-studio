/* 基址推算：新建 / 复制 / 模板 / 冲突提示 / 手动推算（真实浏览器） */
export default async function (cdp) {
  const url = 'file:///D:/Project/bitfield-editor/dist/index.html';
  await cdp.goto(url + '?b=' + Date.now());
  await cdp.eval(`localStorage.clear()`);
  await cdp.goto(url + '?b=' + Date.now());

  const out = {};
  const baseInput = () => cdp.eval(`(() => { const i=document.querySelector('.base-row input'); return i ? i.value : null; })()`);
  const hint = () => cdp.eval(`(() => { const s=document.querySelectorAll('.insp-section .frow-hint'); return [...s].map(e=>e.textContent.trim()).join(' | '); })()`);
  const errText = () => cdp.eval(`(() => { const e=document.querySelector('.insp-section .frow-error'); return e ? e.textContent.trim() : ''; })()`);

  const clickText = async (sel, text) => {
    const pos = await cdp.eval(
      `(() => { const b=[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>x.textContent.trim()===${JSON.stringify(text)}); if(!b) return null; const r=b.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`,
    );
    if (!pos) return false;
    await cdp.mouse('mousePressed', pos.x, pos.y);
    await cdp.mouse('mouseReleased', pos.x, pos.y);
    await cdp.sleep(260);
    return true;
  };

  /* 画布上选中 UART_CTRL（初始化后应显示它的基址） */
  await cdp.eval(`(() => { const el=[...document.querySelectorAll('.side-item')].find(e=>e.textContent.includes('UART_CTRL')); el.click(); })()`);
  await cdp.sleep(300);
  out.uartBase = await baseInput();
  out.uartHint = await hint();

  /* 新建空白位图：地址应自动接在 GPIO_CFG 之后 */
  await cdp.eval(`document.querySelector('.side-head .iconbtn').click()`);
  await cdp.sleep(250);
  out.blankCreated = await clickText('.menu-item', '空白位图');
  await cdp.sleep(300);
  out.blankBase = await baseInput();
  out.blankHint = await hint();

  /* 复制 UART_CTRL：副本也要换地址 */
  const dupPos = await cdp.eval(`(() => { const el=[...document.querySelectorAll('.side-item')].find(e=>e.textContent.includes('UART_CTRL')); const r=el.getBoundingClientRect(); return {x:r.x+60,y:r.y+r.height/2}; })()`);
  await cdp.eval(
    `(() => { const el=[...document.querySelectorAll('.side-item')].find(e=>e.textContent.includes('UART_CTRL')); const r=el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:r.x+60,clientY:r.y+10})); })()`,
  );
  await cdp.sleep(250);
  out.dupMenu = await cdp.eval(`[...document.querySelectorAll('.menu-item')].map(e=>e.textContent.trim()).join('/')`);
  await cdp.eval(
    `(() => { const el=[...document.querySelectorAll('.menu-item')].find(e=>e.textContent.includes('复制位图')); if(el) el.click(); })()`,
  );
  await cdp.sleep(350);
  out.dupBase = await baseInput();
  void dupPos;

  /* 模板：GPIO_BLOCK 默认 0x40020000 已被占用，应顺延并提示 */
  await cdp.eval(`document.querySelector('.side-head .iconbtn').click()`);
  await cdp.sleep(250);
  await cdp.eval(
    `(() => { const el=[...document.querySelectorAll('.menu-item')].find(e=>e.textContent.includes('GPIO')); if(el) el.click(); })()`,
  );
  await cdp.sleep(350);
  out.tplBase = await baseInput();
  out.toast = await cdp.eval(`document.querySelector('.toast')?.textContent?.trim() ?? ''`);

  /* 手动改成冲突地址：应报重叠 */
  await cdp.eval(
    `(() => { const i=document.querySelector('.base-row input'); const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(i,'0x40011000'); i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})); i.blur(); })()`,
  );
  await cdp.sleep(350);
  out.clashBase = await baseInput();
  out.clashErr = await errText();

  /* 点「推算」应回到空闲地址 */
  out.autoClick = await clickText('.base-row button', '推算');
  out.autoBase = await baseInput();
  out.autoErr = await errText();

  console.log(JSON.stringify(out, null, 2));
  await cdp.shot('D:/Project/bitfield-editor/docs/base-infer.png');
}
