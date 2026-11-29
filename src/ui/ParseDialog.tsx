import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Bitmap, Format } from '../model/types';
import { bitUsage, decodeFields } from '../model/decode';
import { parseLooseLines } from '../model/loose';
import type { LooseBasis, LooseValue } from '../model/loose';
import { parseBigInt, toHex } from '../model/bits';
import { formatAddr, layoutAll, totalBits } from '../model/doc';
import { makeNotice, useEditor } from '../store/editor';
import getCaretCoordinates from 'textarea-caret';
import { useView } from './view';
import { Badge, Button, Icon, Modal, Segmented } from './primitives';

const LIMIT = 50;

const PLACEHOLDER = `0x00100013
UART_CTRL = 0x00100013
0x40011000: 0x00100013   // 写地址也可以

裸写 00100013 也行，下面可以选按 HEX 还是 DEC 理解。`;

type Prefer = 'hex' | 'dec';

const pick = (candidates: LooseValue[], prefer: Prefer): LooseValue | null => {
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];
  return candidates.find((c) => c.basis === prefer) ?? candidates[0];
};

const rangeText = (startBit: number, width: number): string =>
  width <= 1 ? String(startBit) : `${startBit + width - 1}:${startBit}`;

interface ResolvedRow {
  label: string;
  raw: string;
  value: bigint;
  target: Bitmap;
  fits: boolean;
  /** 这行数值最终按哪种进制理解 */
  basis: LooseBasis;
  /** 该行是否属于「裸数字有两种读法」的情况 */
  ambiguousValue: boolean;
}

/** 一行里的寄存器名最终怎么解 */
type Resolution =
  | { kind: 'current' }
  | { kind: 'hit'; bitmap: Bitmap; via: 'name' | 'base' }
  | { kind: 'miss'; label: string; address: boolean; suggestion: string | null };

type SugState = {
  items: Bitmap[];
  token: string;
  index: number;
  start: number;
  end: number;
  top: number;
  left: number;
};

const normalizeLabel = (s: string): string => (s ?? '').trim().toLowerCase();

const ADDRESS_LIKE = /^(0x[0-9a-f]+|\d{5,})$/i;

const levenshtein = (a: string, b: string): number => {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m || !n) return Math.max(m, n);
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i += 1) {
    const cur = [i, ...Array<number>(n).fill(0)];
    for (let j = 1; j <= n; j += 1) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
};

const suggestName = (key: string, bitmaps: Bitmap[]): string | null => {
  let best: { name: string; d: number } | null = null;
  for (const b of bitmaps) {
    const d = levenshtein(key, normalizeLabel(b.name));
    if (!best || d < best.d) best = { name: b.name, d };
  }
  if (!best) return null;
  return best.d <= Math.max(1, Math.floor(key.length / 3)) ? best.name : null;
};

const resolveLabel = (label: string, bitmaps: Bitmap[], addrOf: (id: string) => bigint | null): Resolution => {
  const key = normalizeLabel(label);
  if (!key) return { kind: 'current' };
  const named = bitmaps.find((b) => normalizeLabel(b.name) === key);
  if (named) return { kind: 'hit', bitmap: named, via: 'name' };
  const base = parseBigInt(key);
  if (base !== null) {
    const hit = bitmaps.find((b) => addrOf(b.id) === base);
    if (hit) return { kind: 'hit', bitmap: hit, via: 'base' };
  }
  const address = ADDRESS_LIKE.test(key);
  return { kind: 'miss', label: label.trim(), address, suggestion: address ? null : suggestName(key, bitmaps) };
};

