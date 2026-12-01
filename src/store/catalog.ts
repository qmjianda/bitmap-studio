import { parseDoc, validate } from '../model/doc';
import type { Doc } from '../model/types';

/**
 * 静态“定义商店”协议。
 *
 * 商店是一个纯静态目录：
 *   catalog.json
 *   packs/*.json
 *
 * 每个 pack 本身就是一份合法的 schema v5 文档（可直接走本地导入），
 * 额外带一个可选的 `pack` 元数据块。catalog 只负责索引、版本与完整性校验。
 */

export const DEFAULT_STORE_URL = './store/';
export const STORE_URL_KEY = 'bitmapstudio.store.v1';
export const STORE_SCHEMA = 'bitmap-store/1';

const MAX_CATALOG_BYTES = 1_000_000;
const MAX_PACK_BYTES = 5_000_000;

export interface StorePackEntry {
  id: string;
  name: string;
  version: string;
  summary: string;
  author?: string;
  license?: string;
  tags: string[];
  file: string;
  sha256?: string;
  size?: number;
  bitmapCount?: number;
  updatedAt?: string;
}

export interface StoreCatalog {
  schema: typeof STORE_SCHEMA;
  name: string;
  description?: string;
  homepage?: string;
  updatedAt?: string;
  packs: StorePackEntry[];
}

export class StoreError extends Error {
  readonly hint: string;

