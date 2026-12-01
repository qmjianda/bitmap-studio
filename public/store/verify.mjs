#!/usr/bin/env node
/**
 * 零依赖校验：catalog.json 与它引用的定义包。
 *
 *   node public/store/verify.mjs
 *   node public/store/verify.mjs ./public/store
 *
 * 校验内容：
 *   - catalog 结构、必填字段、id 唯一、sha256 格式
 *   - pack 文件存在、字节数、sha256
 *   - pack 是合法 schema v5 文档（app / schemaVersion / bitmaps）
 *   - 每张位图的 rows/bitsPerRow、字段越界、字段重叠、字段跨行
 *   - 文件夹引用、activeId、位图 id 唯一
 *   - 枚举值是否放得下字段宽度
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(process.argv[2] ?? HERE);
const catalogPath = join(ROOT, 'catalog.json');
const errors = [];
const warnings = [];

const fail = (msg) => errors.push(msg);
const warn = (msg) => warnings.push(msg);
const isInt = (v) => Number.isInteger(v);
const isHttp = (s) => /^https?:\/\//i.test(s);

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function checkField(bitmap, field, index) {
  const where = `${bitmap.name || bitmap.id} 字段 #${index + 1}（${field?.name ?? '未命名'}）`;
  if (!field || typeof field !== 'object') return fail(`${where} 不是对象`);
  if (typeof field.name !== 'string' || !field.name.trim()) fail(`${where} 缺少 name`);
  if (!isInt(field.startBit) || field.startBit < 0) fail(`${where} startBit 必须是非负整数`);
  if (!isInt(field.width) || field.width <= 0) fail(`${where} width 必须是正整数`);
  if (!isInt(field.startBit) || !isInt(field.width)) return;

  const end = field.startBit + field.width;
  const total = bitmap.bitsPerRow * bitmap.rows;
  if (end > total) fail(`${where} 超出位图范围（${end} > ${total}）`);

  // 与软件 validate 一致：字段不能跨行（行宽由 bitsPerRow 决定）。
  if (Math.floor(field.startBit / bitmap.bitsPerRow) !== Math.floor((end - 1) / bitmap.bitsPerRow)) {
    fail(`${where} 跨越 ${bitmap.bitsPerRow} 位行边界（${field.startBit}..${end - 1}）`);
  }

  const enums = typeof field.enums === 'string' ? field.enums : '';
  for (const line of enums.split(/\r?\n/)) {
    const text = line.trim();
    if (!text || text.startsWith('#') || text.startsWith('//')) continue;
    const m = text.match(/^([^=]+?)\s*=\s*(0x[0-9a-f]+|\d+)$/i);
    if (!m) {
      warn(`${where} 枚举行无法解析：${text}`);
      continue;
    }
    const value = BigInt(m[2]);
    if (value >= 1n << BigInt(field.width)) {
      fail(`${where} 枚举 ${m[1].trim()}=${m[2]} 放不进 ${field.width} bit`);
    }
  }
}

function checkBitmap(bitmap, index) {
  const where = `位图 #${index + 1}（${bitmap?.name ?? '未命名'}）`;
  if (!bitmap || typeof bitmap !== 'object') return fail(`${where} 不是对象`);
  if (typeof bitmap.id !== 'string' || !bitmap.id) fail(`${where} 缺少 id`);
  if (typeof bitmap.name !== 'string' || !bitmap.name.trim()) fail(`${where} 缺少 name`);
  if (![8, 16, 32, 64].includes(bitmap.bitsPerRow)) {
    fail(`${where} bitsPerRow 必须是 8/16/32/64`);
  }
  if (!isInt(bitmap.rows) || bitmap.rows < 1 || bitmap.rows > 16) {
    fail(`${where} rows 必须是 1..16 的整数`);
  }
  if (!Array.isArray(bitmap.fields)) fail(`${where} fields 必须是数组`);
  if (!Array.isArray(bitmap.fields)) return;

  const total = bitmap.bitsPerRow * bitmap.rows;
  const ranges = [];
  bitmap.fields.forEach((field, i) => {
    checkField(bitmap, field, i);
    if (isInt(field.startBit) && isInt(field.width) && field.width > 0) {
      ranges.push({ start: field.startBit, end: field.startBit + field.width, name: field.name });
    }
  });

  ranges.sort((a, b) => a.start - b.start);
  for (let i = 1; i < ranges.length; i += 1) {
    if (ranges[i].start < ranges[i - 1].end) {
      fail(
        `${where} 字段重叠：${ranges[i - 1].name}(${ranges[i - 1].start}..${ranges[i - 1].end - 1}) ` +
          `与 ${ranges[i].name}(${ranges[i].start}..${ranges[i].end - 1})`,
      );
    }
  }

  if (bitmap.value != null && typeof bitmap.value === 'string') {
    try {
      const v = BigInt(bitmap.value);
      if (v < 0n || v >= 1n << BigInt(total)) fail(`${where} 默认值超出 ${total} bit`);
    } catch {
      fail(`${where} value 不是合法整数：${bitmap.value}`);
    }
  }
}

function checkDoc(doc, entry) {
  if (!doc || typeof doc !== 'object') return fail(`${entry.id}: pack 不是 JSON 对象`);
  if (doc.app !== 'bitmap-studio') fail(`${entry.id}: app 必须是 bitmap-studio`);
  if (doc.schemaVersion !== 5) fail(`${entry.id}: schemaVersion 必须是 5`);
  if (!Array.isArray(doc.bitmaps) || doc.bitmaps.length === 0) {
    return fail(`${entry.id}: bitmaps 不能为空`);
  }

  const ids = new Set();
  doc.bitmaps.forEach((bitmap, i) => {
    if (bitmap && typeof bitmap.id === 'string') {
      if (ids.has(bitmap.id)) fail(`${entry.id}: 位图 id 重复：${bitmap.id}`);
      ids.add(bitmap.id);
    }
    checkBitmap(bitmap, i);
  });

  const groups = Array.isArray(doc.groups) ? doc.groups : [];
  const inGroup = new Set();
  groups.forEach((group, i) => {
    if (!group || typeof group !== 'object') return fail(`${entry.id}: 文件夹 #${i + 1} 不是对象`);
    if (!Array.isArray(group.items)) return fail(`${entry.id}: 文件夹 ${group.name ?? i} 缺少 items`);
    group.items.forEach((id) => {
      if (!ids.has(id)) fail(`${entry.id}: 文件夹 ${group.name ?? i} 引用了不存在的位图 ${id}`);
      if (inGroup.has(id)) fail(`${entry.id}: 位图 ${id} 出现在多个文件夹`);
      inGroup.add(id);
    });
  });
  ids.forEach((id) => {
    if (!inGroup.has(id)) warn(`${entry.id}: 位图 ${id} 不在任何文件夹中`);
  });

  if (typeof doc.activeId !== 'string' || !ids.has(doc.activeId)) {
    fail(`${entry.id}: activeId 无效（${doc.activeId}）`);
  }

  const meta = doc.pack;
  if (!meta || typeof meta !== 'object') {
    warn(`${entry.id}: 缺少 pack 元数据（不影响安装）`);
  } else {
    if (meta.id && meta.id !== entry.id) fail(`${entry.id}: pack.id=${meta.id} 与目录不一致`);
    if (meta.version && meta.version !== entry.version) {
      fail(`${entry.id}: pack.version=${meta.version} 与目录 ${entry.version} 不一致`);
    }
  }

  if (entry.bitmapCount != null && entry.bitmapCount !== doc.bitmaps.length) {
    fail(`${entry.id}: bitmapCount=${entry.bitmapCount}，实际 ${doc.bitmaps.length}`);
  }
  return doc;
}

function main() {
  if (!existsSync(catalogPath)) {
    console.error(`FAIL 找不到 ${catalogPath}`);
    process.exit(1);
  }

  let catalog;
  try {
    catalog = JSON.parse(readFileSync(catalogPath, 'utf8'));
  } catch (e) {
    console.error(`FAIL catalog.json 不是合法 JSON：${e.message}`);
    process.exit(1);
  }

  if (catalog.schema !== 'bitmap-store/1') fail('catalog.schema 必须是 bitmap-store/1');
  if (typeof catalog.name !== 'string' || !catalog.name.trim()) fail('catalog.name 不能为空');
  if (!Array.isArray(catalog.packs) || catalog.packs.length === 0) fail('catalog.packs 不能为空');
  if (Array.isArray(catalog.packs) && catalog.packs.length > 200) fail('catalog.packs 超过 200 个');

  const seen = new Set();
  const rows = [];

  for (const [i, entry] of (Array.isArray(catalog.packs) ? catalog.packs : []).entries()) {
    const where = `packs[${i}]`;
    if (!entry || typeof entry !== 'object') {
      fail(`${where} 不是对象`);
      continue;
    }
    for (const key of ['id', 'name', 'version', 'file']) {
      if (typeof entry[key] !== 'string' || !entry[key].trim()) fail(`${where}.${key} 不能为空`);
    }
    if (entry.id) {
      if (seen.has(entry.id)) fail(`${where}.id 重复：${entry.id}`);
      seen.add(entry.id);
    }
    if (entry.sha256 && !/^[a-f0-9]{64}$/i.test(entry.sha256)) {
      fail(`${where}.sha256 必须是 64 位十六进制`);
    }
    if (entry.tags && (!Array.isArray(entry.tags) || entry.tags.length > 12)) {
      fail(`${where}.tags 最多 12 个`);
    }
    if (entry.file && /^\.\.?([/\\]|$)/.test(entry.file)) {
      fail(`${where}.file 不允许以 .. 开头`);
    }
    if (!entry.file) continue;

    if (isHttp(entry.file)) {
      warn(`${entry.id}: 外部 pack（${entry.file}），本脚本跳过文件校验`);
      continue;
    }

    const packPath = resolve(ROOT, entry.file);
    const rel = relative(ROOT, packPath);
    if (rel.startsWith('..') || isAbsolute(rel)) {
      fail(`${entry.id}: pack 路径越出商店目录：${entry.file}`);
      continue;
    }
    if (!existsSync(packPath)) {
      fail(`${entry.id}: 找不到 pack 文件 ${entry.file}`);
      continue;
    }

    const buf = readFileSync(packPath);
    if (entry.size != null && entry.size !== buf.length) {
      fail(`${entry.id}: size=${entry.size}，实际 ${buf.length}`);
    }
    if (entry.sha256 && sha256(buf) !== entry.sha256.toLowerCase()) {
      fail(`${entry.id}: sha256 不匹配（实际 ${sha256(buf)}）`);
    }

    let doc;
    try {
      doc = JSON.parse(buf.toString('utf8'));
    } catch (e) {
      fail(`${entry.id}: pack 不是合法 JSON：${e.message}`);
      continue;
    }
    checkDoc(doc, entry);
    rows.push({
      id: entry.id,
      version: entry.version,
      bitmaps: Array.isArray(doc.bitmaps) ? doc.bitmaps.length : 0,
      bytes: buf.length,
      sha256: entry.sha256 ? 'ok' : '未提供',
    });
  }

  for (const line of warnings) console.warn(`WARN ${line}`);
  if (errors.length) {
    for (const line of errors) console.error(`FAIL ${line}`);
    console.error(`\n${errors.length} 个错误，${warnings.length} 个警告。`);
    process.exit(1);
  }

  console.log(`OK ${catalog.name}`);
  console.log(`   catalog: ${catalogPath}`);
  console.log(`   packs:   ${rows.length}`);
  if (rows.length) {
    console.table(rows);
  }
  console.log(`   warnings: ${warnings.length}`);
}

main();
