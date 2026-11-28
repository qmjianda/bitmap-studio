// 静态检查：CSS 类名覆盖率 + 图标名是否都存在。
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = 'src/ui';
const files = readdirSync(dir).filter((f) => f.endsWith('.tsx'));
const src = new Map(files.map((f) => [f, readFileSync(join(dir, f), 'utf8')]));

const clean = (t) => /^[a-z][a-z0-9-]*$/.test(t);
const used = new Set();
const dynamic = new Set();
for (const [, s] of src) {
  for (const m of s.matchAll(/className=(?:"([^"]*)"|'([^']*)'|\{`([^`]*)`\})/g)) {
    const raw = m[1] ?? m[2] ?? m[3] ?? '';
    for (const tok of raw.split(/\s+/)) {
      if (!tok) continue;
      if (tok.includes('${')) {
        for (const fixed of tok.split(/\$\{[^}]*\}/)) if (clean(fixed)) used.add(fixed);
        dynamic.add(tok);
      } else if (clean(tok)) used.add(tok);
    }
  }
}

const css = readFileSync('src/styles/app.css', 'utf8');
const defined = new Set([...css.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]));
const missing = [...used].filter((c) => !defined.has(c) && !c.startsWith('is-')).sort();

console.log(`类名：使用 ${used.size}，样式表定义 ${defined.size}`);
console.log(`缺少样式（静态）：${missing.length ? missing.join(', ') : '（无）'}`);
console.log(`动态拼接模板：${[...dynamic].join('  ') || '（无）'}`);

const prim = readFileSync('src/ui/primitives.tsx', 'utf8');
const block = prim.slice(prim.indexOf('const PATHS'), prim.indexOf('\nexport function Icon('));
const iconKeys = new Set([...block.matchAll(/^\s{2}([a-z][a-z-]*):/gm)].map((m) => m[1]));
const iconUse = new Set();
for (const [, s] of src) {
  for (const m of s.matchAll(/icon=\{?["']([a-z][a-z-]*)["']/g)) iconUse.add(m[1]);
  for (const m of s.matchAll(/icon:\s*["']([a-z][a-z-]*)["']/g)) iconUse.add(m[1]);
  for (const m of s.matchAll(/name=["']([a-z][a-z-]*)["']/g)) iconUse.add(m[1]);
}
const bad = [...iconUse].filter((k) => !iconKeys.has(k));
console.log(`图标：PATHS 定义 ${iconKeys.size} 个 → ${[...iconKeys].join(', ')}`);
console.log(`未定义但被引用：${bad.length ? bad.join(', ') : '（无）'}`);
