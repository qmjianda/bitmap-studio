/**
 * 宽松数值解析：给「解析」面板用。
 *
 * 与 `parseBigInt` 的区别：这里允许省略前缀（寄存器手册与调试器导出的数值
 * 大多写成 `0010_0013` 这种裸十六进制），并且不猜测——裸数字同时给出
 * HEX / DEC 两种读法，由界面上的切换决定用哪个，避免静默解析错误。
 */

export type LooseBasis = 'hex' | 'dec' | 'bin' | 'oct';

export interface LooseValue {
  /** 展示用的进制标签 */
  basis: LooseBasis;
  value: bigint;
}

export type LooseResult = { ok: true; candidates: LooseValue[] } | { ok: false; error: string };

const MAX = 1n << 64n;

/** 解析单个数值片段（不含标签） */
export function parseLooseValue(raw: string): LooseResult {
  let s = (raw ?? '').trim().replace(/[\s_]/g, '');
  if (!s) return { ok: false, error: '空的数值' };

  // 去掉尾部的注释与常见后缀
  s = s.replace(/[;,]+$/, '');
  if (!s) return { ok: false, error: '空的数值' };

  // Verilog / C 风格的位宽写法：32'h0010_0013、16'd255、8'b1010
  const sized = /^\d+'([hdb])([0-9a-fA-F]+)$/i.exec(s);
  if (sized) {
    const kind = sized[1].toLowerCase();
    const body = sized[2];
    if (kind === 'h') return hexOrNull('0x' + body);
    if (kind === 'd') return digits([{ basis: 'dec', value: BigInt(body) || 0n }], body);
    if (kind === 'b') return hexOrNull('0b' + body);
  }

  let negative = false;
  if (s.startsWith('-')) {
    negative = true;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }
  if (!s) return { ok: false, error: '只有符号没有数值' };

  const finish = (candidates: LooseValue[]): LooseResult => {
    const fixed = candidates.map((c) => ({ basis: c.basis, value: negative ? -c.value : c.value }));
    if (fixed.some((c) => c.value >= MAX || c.value <= -MAX)) {
      return { ok: false, error: '超过 64 位，可能是地址而不是数值' };
    }
    return { ok: true, candidates: fixed };
  };

  if (/^0[xX]/.test(s)) {
    if (!/^0[xX][0-9a-fA-F]+$/.test(s)) return { ok: false, error: '十六进制里出现了非法字符' };
    return finish([{ basis: 'hex', value: BigInt(s) }]);
  }
  if (/^0[bB]/.test(s)) {
    if (!/^0[bB][01]+$/.test(s)) return { ok: false, error: '二进制里出现了 0/1 以外的字符' };
    return finish([{ basis: 'bin', value: BigInt(s) }]);
  }
  if (/^0[oO]/.test(s)) {
    if (!/^0[oO][0-7]+$/.test(s)) return { ok: false, error: '八进制里出现了 0-7 以外的字符' };
    return finish([{ basis: 'oct', value: BigInt(s) }]);
  }
  if (/^[0-9a-fA-F]+$/.test(s) && /[a-fA-F]/.test(s)) {
    // 含 a-f 但没有前缀：只能是十六进制
    return finish([{ basis: 'hex', value: BigInt('0x' + s) }]);
  }
  if (/^\d+$/.test(s)) {
    // 纯数字：两种读法都合法，交给界面决定
    const hex = BigInt('0x' + s);
    const dec = BigInt(s);
    const out: LooseValue[] = [{ basis: 'hex', value: hex }];
    if (dec !== hex) out.push({ basis: 'dec', value: dec });
    return finish(out);
  }
  return { ok: false, error: '无法识别的数值' };
}

function hexOrNull(text: string): LooseResult {
  try {
    return { ok: true, candidates: [{ basis: 'hex', value: BigInt(text) }] };
  } catch {
    return { ok: false, error: '无法识别的数值' };
  }
}

function digits(candidates: LooseValue[], body: string): LooseResult {
  if (!/^\d+$/.test(body)) return { ok: false, error: '十进制里出现了非数字字符' };
  const fixed = candidates.map((c) => ({ basis: c.basis, value: c.value }));
  if (fixed.some((c) => c.value >= MAX)) return { ok: false, error: '超过 64 位' };
  return { ok: true, candidates: fixed };
}

export interface LooseLine {
  /** 原始行（去掉行尾注释后） */
  raw: string;
  /** `NAME=0x…` / `0x40011000: 0x…` 里等号或冒号左边的部分 */
  label: string;
  ok: boolean;
  error?: string;
  candidates: LooseValue[];
}

/**
 * 按行解析粘贴进来的内容。
 * 支持 `0x00100013`、`UART_CTRL = 0x00100013`、`0x40011000: 0x00100013`，
 * 以及 `// 注释` 与空行。
 */
export function parseLooseLines(text: string, limit = 50): LooseLine[] {
  const out: LooseLine[] = [];
  for (const source of (text ?? '').split(/\r?\n/)) {
    if (out.length >= limit) break;
    const trimmed = source.trim();
    if (!trimmed) continue;
    if (/^(\/\/|#|;)/.test(trimmed)) continue;

    const body = trimmed.replace(/\s*\/\/.*$/, '').trim();
    let label = '';
    let valuePart = body;

    const eq = body.lastIndexOf('=');
    const colon = body.lastIndexOf(':');
    const cut = Math.max(eq, colon);
    if (cut > 0) {
      label = body.slice(0, cut).trim();
      valuePart = body.slice(cut + 1).trim();
    }

    // 括号里的补充说明，如 `0x00100013 (uart)`：截掉
    const paren = valuePart.indexOf('(');
    if (paren > 0) valuePart = valuePart.slice(0, paren).trim();

    const parsed = parseLooseValue(valuePart);
    if (parsed.ok) out.push({ raw: body, label, ok: true, candidates: parsed.candidates });
    else out.push({ raw: body, label, ok: false, error: parsed.error, candidates: [] });
  }
  return out;
}