export function ParseDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, dispatch, bitmap } = useEditor();
  const { format, setFormat } = useView();
  const [text, setText] = useState('');
  const [prefer, setPrefer] = useState<Prefer>('hex');
  const [sug, setSug] = useState<SugState | null>(null);
  const areaRef = useRef<HTMLTextAreaElement | null>(null);

  /* 地址是从文件夹基址往下排出来的，位图自己不再存地址 */
  const slotStarts = useMemo(() => {
    const map = new Map<string, bigint>();
    for (const s of layoutAll(state.doc)) map.set(s.bitmap.id, s.start);
    return map;
  }, [state.doc]);
  const addrOf = useCallback((id: string) => slotStarts.get(id) ?? null, [slotStarts]);
  const addrText = (id: string) => {
    const v = addrOf(id);
    return v === null ? '—' : formatAddr(v);
  };

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => areaRef.current?.focus(), 30);
    return () => window.clearTimeout(t);
  }, [open]);

  /* 寄存器名补全：只在行首标识符上触发，值区域不打扰 */
  const syncSug = (el: HTMLTextAreaElement) => {
    if (el.selectionStart !== el.selectionEnd) {
      setSug(null);
      return;
    }
    const caret = el.selectionStart;
    const m = /(?:^|\n)[ \t]*([A-Za-z_][A-Za-z0-9_]*)$/.exec(el.value.slice(0, caret));
    if (!m) {
      setSug(null);
      return;
    }
    const token = m[1];
    const lower = token.toLowerCase();
    const items = state.doc.bitmaps
      .filter((b) => b.name.toLowerCase().startsWith(lower) && b.name.toLowerCase() !== lower)
      .slice(0, 6);
    if (items.length === 0) {
      setSug(null);
      return;
    }
    let top = 0;
    let left = 0;
    let height = 16;
    try {
      const c = getCaretCoordinates(el, caret);
      top = c.top;
      left = c.left;
      height = c.height;
    } catch {
      /* jsdom 没有真实布局：菜单停在输入框左上角即可 */
    }
    setSug({
      items,
      token,
      index: 0,
      start: caret - token.length,
      end: caret,
      top: top + height - el.scrollTop + 2,
      left: Math.max(0, left - el.scrollLeft),
    });
  };

  const acceptSug = (at?: number) => {
    if (!sug) return;
    const target = sug.items[at ?? sug.index];
    if (!target) return;
    const next = text.slice(0, sug.start) + target.name + text.slice(sug.end);
    const caret = sug.start + target.name.length;
    setText(next);
    setSug(null);
    requestAnimationFrame(() => {
      const el = areaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  };

  const lines = useMemo(() => parseLooseLines(text, LIMIT), [text]);
  const allLines = useMemo(() => (text ?? '').split(/\r?\n/).filter((l) => l.trim()).length, [text]);
  const okLines = lines.filter((l) => l.ok);
  const badLines = lines.filter((l) => !l.ok && !(sug && l.raw.trim() === sug.token));
  const ambiguous = okLines.some((l) => l.candidates.length > 1);

  /* 寄存器名：能对上就用那个位图；对不上就报错，绝不悄悄拿当前位图去解读 */
  const resolutions = okLines.map((line) => ({ line, res: resolveLabel(line.label, state.doc.bitmaps, addrOf) }));
  const misses = resolutions.filter(
    (x): x is { line: (typeof okLines)[number]; res: Extract<Resolution, { kind: 'miss' }> } => x.res.kind === 'miss',
  );

  const rows: ResolvedRow[] = resolutions.flatMap(({ line, res }) => {
    if (res.kind === 'miss') return [];
    const target = res.kind === 'hit' ? res.bitmap : bitmap;
    if (!target) return [];
    const chosen = pick(line.candidates, prefer) as LooseValue;
    const fits = chosen.value >= 0n && chosen.value < 1n << BigInt(totalBits(target));
    return [
      {
        label: line.label || '当前值',
        raw: line.raw,
        value: chosen.value,
        target,
        fits,
        basis: chosen.basis,
        ambiguousValue: line.candidates.length > 1,
      },
    ];
  });

  const single = rows.length === 1 ? rows[0] : null;
  const groups = (() => {
    const map = new Map<string, { bitmap: Bitmap; rows: ResolvedRow[] }>();
    for (const r of rows) {
      if (!r.target) continue;
      const hit = map.get(r.target.id);
      if (hit) hit.rows.push(r);
      else map.set(r.target.id, { bitmap: r.target, rows: [r] });
    }
    return [...map.values()];
  })();

  const decoded = single ? decodeFields(single.target, single.value, format) : [];
  const usage = single ? bitUsage(single.target, single.value) : null;

  const toTsv = (): string => {
    if (!rows.length) return '';
    if (single) {
      const head = ['字段', '位段', '位宽', '原始值', '解析值', '枚举', '复位'];
      const body = decoded.map((d) => [
        d.field.name,
        rangeText(d.field.startBit, d.field.width),
        String(d.field.width),
        d.hex,
        d.signed ?? d.text,
        d.enumLabel ?? '',
        d.isReset ? '= 复位' : '≠ 复位',
      ]);
      return [head, ...body].map((r) => r.join('\t')).join('\n');
    }
    const parts: string[] = [];
    for (const g of groups) {
      parts.push(`# ${g.bitmap.name} @ ${addrText(g.bitmap.id)}`);
      const head = ['输入', '值', ...g.bitmap.fields.map((f) => f.name)];
      const body = g.rows.map((r) => {
        const row = decodeFields(g.bitmap, r.value, format);
        return [r.label, toHex(r.value, totalBits(g.bitmap)), ...row.map((d) => d.enumLabel ?? d.signed ?? d.text)];
      });
      parts.push([head, ...body].map((r) => r.join('\t')).join('\n'));
    }
    return parts.join('\n\n');
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(toTsv());
      dispatch({ t: 'notice', notice: makeNotice('已复制解析结果', 'success') });
    } catch {
      dispatch({ t: 'notice', notice: makeNotice('剪贴板不可用，请手动选中表格复制', 'error') });
    }
  };

  const apply = () => {
    if (!single) return;
    if (single.target.id !== bitmap?.id) dispatch({ t: 'bitmap/activate', id: single.target.id });
    dispatch({ t: 'value/set', value: toHex(single.value, totalBits(single.target)) });
    dispatch({ t: 'notice', notice: makeNotice(`已写入 ${single.target.name} = ${toHex(single.value, totalBits(single.target))}`, 'success') });
    onClose();
  };

  const footer = (
    <>
      <span className="parse-foot-hint">
        {lines.length === 0
          ? '粘贴数值后自动解析'
          : `${rows.length} 个数值${badLines.length ? ` · ${badLines.length} 行无法解析` : ''}${misses.length ? ` · ${misses.length} 个寄存器名对不上` : ''}${allLines > LIMIT ? ` · 只取前 ${LIMIT} 行` : ''}`}
      </span>
      <span className="parse-foot-spring" />
      <Button size="sm" icon="copy" onClick={copy} disabled={!rows.length}>
        复制表格
      </Button>
      <Button size="sm" variant="primary" icon="check" onClick={apply} disabled={!single || !single.fits}>
        写入画布
      </Button>
    </>
  );

  return (
    <Modal
      open={open}
      title="解析寄存器值"
      icon="search"
      width={880}
      description={
        bitmap
          ? '只读工具：粘贴数值或整段寄存器 dump，按字段定义解读，不会改动文档。'
          : '当前没有可用的位图。'
      }
      onClose={onClose}
      footer={footer}
    >
      <div className="parse">
        <textarea
          ref={areaRef}
          className="textarea is-mono parse-input"
          value={text}
          placeholder={PLACEHOLDER}
          spellCheck={false}
          onChange={(e) => {
            setText(e.target.value);
            syncSug(e.target);
          }}
          onKeyDown={(e) => {
            if (!sug) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              const dir = e.key === 'ArrowDown' ? 1 : -1;
              setSug({ ...sug, index: (sug.index + dir + sug.items.length) % sug.items.length });
            } else if (e.key === 'Enter' || e.key === 'Tab') {
              e.preventDefault();
              acceptSug();
            }
          }}
          onBlur={() => setSug(null)}
          onScroll={() => setSug(null)}
          aria-label="要解析的寄存器值"
          aria-autocomplete="list"
          rows={5}
        />
        {sug ? (
          <div
            className="parse-suggest"
            style={{ top: sug.top, left: sug.left }}
            role="listbox"
            aria-label="寄存器名建议"
          >
            {sug.items.map((b, i) => (
              <button
                key={b.id}
                type="button"
                role="option"
                aria-selected={i === sug.index}
                className={'parse-suggest-item' + (i === sug.index ? ' is-active' : '')}
                onMouseDown={(e) => {
                  e.preventDefault();
                  acceptSug(i);
                }}
              >
                <span className="parse-suggest-name">{b.name}</span>
                <span className="parse-suggest-meta">
                  {addrText(b.id)} · {totalBits(b)} 位
                </span>
              </button>
            ))}
            <div className="parse-suggest-hint">↑↓ 选择 · Enter 插入</div>
          </div>
        ) : null}
        <div className="parse-bar">
          {ambiguous ? (
            <>
              <span
                className="parse-basis-switch"
                title="不带 0x / 0b 前缀的纯数字（如 100013）按 HEX 或 DEC 读都合法，这里决定按哪一种"
              >
                <Segmented<Prefer>
                  value={prefer}
                  options={[
                    { value: 'hex', label: '裸数字按 HEX' },
                    { value: 'dec', label: '按 DEC' },
                  ]}
                  onChange={setPrefer}
                  size="sm"
                  ariaLabel="裸数字的进制"
                />
              </span>
              <span className="parse-bar-sep" />
            </>
          ) : null}
          <Segmented<Format>
            value={format}
            options={[
              { value: 'hex', label: 'HEX' },
              { value: 'dec', label: 'DEC' },
              { value: 'bin', label: 'BIN' },
            ]}
            onChange={setFormat}
            size="sm"
            ariaLabel="解析值显示格式"
          />
          <span className="parse-bar-spring" />
          {ambiguous ? <span className="parse-note">这串数字按 HEX 或 DEC 读都成立，左边的开关决定用哪个</span> : null}
        </div>

        {badLines.length ? (
          <ul className="parse-errors">
            {badLines.slice(0, 5).map((l, i) => (
              <li key={`${l.raw}-${i}`}>
                <Icon name="alert" />
                <code className="mono">{l.raw}</code>
                <span className="dim">{l.error}</span>
              </li>
            ))}
            {badLines.length > 5 ? <li className="dim">还有 {badLines.length - 5} 行…</li> : null}
          </ul>
        ) : null}

        {misses.length ? (
          <ul className="parse-errors">
            {misses.slice(0, 5).map(({ line, res }, i) => (
              <li key={`${line.raw}-miss-${i}`}>
                <Icon name="alert" />
                <code className="mono">{line.raw}</code>
                <span className="dim">{res.address ? '没有登记这个地址的位图' : '没有这个寄存器'}</span>
                {res.suggestion ? (
                  <span className="dim">
                    · 是不是 <b className="mono">{res.suggestion}</b>？
                  </span>
                ) : null}
              </li>
            ))}
            {misses.length > 5 ? <li className="dim">还有 {misses.length - 5} 行…</li> : null}
          </ul>
        ) : null}

        {rows.some((r) => !r.fits) ? (
          <div className="parse-warn">
            <Icon name="alert" />
            有 {rows.filter((r) => !r.fits).length} 个数值超出对应寄存器的位宽（可能是地址），这些行不会被写入。
          </div>
        ) : null}

        {rows.length === 0 ? (
          <div className="parse-empty dim">
            例如 <code className="mono">0x00100013</code>、<code className="mono">UART_CTRL = 00100013</code>、
            <code className="mono">0x40011000: 0x00100013</code>，或一次贴多行 dump 看对照表。
          </div>
        ) : null}

        {single ? (
          <>
            <div className="parse-head">
              <Badge tone="accent">{single.target.name}</Badge>
              {single.label !== '当前值' && single.label.toLowerCase() !== single.target.name.toLowerCase() ? (
                <span className="dim mono">{single.label}</span>
              ) : null}
              <span className="mono parse-head-hex">{toHex(single.value, totalBits(single.target))}</span>
              <span className="dim mono">= {single.value.toString(10)}</span>
              <span className="parse-head-spring" />
              {usage ? (
                <span className="parse-usage dim">
                  已用 {usage.used} 位 · 保留 {usage.reservedBits} 位 · 未定义 {usage.unassignedBits} 位
                  {usage.unassignedOn ? ` · 未定义位为 1：0x${usage.unassignedOn.toString(16).toUpperCase()}` : ''}
                </span>
              ) : null}
            </div>
            <FieldTable rows={decoded} />
          </>
        ) : null}

        {!single && groups.length
          ? groups.map((g) => (
              <div className="parse-group" key={g.bitmap.id}>
                <div className="parse-group-head">
                  <span className="parse-group-name">{g.bitmap.name}</span>
                  <span className="mono dim">{addrText(g.bitmap.id)}</span>
                  <span className="dim">{totalBits(g.bitmap)} 位 · {g.rows.length} 个值</span>
                </div>
                <PivotTable group={g} format={format} />
              </div>
            ))
          : null}
      </div>
    </Modal>
  );
}