  constructor(message: string, hint = '') {
    super(message);
    this.name = 'StoreError';
    this.hint = hint;
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

const readString = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/* ------------------------------ 地址与设置 ------------------------------ */

export function loadStoreUrl(): string {
  if (typeof window === 'undefined') return DEFAULT_STORE_URL;
  try {
    const fromQuery = new URLSearchParams(window.location.search).get('store');
    if (fromQuery && fromQuery.trim()) return fromQuery.trim();
    const saved = window.localStorage.getItem(STORE_URL_KEY);
    if (saved && saved.trim()) return saved.trim();
  } catch {
    /* 隐私模式下 localStorage 可能不可用，回退到默认地址 */
  }
  return DEFAULT_STORE_URL;
}

export function saveStoreUrl(raw: string): void {
  try {
    window.localStorage.setItem(STORE_URL_KEY, raw.trim() || DEFAULT_STORE_URL);
  } catch {
    /* 存不下就算了，本次会话仍然可用 */
  }
}

export function catalogUrlFor(raw: string): URL {
  const base = typeof document !== 'undefined' ? document.baseURI : window.location.href;
  let url: URL;
  try {
    url = new URL(raw.trim() || DEFAULT_STORE_URL, base);
  } catch {
    throw new StoreError('商店地址格式不正确', '可以填目录地址（以 / 结尾）或 catalog.json 的完整地址。');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new StoreError('商店地址必须是 http(s) 地址', '本地开发请用 Vite / 静态服务器打开，而不是 file://。');
  }
  if (/\.json$/i.test(url.pathname)) return url;
  url.pathname = url.pathname.endsWith('/') ? url.pathname : `${url.pathname}/`;
  url.search = '';
  url.hash = '';
  return new URL('catalog.json', url);
}

export function packUrlFor(file: string, catalogHref: string): URL {
  let url: URL;
  try {
    url = new URL(file, catalogHref);
  } catch {
    throw new StoreError('定义包地址不合法');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new StoreError('定义包地址必须是 http(s) 地址');
  }
  return url;
}

/* ------------------------------ 目录校验 ------------------------------ */

function parsePackEntry(input: unknown, index: number): StorePackEntry {
  if (!isRecord(input)) throw new StoreError(`目录第 ${index + 1} 项不是一个对象`);
  const id = readString(input.id);
  const name = readString(input.name);
  const version = readString(input.version);
  const summary = readString(input.summary);
  const file = readString(input.file);
  if (!id) throw new StoreError(`目录第 ${index + 1} 项缺少 id`);
  if (!name) throw new StoreError(`目录第 ${index + 1} 项缺少 name`);
  if (!version) throw new StoreError(`目录第 ${index + 1} 项缺少 version`);
  if (!file) throw new StoreError(`目录第 ${index + 1} 项缺少 file`);

  const tags = Array.isArray(input.tags)
    ? input.tags.map(readString).filter(Boolean).slice(0, 12)
    : [];
  const sha256 = readString(input.sha256).toLowerCase();
  if (sha256 && !/^[a-f0-9]{64}$/.test(sha256)) {
    throw new StoreError(`「${name}」的 sha256 不是 64 位十六进制`);
  }
  const size = typeof input.size === 'number' && Number.isFinite(input.size) && input.size > 0
    ? Math.round(input.size)
    : undefined;
  const bitmapCount = typeof input.bitmapCount === 'number' && Number.isInteger(input.bitmapCount) && input.bitmapCount > 0
    ? input.bitmapCount
    : undefined;

  return {
    id,
    name,
    version,
    summary,
    author: readString(input.author) || undefined,
    license: readString(input.license) || undefined,
    tags,
    file,
    sha256: sha256 || undefined,
    size,
    bitmapCount,
    updatedAt: readString(input.updatedAt) || undefined,
  };
}

export function validateCatalog(input: unknown): StoreCatalog {
  if (!isRecord(input)) throw new StoreError('catalog.json 不是一个 JSON 对象');
  if (input.schema !== STORE_SCHEMA) {
    throw new StoreError(
      `不认识的商店协议：${String(input.schema ?? '（缺失）')}`,
      `当前版本只支持 ${STORE_SCHEMA}。`,
    );
  }
  if (!Array.isArray(input.packs) || input.packs.length === 0) {
    throw new StoreError('目录里没有任何定义包');
  }
  if (input.packs.length > 200) throw new StoreError('目录里的定义包超过 200 个，拒绝加载');

  const packs = input.packs.map(parsePackEntry);
  const ids = new Set<string>();
  for (const pack of packs) {
    if (ids.has(pack.id)) throw new StoreError(`目录里有两个 id 相同的包：${pack.id}`);
    ids.add(pack.id);
  }

  return {
    schema: STORE_SCHEMA,
    name: readString(input.name) || '未命名定义商店',
    description: readString(input.description) || undefined,
    homepage: readString(input.homepage) || undefined,
    updatedAt: readString(input.updatedAt) || undefined,
    packs,
  };
}

/* ------------------------------ 网络与校验 ------------------------------ */

interface FetchedJson {
  json: unknown;
  bytes: ArrayBuffer;
}

async function fetchJson(url: URL, maxBytes: number, signal?: AbortSignal): Promise<FetchedJson> {
  let res: Response;
  try {
    res = await fetch(url.href, {
      signal,
      cache: 'no-cache',
      headers: { Accept: 'application/json' },
    });
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    throw new StoreError(
      '连接不上商店',
      '检查地址和网络；如果商店在另一个域名，静态服务器需要允许跨域（CORS）。',
    );
  }
  if (!res.ok) {
    throw new StoreError(
      `商店返回 HTTP ${res.status}`,
      res.status === 404 ? 'catalog.json 不存在，确认商店地址是否指向目录根。' : undefined,
    );
  }
  let bytes: ArrayBuffer;
  try {
    bytes = await res.arrayBuffer();
  } catch {
    throw new StoreError('读取商店响应失败');
  }
  if (bytes.byteLength > maxBytes) {
    throw new StoreError(`文件太大（${bytes.byteLength} 字节），超过 ${maxBytes} 字节上限`);
  }
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new StoreError('返回内容不是合法 JSON');
  }
  return { json, bytes };
}

export async function fetchCatalog(rawUrl: string, signal?: AbortSignal): Promise<{ catalog: StoreCatalog; url: string }> {
  const url = catalogUrlFor(rawUrl);
  const { json } = await fetchJson(url, MAX_CATALOG_BYTES, signal);
  return { catalog: validateCatalog(json), url: url.href };
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr32(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

/**
 * 纯 JS SHA-256。
 *
 * WebCrypto 只在安全上下文（HTTPS / localhost）可用；内网 HTTP 站点也能安装带
 * 校验和的定义包，所以这里保留一个无依赖回退。
 */
function sha256Fallback(bytes: ArrayBuffer): string {
  const data = new Uint8Array(bytes);
  const bitLength = data.length * 8;
  const paddedLength = Math.ceil((data.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x1_0000_0000), false);
  view.setUint32(paddedLength - 4, bitLength >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr32(w[i - 15], 7) ^ rotr32(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr32(w[i - 2], 17) ^ rotr32(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const s0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((value) => value.toString(16).padStart(8, '0'))
    .join('');
}

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    try {
      const digest = await subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
    } catch {
      // 某些内嵌浏览器/受限环境会暴露 subtle 但拒绝调用；回退到纯 JS。
    }
  }
  return sha256Fallback(bytes);
}

/** 把一份 pack JSON 校验成可导入的 Doc；本地导入和在线安装共用。 */
export function verifyPackDoc(raw: unknown): Doc {
  const result = parseDoc(raw);
  if (!result.ok) throw new StoreError(`定义包格式不合法：${result.error}`);
  for (const bitmap of result.doc.bitmaps) {
    const errors = validate(bitmap).filter((issue) => issue.level === 'error');
    if (errors.length > 0) {
      throw new StoreError(`「${bitmap.name}」校验失败：${errors[0].title}`);
    }
  }
  return result.doc;
}

export async function fetchPack(
  entry: StorePackEntry,
  catalogHref: string,
  signal?: AbortSignal,
): Promise<Doc> {
  const url = packUrlFor(entry.file, catalogHref);
  const { json, bytes } = await fetchJson(url, MAX_PACK_BYTES, signal);

  if (entry.size !== undefined && bytes.byteLength !== entry.size) {
    throw new StoreError(
      `定义包大小与目录不一致（目录 ${entry.size} 字节，实际 ${bytes.byteLength} 字节）`,
      '商店可能刚更新过，刷新目录再试。',
    );
  }
  if (entry.sha256) {
    const actual = await sha256Hex(bytes);
    if (actual !== entry.sha256) {
      throw new StoreError('定义包 SHA-256 校验失败', '文件可能损坏或被改动，已停止安装。');
    }
  }

  const doc = verifyPackDoc(json);

  if (isRecord(json) && isRecord(json.pack)) {
    const meta = json.pack;
    const metaId = readString(meta.id);
    const metaVersion = readString(meta.version);
    if (metaId && metaId !== entry.id) {
      throw new StoreError(`定义包 id 与目录不一致（${metaId} ≠ ${entry.id}）`);
    }
    if (metaVersion && metaVersion !== entry.version) {
      throw new StoreError(`定义包版本与目录不一致（${metaVersion} ≠ ${entry.version}）`);
    }
  }
  if (entry.bitmapCount !== undefined && entry.bitmapCount !== doc.bitmaps.length) {
    throw new StoreError(
      `定义包位图数量与目录不一致（目录 ${entry.bitmapCount}，实际 ${doc.bitmaps.length}）`,
    );
  }

  return doc;
}

export function formatBytes(bytes?: number): string {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}
