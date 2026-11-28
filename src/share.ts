import type { Doc } from './model/types';
import { parseDoc, serializeDoc } from './model/doc';

/** 分享链接的 hash 前缀：#v=<payload> */
export const SHARE_PREFIX = '#v=';

/* ------------------------------ base64url ------------------------------ */

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  const bin = atob(b64 + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/* --------------------------- 压缩 / 解压 --------------------------- */

async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function inflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/* ------------------------------ 对外接口 ------------------------------ */

/** 把整份文档编码成可直接拼进 URL hash 的字符串 */
export async function encodeShareDoc(doc: Doc): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(serializeDoc(doc)));
  return `z${toBase64Url(await deflate(bytes))}`;
}

/** 解码分享串；失败返回 null */
export async function decodeShareDoc(payload: string): Promise<Doc | null> {
  if (!payload.startsWith('z')) return null;
  try {
    const bytes = await inflate(fromBase64Url(payload.slice(1)));
    const res = parseDoc(JSON.parse(new TextDecoder().decode(bytes)));
    return res.ok ? res.doc : null;
  } catch {
    return null;
  }
}

/** 当前页面地址 + 分享串（file:// 下同样可用） */
export function buildShareUrl(payload: string): string {
  const base = window.location.href.split('#')[0];
  return `${base}${SHARE_PREFIX}${payload}`;
}

/** 读取地址栏里的分享串；没有则返回 null */
export function readSharePayload(): string | null {
  const hash = window.location.hash;
  if (!hash.startsWith(SHARE_PREFIX)) return null;
  const payload = hash.slice(SHARE_PREFIX.length);
  return payload ? payload : null;
}

/** 清掉地址栏里的分享串（接管文档后调用） */
export function clearShareHash(): void {
  if (!window.location.hash.startsWith(SHARE_PREFIX)) return;
  try {
    window.history.replaceState(null, '', window.location.href.split('#')[0]);
  } catch {
    /* file:// 下个别浏览器会拒绝，忽略 */
  }
}