function FieldTable({ rows }: { rows: ReturnType<typeof decodeFields> }) {
  return (
    <div className="tablewrap parse-tablewrap">
      <table className="ftable parse-table">
        <colgroup>
          <col style={{ width: '24%' }} />
          <col style={{ width: '9%' }} />
          <col style={{ width: '18%' }} />
          <col style={{ width: '20%' }} />
          <col style={{ width: '16%' }} />
          <col style={{ width: '13%' }} />
        </colgroup>
        <thead>
          <tr>
            <th>字段</th>
            <th className="num">位段</th>
            <th className="num">原始值</th>
            <th className="num">解析值</th>
            <th>枚举</th>
            <th className="num">复位</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((d) => (
            <tr key={d.field.id} className={d.reserved ? 'is-reserved' : ''}>
              <td className="cell-name">
                <span className={`type-dot ft-${d.field.type}`} />
                <span className="cell-name-text">{d.field.name}</span>
                {d.reserved ? <span className="dim">保留</span> : null}
              </td>
              <td className="num mono">{rangeText(d.field.startBit, d.field.width)}</td>
              <td className="num mono">{d.hex}</td>
              <td className="num mono">{d.signed ?? d.text}</td>
              <td>{d.enumLabel ? <span className="enum-name">{d.enumLabel}</span> : <span className="dim">—</span>}</td>
              <td className="num">{d.isReset ? <span className="dim">= 复位</span> : <span className="diff-tag">≠ 复位</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PivotTable({
  group,
  format,
}: {
  group: { bitmap: Bitmap; rows: ResolvedRow[] };
  format: Format;
}) {
  const fields = [...group.bitmap.fields].sort((a, b) => b.startBit - a.startBit);
  return (
    <div className="tablewrap parse-tablewrap">
      <table className="ftable parse-pivot">
        <thead>
          <tr>
            <th>输入</th>
            <th className="num">值</th>
            {fields.map((f) => (
              <th key={f.id} className="num" title={`${f.name} · bit ${rangeText(f.startBit, f.width)}`}>
                {f.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {group.rows.map((r, i) => {
            const cells = decodeFields(group.bitmap, r.value, format);
            return (
              <tr key={`${r.raw}-${i}`}>
                <td className="cell-name">
                  <span className="cell-name-text">{r.label}</span>
                  {r.ambiguousValue ? (
                    <span className="parse-basis" title="这串数字按 HEX / DEC 都合法，已按上面选定的读法解析">
                      {r.basis.toUpperCase()}
                    </span>
                  ) : null}
                </td>
                <td className="num mono">{toHex(r.value, totalBits(group.bitmap))}</td>
                {cells.map((d) => (
                  <td key={d.field.id} className="num mono" title={`${d.field.name} = ${d.hex}`}>
                    {d.signed ?? d.text}
                    {d.enumLabel ? (
                      <>
                        {' '}
                        <span className="enum-name">{d.enumLabel}</span>
                      </>
                    ) : null}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
