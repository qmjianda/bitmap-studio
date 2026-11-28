// jsdom 测试底座：提供 DOM 全局 + 挂载打包产物 + 常用查询/事件工具。
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export async function mount() {
  const html = readFileSync(resolve(root, 'dist/index.html'), 'utf8');
  const code = html.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
  if (!code) throw new Error('dist/index.html 里没有内联脚本，先运行 bash scripts/build.sh');

  const tmp = resolve(root, 'dist/_test.mjs');
  writeFileSync(tmp, code, 'utf8');

  const dom = new JSDOM(html.replace(/<script type="module">[\s\S]*?<\/script>/, ''), {
    url: 'http://localhost/',
    pretendToBeVisual: true,
  });
  const { window } = dom;

  const g = globalThis;
  for (const k of [
    'window', 'document', 'navigator', 'location', 'history', 'localStorage', 'sessionStorage',
    'HTMLElement', 'HTMLIFrameElement', 'Element', 'Node', 'Event', 'CustomEvent', 'MouseEvent',
    'KeyboardEvent', 'MutationObserver', 'getComputedStyle', 'requestAnimationFrame',
    'cancelAnimationFrame', 'DOMParser', 'XMLSerializer', 'SVGElement', 'CSSStyleSheet', 'Blob',
  ]) {
    if (window[k] === undefined) continue;
    try {
      g[k] = window[k];
    } catch {
      Object.defineProperty(g, k, { value: window[k], configurable: true, writable: true });
    }
  }
  g.matchMedia ??= (q) => ({
    matches: false, media: q, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {},
    dispatchEvent: () => false,
  });
  window.matchMedia ??= g.matchMedia;
  g.IS_REACT_ACT_ENVIRONMENT = true;

  const consoleErrors = [];
  const origError = console.error;
  console.error = (...args) => {
    consoleErrors.push(args.map((a) => (a instanceof Error ? a.message : String(a))).join(' '));
    origError(...args);
  };

  await import(pathToFileURL(tmp).href + '?t=' + Date.now());
  const sleep = (ms = 100) => new Promise((r) => setTimeout(r, ms));
  await sleep(300);

  const doc = window.document;
  const q = (sel) => doc.querySelector(sel);
  const qa = (sel) => [...doc.querySelectorAll(sel)];
  const text = () => doc.body.textContent ?? '';

  const click = async (el, x = 10, y = 10) => {
    if (!el) return false;
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
    await sleep(80);
    return true;
  };
  const press = async (el, x = 10, y = 10) => {
    if (!el) return false;
    el.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, clientX: x, clientY: y }));
    el.dispatchEvent(new window.MouseEvent('pointerup', { bubbles: true, clientX: x, clientY: y }));
    await sleep(100);
    return true;
  };
  const key = async (k, opts = {}, target) => {
    const el = target ?? q('.grid-scroll') ?? doc.body;
    el.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...opts }));
    await sleep(90);
  };
  const byText = (sel, needle) => qa(sel).find((el) => (el.textContent ?? '').includes(needle));
  const button = (needle) => byText('button', needle);

  return { dom, window, doc, q, qa, text, click, press, key, byText, button, sleep, consoleErrors, root };
}

export function reporter() {
  const results = [];
  return {
    check(name, ok, extra = '') {
      results.push({ name, ok: !!ok, extra });
    },
    report(log = console.log) {
      let failed = 0;
      for (const r of results) {
        if (!r.ok) failed++;
        log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.extra ? '  — ' + r.extra : ''}`);
      }
      log(`\n${results.length - failed}/${results.length} passed`);
      return failed;
    },
  };
}
