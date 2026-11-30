// 真实浏览器里验证 v4 文件夹 / 地址链 / 拖动 / 锁定 / 删除确认。
export default async (cdp) => {
  const out = [];
  const check = (name, ok, extra = '') => {
    out.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  — ${extra}` : ''}`);
    return ok;
  };
  const url = 'file:///D:/Project/bitfield-editor/dist/index.html';
  await cdp.goto(url);
  await cdp.eval(`localStorage.clear()`);
  await cdp.goto(url);

  const rows = () => cdp.eval(`[...document.querySelectorAll('.tree-row.is-group')].map(e=>e.innerText)`);
  const bitRows = () => cdp.eval(`[...document.querySelectorAll('.tree-row.is-bitmap')].map(e=>e.innerText)`);
  const box = (sel, i = 0) =>
    cdp.eval(`(() => { const el = document.querySelectorAll('${sel}')[${i}]; if(!el) return null; const r = el.getBoundingClientRect(); return {x: r.x + r.width/2, y: r.y + r.height/2}; })()`);
  const clickEl = async (sel, text) => {
    const p = await cdp.eval(`(() => { const el=[...document.querySelectorAll('${sel}')].find(e=>e.textContent.trim()===${JSON.stringify(text)}); if(!el) return null; el.scrollIntoView({block:'center'}); const r=el.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`);
    if (!p) return false;
    await cdp.mouse('mousePressed', p.x, p.y);
    await cdp.mouse('mouseReleased', p.x, p.y);
    await cdp.sleep(180);
    return true;
  };
  const clickPoint = async (p) => {
    if (!p) return;
    await cdp.mouse('mousePressed', p.x, p.y);
    await cdp.mouse('mouseReleased', p.x, p.y);
    await cdp.sleep(180);
  };

  /* 1. 文件夹与地址 */
  const g = await rows();
  check('两个文件夹', g.length === 2, JSON.stringify(g));
  check('文件夹显示基址', g[0].includes('0x40011000') && g[1].includes('0x40020000'), g.join(' | '));

  let b = await bitRows();
  check('位图显示算出来的地址', b[0].includes('0x40011000'), b[0].replace(/\n/g, ' '));

  /* 2. 选中文件夹 → 属性面板显示地址分配 */
  await clickPoint(await box('.tree-row.is-group', 1));
  const insp = await cdp.eval(`document.querySelector('.insp-body')?.innerText ?? ''`);
  check('文件夹属性显示地址分配', insp.includes('地址分配') && insp.includes('0x40020000'), insp.replace(/\n/g, ' / ').slice(0, 90));

  /* 3. 先给 GPIO 文件夹加一个位图，再在同组内拖动排序 */
  await cdp.eval(`(() => { const el=document.querySelectorAll('.tree-row.is-group')[1].querySelector('.tree-add'); el.click(); })()`);
  await cdp.sleep(200);
  const before = await bitRows();
  const src = await box('.tree-row.is-bitmap', 2);
  const dst = await box('.tree-row.is-bitmap', 1);
  if (src && dst) {
    await cdp.drag({ x: src.x, y: src.y }, { x: dst.x, y: dst.y - 9 }, 10);
    await cdp.sleep(300);
  }
  const after = await bitRows();
  check('拖动后顺序变化', JSON.stringify(before) !== JSON.stringify(after), after.map((s) => s.split('\n')[0]).join(','));
  const swapped = after[1].includes('0x40020000') && after[1].includes('NEW_REG');
  check('地址跟着顺序重排', swapped, after[1].split('\n')[0] + ' @ ' + (after[1].match(/0x[0-9A-F]{8}/) ?? [''])[0]);

  /* 4. 锁定地址 */
  await clickPoint(await box('.tree-row.is-bitmap', 1));
  await clickEl('.insp-body button', '锁定');
  const lockedText = await cdp.eval(`document.querySelector('.insp-body')?.innerText ?? ''`);
  const lockIcons = await cdp.eval(`document.querySelectorAll('.tree-lock').length`);
  check('锁定后状态改变', lockIcons >= 1 && lockedText.includes('锁定'), `lock=${lockIcons}`);

  /* 5. 删除要二次确认 */
  await clickEl('.insp-body button', '删除');
  const modal = await cdp.eval(`document.querySelector('.modal')?.innerText ?? ''`);
  check('删除弹出确认框', modal.includes('删除位图') && modal.includes('撤销'), modal.replace(/\n/g, ' / ').slice(0, 60));
  const n0 = (await bitRows()).length;
  await clickEl('.modal button', '取消');
  const n1 = (await bitRows()).length;
  check('取消后位图还在', n1 === n0, `${n0} → ${n1}`);
  await clickEl('.insp-body button', '删除');
  await clickEl('.modal button', '删除');
  const n2 = (await bitRows()).length;
  check('确认后位图被删', n2 === n0 - 1, `${n0} → ${n2}`);
  const toast = await cdp.eval(`document.querySelector('.toast')?.innerText ?? ''`);
  check('删除后提示可撤销', toast.includes('撤销'), toast.replace(/\n/g, ' '));

  /* 6. 折叠 / 展开 / 搜索 */
  const total0 = (await bitRows()).length;
  await cdp.eval(`document.querySelectorAll('.tree-twist')[0].click()`);
  await cdp.sleep(160);
  const collapsed = await cdp.eval(`document.querySelectorAll('.tree-row.is-bitmap').length`);
  check('折叠后子项隐藏', collapsed === total0 - 1, `${total0} → ${collapsed}`);
  await cdp.eval(`document.querySelectorAll('.tree-twist')[0].click()`);
  await cdp.sleep(160);
  const reopened = await cdp.eval(`document.querySelectorAll('.tree-row.is-bitmap').length`);
  check('展开后恢复', reopened === total0, `${collapsed} → ${reopened}`);

  const sp = await cdp.eval(`(() => { const el=document.querySelector('.side-search-input'); const r=el.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`);
  await cdp.mouse('mousePressed', sp.x, sp.y);
  await cdp.mouse('mouseReleased', sp.x, sp.y);
  await cdp.key('gpio');
  await cdp.sleep(200);
  const filtered = await cdp.eval(`({rows:[...document.querySelectorAll('.tree-row.is-bitmap')].map(e=>e.innerText), groups:document.querySelectorAll('.tree-row.is-group').length})`);
  check('搜索只留下匹配项', filtered.rows.length === 1 && filtered.groups === 1 && filtered.rows[0].includes('GPIO_CFG'), JSON.stringify(filtered));
  await cdp.eval(`document.querySelector('.side-search-clear')?.click()`);
  await cdp.sleep(200);
  const restored = await cdp.eval(`document.querySelectorAll('.tree-row.is-bitmap').length`);
  check('清空搜索后恢复', restored === total0, `${filtered.rows.length} → ${restored}`);

  /* 7. 悬停位框要压在字段之上 */
  const fp = await cdp.eval(`(() => { const el=[...document.querySelectorAll('.field')][0]; const r=el.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`);
  await cdp.mouse('mouseMoved', fp.x, fp.y);
  await cdp.sleep(160);
  const stack = await cdp.eval(`({h:+getComputedStyle(document.querySelector('.cell-hover')).zIndex, f:+getComputedStyle(document.querySelector('.field')).zIndex})`);
  check('位悬停框在字段之上', stack.h > stack.f, `hover=${stack.h} field=${stack.f}`);

  /* 8. 拖拽新建：向左、向右拖出的虚线框要和落点一致 */
  const geo = await cdp.eval(`(() => { localStorage.setItem('bitmapstudio.v4', JSON.stringify({app:'bitmap-studio',schemaVersion:4,activeId:'bmt',groups:[{id:'gt',name:'T',base:'0x50000000',items:['bmt']}],bitmaps:[{id:'bmt',name:'T',desc:'',base:null,bitsPerRow:32,rows:1,bitOrder:'msb',value:'0x0',fields:[]}]})); location.reload(); return 1; })()`);
  await cdp.sleep(900);
  const cells = await cdp.eval(`(() => { const rc=document.querySelector('.row-cells').getBoundingClientRect(); return {x:rc.x,y:rc.y,w:rc.width,h:rc.height}; })()`);
  const cellW = cells.w / 32;
  const midY = cells.y + cells.h / 2;
  const atCol = (c) => ({ x: cells.x + (c + 0.5) * cellW, y: midY });
  const dragCreate = async (from, to) => {
    const a = atCol(from);
    const b2 = atCol(to);
    await cdp.mouse('mouseMoved', a.x, a.y);
    await cdp.mouse('mousePressed', a.x, a.y);
    for (let i = 1; i <= 6; i++) {
      const x = a.x + ((b2.x - a.x) * i) / 6;
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: a.y, button: 'left', buttons: 1 });
      await cdp.sleep(30);
    }
    const ghost = await cdp.eval(`(() => { const el=document.querySelector('.drag-ghost'); return el ? {left:el.style.left, w:el.style.width, label:el.querySelector('.drag-ghost-label').textContent} : null; })()`);
    await cdp.mouse('mouseReleased', b2.x, b2.y);
    await cdp.sleep(220);
    const field = await cdp.eval(`(() => { const el=document.querySelector('.field'); return el ? {left:getComputedStyle(el).left, a:el.getAttribute('aria-label')} : null; })()`);
    return { ghost, field };
  };
  const rightGhostOk = (r) => r.ghost && r.field && r.ghost.left === r.field.left && r.ghost.label.startsWith(r.field.a.split('，').pop());
  const right = await dragCreate(3, 7); // MSB：bit 28 -> bit 24
  check('向右拖拽新建，虚线框对齐落点', rightGhostOk(right), JSON.stringify(right));
  const left = await dragCreate(7, 3);
  check('向左拖拽新建，虚线框对齐落点', rightGhostOk(left), JSON.stringify(left));

  /* 9. 文件夹行交互：只有双击/ F2 名称才重命名，按钮不触发 */
  await cdp.eval(`localStorage.clear()`);
  await cdp.goto(url);
  await cdp.sleep(500);

  const center = async (sel, nth = 0) =>
    cdp.eval(`(() => { const el = document.querySelectorAll(${JSON.stringify(sel)})[${nth}]; if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  const dblAt = async (p) => {
    const send = (type, clickCount, buttons) =>
      cdp.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount, buttons });
    await cdp.mouse('mouseMoved', p.x, p.y);
    await send('mousePressed', 1, 1);
    await send('mouseReleased', 1, 0);
    await cdp.sleep(35);
    await send('mousePressed', 2, 1);
    await send('mouseReleased', 2, 0);
    await cdp.sleep(250);
  };
  const inlineCount = () => cdp.eval(`document.querySelectorAll('.tree-main input').length`);

  await dblAt(await center('.tree-twist', 0));
  check('双击折叠箭头不会进入重命名', (await inlineCount()) === 0);
  await dblAt(await center('.tree-add', 0));
  check('双击「新建位图」不会进入重命名', (await inlineCount()) === 0, `bitmaps=${await cdp.eval(`document.querySelectorAll('.tree-children .tree-row.is-bitmap').length`)}`);
  await dblAt(await center('.tree-row.is-group .tree-main', 0));
  check('双击文件夹名进入重命名', (await inlineCount()) === 1);
  await cdp.key('Escape');
  await cdp.sleep(150);
  check('Esc 取消重命名', (await inlineCount()) === 0);

  const gRow = await center('.tree-row.is-group', 0);
  await cdp.mouse('mousePressed', gRow.x, gRow.y);
  await cdp.mouse('mouseReleased', gRow.x, gRow.y);
  await cdp.sleep(120);
  await cdp.key('F2');
  await cdp.sleep(200);
  check('选中文件夹后 F2 进入重命名', (await inlineCount()) === 1);
  await cdp.eval(`(() => { const i = document.querySelector('.tree-main input'); i.select(); })()`);
  await cdp.key('UART_A');
  await cdp.key('Enter');
  await cdp.sleep(250);
  check('重命名后名称更新', (await cdp.eval(`document.querySelector('.tree-row.is-group .tree-main').textContent.trim()`)) === 'UART_A');

  const moreBtn = await center('.tree-row.is-group .tree-more', 0);
  await cdp.mouse('mousePressed', moreBtn.x, moreBtn.y);
  await cdp.mouse('mouseReleased', moreBtn.x, moreBtn.y);
  await cdp.sleep(250);
  const rowMenu = await cdp.eval(`[...document.querySelectorAll('.menu .menu-item')].map((e) => e.textContent.trim())`);
  check('⋯ 菜单含重命名与删除', rowMenu.some((t) => t.includes('重命名')) && rowMenu.some((t) => t.includes('删除')), JSON.stringify(rowMenu));
  await cdp.key('Escape');
  await cdp.sleep(150);

  await cdp.mouse('mousePressed', gRow.x, gRow.y);
  await cdp.mouse('mouseReleased', gRow.x, gRow.y);
  await cdp.sleep(120);
  await cdp.key('ArrowDown');
  await cdp.sleep(200);
  check('↓ 键把选中移到第一个寄存器', (await cdp.eval(`document.activeElement.className`)).includes('is-bitmap'));

  /* 10. 属性面板的层级路径：点寄存器 / 点行标签都能回到寄存器属性 */
  const pressAt = async (p) => {
    await cdp.mouse('mouseMoved', p.x, p.y);
    await cdp.mouse('mousePressed', p.x, p.y);
    await cdp.mouse('mouseReleased', p.x, p.y);
    await cdp.sleep(180);
  };
  const bodyText = () => cdp.eval(`document.querySelector('.insp-body').textContent`);
  const crumbText = () => cdp.eval(`[...document.querySelectorAll('.crumbs .crumb')].map((e) => e.textContent.trim()).join(' › ')`);

  await pressAt(await center('.field', 1));
  check('点字段后右侧是字段属性', (await bodyText()).includes('起始位'), await crumbText());

  await pressAt(await center('.tree-row.is-bitmap.is-active', 0));
  check('点侧栏里的寄存器回到寄存器属性', (await bodyText()).includes('每行位数'), await crumbText());

  await pressAt(await center('.field', 1));
  check('再次选中字段', (await bodyText()).includes('起始位'));
  await pressAt(await center('.row-label', 0));
  check('点网格行标签回到寄存器属性', (await bodyText()).includes('每行位数'), await crumbText());

  await pressAt(await center('.field', 1));
  await pressAt(await center('.crumbs .crumb', 0));
  check('点路径里的文件夹显示文件夹属性', (await bodyText()).includes('地址分配'), await crumbText());

  await pressAt(await center('.crumbs .crumb', 1));
  check('点路径里的寄存器名称回到寄存器属性', (await bodyText()).includes('每行位数'), await crumbText());

  const crumbs = await cdp.eval(`[...document.querySelectorAll('.crumbs .crumb')].map((e) => e.textContent.trim())`);
  const firstGroup = await cdp.eval(`document.querySelector('.tree-row.is-group .tree-main').textContent.trim()`);
  check('路径显示 文件夹 › 寄存器', crumbs.length === 2 && crumbs[0] === firstGroup && crumbs[1] === 'UART_CTRL', JSON.stringify(crumbs));

  /* 截图用默认种子文档 */
  await cdp.eval(`localStorage.clear()`);
  await cdp.goto(url);
  await cdp.sleep(300);
  await cdp.shot('docs/tree-view.png');
  console.log(out.join('\n'));
  const failed = out.filter((l) => l.startsWith('FAIL')).length;
  console.log(`\n${out.length - failed}/${out.length} passed`);
  if (failed) process.exitCode = 1;
};
