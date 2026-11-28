export default async function (cdp) {
  const url = 'file:///D:/Project/bitfield-editor/dist/index.html';
  const out = {};

  await cdp.goto(url);
  await cdp.eval(`localStorage.clear()`);
  await cdp.goto(url);
  await cdp.sleep(700);

  const fields0 = await cdp.eval(`document.querySelectorAll('.field').length`);
  out.fields0 = fields0;

  // 1) 打开分享对话框，取链接
  const btn = await cdp.eval(`(() => { const b = [...document.querySelectorAll('.topbar-actions button')].find(x => x.textContent.trim() === '分享'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  out.shareButton = !!btn;
  await cdp.mouse('mousePressed', btn.x, btn.y);
  await cdp.mouse('mouseReleased', btn.x, btn.y);
  await cdp.sleep(500);
  const shareUrl = await cdp.eval(`document.querySelector('.json-box')?.value || ''`);
  out.urlLen = shareUrl.length;
  out.urlHead = shareUrl.slice(0, 60);
  await cdp.key('Escape');
  await cdp.sleep(200);

  // 2) 打开分享链接 → 只读
  await cdp.goto(shareUrl);
  await cdp.sleep(800);
  out.banner = await cdp.eval(`document.querySelector('.share-bar')?.innerText || ''`);
  out.readonlyFields = await cdp.eval(`document.querySelectorAll('.field').length`);

  // 尝试编辑：选中字段后 Delete
  const f = await cdp.eval(`(() => { const el = document.querySelector('.field'); const r = el.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
  await cdp.mouse('mousePressed', f.x, f.y);
  await cdp.mouse('mouseReleased', f.x, f.y);
  await cdp.sleep(200);
  await cdp.eval(`document.querySelector('.grid-scroll').focus()`);
  await cdp.key('Delete');
  await cdp.sleep(300);
  out.afterDelete = await cdp.eval(`document.querySelectorAll('.field').length`);
  out.toast = await cdp.eval(`document.querySelector('.toast')?.innerText || ''`);

  // 3) 接管文档
  const take = await cdp.eval(`(() => { const b = [...document.querySelectorAll('.share-bar button')].find(x => x.textContent.includes('接管')); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await cdp.mouse('mousePressed', take.x, take.y);
  await cdp.mouse('mouseReleased', take.x, take.y);
  await cdp.sleep(400);
  out.bannerGone = await cdp.eval(`!document.querySelector('.share-bar')`);
  out.hashCleared = await cdp.eval(`location.hash === ''`);

  await cdp.eval(`document.querySelector('.grid-scroll').focus()`);
  await cdp.key('Delete');
  await cdp.sleep(300);
  out.afterTakeoverDelete = await cdp.eval(`document.querySelectorAll('.field').length`);

  // 4) 调试位翻转
  await cdp.goto(url);
  await cdp.sleep(600);
  const bolt = await cdp.eval(`(() => { const b = document.querySelector('[title*="位翻转调试"]'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  out.bolt = !!bolt;
  await cdp.mouse('mousePressed', bolt.x, bolt.y);
  await cdp.mouse('mouseReleased', bolt.x, bolt.y);
  await cdp.sleep(300);
  out.debugClass = await cdp.eval(`!!document.querySelector('.grid-scroll.is-debug')`);
  const valBefore = await cdp.eval(`document.querySelector('.vb-input input')?.value || ''`);
  const cell = await cdp.eval(`(() => { const rc = document.querySelector('.row-cells').getBoundingClientRect(); const cw = document.querySelector('.bit-head').getBoundingClientRect().width; return { x: rc.x + cw * 0.5, y: rc.y + rc.height / 2 }; })()`);
  await cdp.mouse('mousePressed', cell.x, cell.y);
  await cdp.mouse('mouseReleased', cell.x, cell.y);
  await cdp.sleep(300);
  const valAfter = await cdp.eval(`document.querySelector('.vb-input input')?.value || ''`);
  out.valueBefore = valBefore;
  out.valueAfter = valAfter;
  out.fieldCountAfterClick = await cdp.eval(`document.querySelectorAll('.field').length`);
  // 切到值解码页签，位条只在那一页
  const tab = await cdp.eval(`(() => { const t = [...document.querySelectorAll('.bp-tab')].find(x => x.textContent.includes('值解码')); if (!t) return null; const r = t.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  if (tab) {
    await cdp.mouse('mousePressed', tab.x, tab.y);
    await cdp.mouse('mouseReleased', tab.x, tab.y);
    await cdp.sleep(300);
  }
  out.bitstrip = await cdp.eval(`document.querySelectorAll('.bit-chip').length`);

  // 位条点击
  const chip = await cdp.eval(`(() => { const c = [...document.querySelectorAll('.bit-chip')].find(x => x.title.includes('bit 0')); if (!c) return null; const r = c.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  if (chip) {
    await cdp.mouse('mousePressed', chip.x, chip.y);
    await cdp.mouse('mouseReleased', chip.x, chip.y);
    await cdp.sleep(250);
    out.valueAfterChip = await cdp.eval(`document.querySelector('.vb-input input')?.value || ''`);
  } else {
    out.valueAfterChip = 'no-chip';
  }

  await cdp.shot('D:/Project/bitfield-editor/docs/feature-check.png');
  console.log(JSON.stringify(out, null, 2));
  return out;
}
