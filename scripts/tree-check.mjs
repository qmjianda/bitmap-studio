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

  await cdp.shot('docs/tree-view.png');
  console.log(out.join('\n'));
  const failed = out.filter((l) => l.startsWith('FAIL')).length;
  console.log(`\n${out.length - failed}/${out.length} passed`);
  if (failed) process.exitCode = 1;
};
