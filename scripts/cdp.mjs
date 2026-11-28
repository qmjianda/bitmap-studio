// 极简 CDP 驱动：用已运行的 Edge/Chrome 调试端口做真实浏览器验证
// 用法：node scripts/cdp.mjs <script.mjs>
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const PORT = Number(process.env.CDP_PORT || 9222);

// [key, code, virtualKeyCode]
const NAMED_KEYS = {
  Escape: ['Escape', 'Escape', 27],
  Delete: ['Delete', 'Delete', 46],
  Backspace: ['Backspace', 'Backspace', 8],
  Tab: ['Tab', 'Tab', 9],
  Enter: ['Enter', 'Enter', 13],
  Space: [' ', 'Space', 32],
  ArrowLeft: ['ArrowLeft', 'ArrowLeft', 37],
  ArrowUp: ['ArrowUp', 'ArrowUp', 38],
  ArrowRight: ['ArrowRight', 'ArrowRight', 39],
  ArrowDown: ['ArrowDown', 'ArrowDown', 40],
  Home: ['Home', 'Home', 36],
  End: ['End', 'End', 35],
  PageUp: ['PageUp', 'PageUp', 33],
  PageDown: ['PageDown', 'PageDown', 34],
  F1: ['F1', 'F1', 112],
  F2: ['F2', 'F2', 113],
  F5: ['F5', 'F5', 116],
};

export async function connect() {
  const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
  const list = await res.json();
  const page = list.find((t) => t.type === 'page');
  if (!page) throw new Error('no page target');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, bad) => {
    ws.onopen = ok;
    ws.onerror = bad;
  });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const mid = ++id;
      pending.set(mid, { resolve, reject });
      ws.send(JSON.stringify({ id: mid, method, params }));
    });

  await send('Page.enable');
  await send('Runtime.enable');

  const api = {
    send,
    close: () => ws.close(),
    async goto(url) {
      await send('Page.navigate', { url });
      await api.waitFor('window.__bsReady === true || document.querySelector(".app")', 15000);
      await api.sleep(350);
    },
    async eval(expression) {
      const r = await send('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
        userGesture: true,
      });
      if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
      return r.result.value;
    },
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    async waitFor(expr, timeout = 8000) {
      const t0 = Date.now();
      while (Date.now() - t0 < timeout) {
        const ok = await api.eval(`(() => { try { return !!(${expr}); } catch (e) { return false; } })()`);
        if (ok) return true;
        await api.sleep(100);
      }
      throw new Error('timeout waiting: ' + expr);
    },
    async mouse(type, x, y, extra = {}) {
      await send('Input.dispatchMouseEvent', {
        type,
        x,
        y,
        button: 'left',
        buttons: type === 'mouseReleased' ? 0 : 1,
        clickCount: 1,
        pointerType: 'mouse',
        ...extra,
      });
    },
    async drag(from, to, steps = 12) {
      await api.mouse('mousePressed', from.x, from.y);
      for (let i = 1; i <= steps; i++) {
        await api.mouse('mouseMoved', from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
        await api.sleep(16);
      }
      await api.mouse('mouseReleased', to.x, to.y);
      await api.sleep(120);
    },
    async key(text, modifiers = 0) {
      const named = NAMED_KEYS[text];
      if (named) {
        const [key, code, vk] = named;
        const base = { key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers };
        if (text === 'Enter') base.text = '\r';
        await send('Input.dispatchKeyEvent', { type: 'keyDown', ...base });
        const up = { ...base };
        delete up.text;
        await send('Input.dispatchKeyEvent', { type: 'keyUp', ...up });
        return;
      }
      for (const ch of text) {
        const code = /[a-z]/i.test(ch)
          ? `Key${ch.toUpperCase()}`
          : /[0-9]/.test(ch)
            ? `Digit${ch}`
            : '';
        const p = { key: ch, code, windowsVirtualKeyCode: ch.toUpperCase().charCodeAt(0), modifiers };
        if (!modifiers) p.text = ch;
        await send('Input.dispatchKeyEvent', { type: 'keyDown', ...p });
        const up = { ...p };
        delete up.text;
        await send('Input.dispatchKeyEvent', { type: 'keyUp', ...up });
      }
    },
    async shot(path) {
      const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      const { writeFileSync } = await import('node:fs');
      writeFileSync(path, Buffer.from(r.data, 'base64'));
      return path;
    },
  };
  return api;
}

if (process.argv[2]) {
  const mod = await import(pathToFileURL(process.argv[2]).href);
  const api = await connect();
  try {
    await mod.default(api);
  } finally {
    api.close();
  }
}
void readFileSync;
