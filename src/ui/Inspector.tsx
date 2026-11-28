import { useEffect, useMemo, useRef, useState } from 'react';
import type { AccessType, Bitmap, Field, FieldType } from '../model/types';
import { ACCESS_LIST, ACCESS_META, BITS_PER_ROW_OPTIONS, FIELD_TYPES, TYPE_META } from '../model/types';
import {
  endsInRow,
  exportPayload,
  fieldRect,
  formatAddr,
  freeRanges,
  nextFreeBase,
  overlappingBitmaps,
  parseEnums,
  rowOfBit,
  spanBytes,
  totalBits,
  usedBits,
} from '../model/doc';
import { extractField, formatValue, parseBigInt, toHexWidth } from '../model/bits';
import { canPlace, makeNotice, useEditor } from '../store/editor';
import { useView } from './view';
import {
  Badge,
  Button,
  FieldRow,
  NumberInput,
  Segmented,
  Select,
  TextInput,
} from './primitives';

export function Inspector() {
  const { state, bitmap, selected } = useEditor();
  const locked = state.readOnly;
  const { focusNameSignal, format } = useView();
  const [focusTick, setFocusTick] = useState(0);
  const lastFocus = useRef(0);

  useEffect(() => {
    if (focusNameSignal !== lastFocus.current) {
      lastFocus.current = focusNameSignal;
      setFocusTick((n) => n + 1);
    }
  }, [focusNameSignal]);

  if (!bitmap) {
    return (
      <aside className="inspector">
        <div className="insp-head">属性</div>
        <div className="insp-body">
          <p className="insp-empty">选择或新建一个位图后，这里显示它的属性。</p>
        </div>
      </aside>
    );
  }

  return (
    <aside className={`inspector${locked ? ' is-locked' : ''}`}>
      <div className="insp-head">
        <span>属性</span>
        {locked ? <Badge tone="neutral">只读</Badge> : null}
        {selected.length > 1 ? <Badge tone="accent">{selected.length} 个字段</Badge> : null}
      </div>
      <div className="insp-body">
        {selected.length === 0 ? (
          <BitmapProps bitmap={bitmap} />
        ) : selected.length === 1 ? (
          <FieldProps field={selected[0]} bitmap={bitmap} focusTick={focusTick} />
        ) : (
          <MultiProps fields={selected} count={selected.length} />
        )}
      </div>
      {selected.length === 1 ? (
        <div className="insp-foot">
          <span className="mono dim">
            {formatValue(
              extractField(parseBigInt(bitmap.value) ?? 0n, selected[0].startBit, selected[0].width),
              selected[0].width,
              format,
            )}
          </span>
          <span className="dim">当前值</span>
        </div>
      ) : null}
    </aside>
  );
}

/* -------------------------------- 位图属性 -------------------------------- */

function BitmapProps({ bitmap }: { bitmap: Bitmap }) {
  const { state, dispatch } = useEditor();
  const [confirmDel, setConfirmDel] = useState(false);
  const total = totalBits(bitmap);
  const used = usedBits(bitmap);
  const free = freeRanges(bitmap);
  const widest = free.slice().sort((a, b) => b.width - a.width)[0];

  const patch = (p: Partial<Bitmap>, label: string) => dispatch({ t: 'bitmap/update', patch: p, label });

  /** 调整布局（每行位数 / 行数）：若已有字段被挤出边界则提示可撤销 */
  const patchLayout = (p: Partial<Bitmap>, label: string) => {
    patch(p, label);
    const next: Bitmap = { ...bitmap, ...p };
    const limit = next.rows * next.bitsPerRow;
    const broken = bitmap.fields.filter(
      (f) => f.startBit + f.width > limit || !endsInRow(next, f.startBit, f.width),
    ).length;
    if (broken > 0) {
      dispatch({
        t: 'notice',
        notice: makeNotice(
          `${broken} 个字段在当前布局下越界或被 DW 边界截断`,
          'error',
          '撤销',
          () => dispatch({ t: 'undo' }),
        ),
      });
    }
  };

  const addrStart = parseBigInt(bitmap.base);
  const addrSpan = spanBytes(bitmap);
  const addrHint =
    addrStart === null
      ? '十六进制，如 0x40011000'
      : `${formatAddr(addrStart)} – ${formatAddr(addrStart + BigInt(addrSpan - 1))} · ${addrSpan} B（${bitmap.rows} 行 × ${bitmap.bitsPerRow} 位）`;
  const clash = overlappingBitmaps(bitmap, state.doc.bitmaps);
  const addrClash = clash.length > 0 ? `地址和 ${clash.map((r) => r.name).join('、')} 重叠了` : undefined;

  return (
    <div className="insp-stack">
      <section className="insp-section">
        <h3>基本信息</h3>
        <FieldRow label="名称">
          <TextInput value={bitmap.name} onCommit={(v) => v.trim() && patch({ name: v.trim() }, '重命名位图')} selectOnFocus />
        </FieldRow>
        <FieldRow label="基址" hint={addrHint} error={addrClash}>
          <div className="base-row">
            <TextInput
              mono
              value={bitmap.base}
              validate={(v) => (parseBigInt(v) === null ? '需要合法的地址' : '')}
              onCommit={(v) => {
                const n = parseBigInt(v);
                if (n !== null) patch({ base: '0x' + n.toString(16).toUpperCase() }, '修改基址');
              }}
            />
            <Button
              size="sm"
              icon="wand"
              onClick={() =>
                patch({ base: nextFreeBase(state.doc.bitmaps, spanBytes(bitmap), { exceptId: bitmap.id }) }, '推算基址')
              }
              title="按现有位图的地址往后推算一个没被占用的基址"
            >
              推算
            </Button>
          </div>
        </FieldRow>
        <FieldRow label="描述">
          <textarea
            className="input textarea"
            value={bitmap.desc}
            rows={2}
            placeholder="这块寄存器的用途…"
            onChange={(e) => patch({ desc: e.target.value }, '编辑描述')}
          />
        </FieldRow>
      </section>

      <section className="insp-section">
        <h3>布局</h3>
        <FieldRow label="每行位数" hint="一个 DW = 一排单元格">
          <Segmented
            value={String(bitmap.bitsPerRow)}
            options={BITS_PER_ROW_OPTIONS.map((n) => ({ value: String(n), label: `${n}` }))}
            onChange={(v) => patchLayout({ bitsPerRow: Number(v) as Bitmap['bitsPerRow'] }, '调整每行位数')}
          />
        </FieldRow>
        <FieldRow label="行数" hint={`共 ${total} 位`}>
          <NumberInput
            value={bitmap.rows}
            min={1}
            max={64}
            width={88}
            onCommit={(v) => patchLayout({ rows: v }, '调整行数')}
          />
        </FieldRow>
        <FieldRow label="位序" hint={bitmap.bitOrder === 'msb' ? '表格左高右低，与手册一致' : '表格左低右高'}>
          <Segmented
            value={bitmap.bitOrder}
            options={[
              { value: 'msb', label: 'MSB 左' },
              { value: 'lsb', label: 'LSB 左' },
            ]}
            onChange={(v) => patch({ bitOrder: v as Bitmap['bitOrder'] }, '切换位序')}
          />
        </FieldRow>
      </section>

      <section className="insp-section">
        <h3>使用情况</h3>
        <div className="insp-stats">
          <span>
            <b>{bitmap.fields.length}</b> 字段
          </span>
          <span>
            <b>{used}</b> / {total} 位
          </span>
          <span>
            <b>{free.length}</b> 段空闲
          </span>
        </div>
        <div className={`usage ${used > total ? 'is-over' : ''}`}>
          <div
            className="usage-bar"
            style={{ width: `${total ? Math.min(100, (used / total) * 100) : 0}%` }}
          />
        </div>
        {used > total ? (
          <p className="insp-hint insp-err">
            有 {used - total} 位超出当前布局（{bitmap.rows} 行 × {bitmap.bitsPerRow} 位），调整字段位置或撤销布局改动。
          </p>
        ) : widest ? (
          <p className="insp-hint">
            最大空闲区间：bit {widest.start + widest.width - 1}:{widest.start}，共 {widest.width} 位
          </p>
        ) : (
          <p className="insp-hint">所有位都已定义。</p>
        )}
      </section>

      <section className="insp-section">
        <h3>位图操作</h3>
        <div className="insp-btnrow">
          <Button
            size="sm"
            icon="copy"
            onClick={() => dispatch({ t: 'bitmap/duplicate', id: bitmap.id })}
          >
            复制
          </Button>
          <Button
            size="sm"
            icon="download"
            onClick={() => {
              const blob = new Blob([JSON.stringify(exportPayload([bitmap]), null, 2)], {
                type: 'application/json',
              });
              const a = document.createElement('a');
              a.href = URL.createObjectURL(blob);
              a.download = `${bitmap.name}.json`;
              a.click();
              URL.revokeObjectURL(a.href);
            }}
          >
            导出
          </Button>
          <Button
            size="sm"
            variant={confirmDel ? 'danger' : 'default'}
            icon="trash"
            onClick={() => {
              if (!confirmDel) {
                setConfirmDel(true);
                window.setTimeout(() => setConfirmDel(false), 3000);
                return;
              }
              dispatch({ t: 'bitmap/delete', id: bitmap.id });
            }}
          >
            {confirmDel ? '确认删除？' : '删除'}
          </Button>
        </div>
      </section>
    </div>
  );
}

/* -------------------------------- 字段属性 -------------------------------- */

function FieldProps({ field, bitmap, focusTick }: { field: Field; bitmap: Bitmap; focusTick: number }) {
  const { dispatch } = useEditor();
  const [geomErr, setGeomErr] = useState('');
  const [enumDraft, setEnumDraft] = useState(field.enums);
  const [descDraft, setDescDraft] = useState(field.desc);

  useEffect(() => setEnumDraft(field.enums), [field.id, field.enums]);
  useEffect(() => setDescDraft(field.desc), [field.id, field.desc]);

  const rect = fieldRect(bitmap, field);
  const row = rowOfBit(bitmap, field.startBit);
  const bpr = bitmap.bitsPerRow;
  const rowStart = row * bpr;
  const parsed = useMemo(() => parseEnums(field.enums, field.width), [field.enums, field.width]);
  const value = parseBigInt(bitmap.value) ?? 0n;
  const cur = extractField(value, field.startBit, field.width);

  const patch = (p: Partial<Field>, label: string) =>
    dispatch({ t: 'field/update', id: field.id, patch: p, label });

  const applyGeometry = (startBit: number, width: number) => {
    const w = Math.max(1, Math.min(width, bpr));
    const r = Math.floor(startBit / bpr);
    if (startBit < 0) return;
    if (r !== row) {
      setGeomErr('字段必须留在同一行（DW）内');
      return;
    }
    if (startBit + w > rowStart + bpr) {
      setGeomErr('字段超出了本行范围');
      return;
    }
    if (!canPlace(bitmap, startBit, w) && !(startBit === field.startBit && w === field.width)) {
      setGeomErr('与该行已有字段重叠');
      return;
    }
    setGeomErr('');
    dispatch({ t: 'field/geometry', changes: [{ id: field.id, startBit, width: w }] });
  };

  return (
    <div className="insp-stack">
      <section className="insp-section">
        <h3>
          <span className={`type-dot ft-${field.type}`} />
          字段
          <span className="insp-range mono">
            {field.width > 1 ? `[${field.startBit + field.width - 1}:${field.startBit}]` : `[${field.startBit}]`}
          </span>
        </h3>
        <FieldRow label="名称">
          <TextInput
            key={`name-${focusTick}`}
            autoFocus={focusTick > 0}
            value={field.name}
            selectOnFocus
            validate={(v) => (v.trim() ? '' : '名称不能为空')}
            onCommit={(v) => v.trim() && patch({ name: v.trim() }, '重命名字段')}
          />
        </FieldRow>
        <FieldRow label="类型" hint={TYPE_META[field.type].hint}>
          <Select<FieldType>
            value={field.type}
            options={FIELD_TYPES.map((t) => ({ value: t, label: TYPE_META[t].label }))}
            onChange={(t) => patch({ type: t }, '修改类型')}
            ariaLabel="字段类型"
          />
        </FieldRow>
        <FieldRow label="访问" hint={ACCESS_META[field.access].hint}>
          <Select<AccessType>
            value={field.access}
            options={ACCESS_LIST.map((a) => ({ value: a, label: ACCESS_META[a].label }))}
            onChange={(a) => patch({ access: a }, '修改访问属性')}
            ariaLabel="访问属性"
          />
        </FieldRow>
      </section>

      <section className="insp-section">
        <h3>位置</h3>
        <div className="insp-grid2">
          <FieldRow label="起始位" error={geomErr}>
            <NumberInput
              value={field.startBit}
              min={rowStart}
              max={rowStart + bpr - 1}
              width={84}
              onCommit={(v) => applyGeometry(v, field.width)}
            />
          </FieldRow>
          <FieldRow label="位宽">
            <NumberInput
              value={field.width}
              min={1}
              max={bpr}
              width={84}
              onCommit={(v) => applyGeometry(field.startBit, v)}
            />
          </FieldRow>
        </div>
        <p className="insp-hint">
          DW{row} · 第 {rect.col + 1}–{rect.col + rect.span} 列
          {geomErr ? <span className="insp-err"> · {geomErr}</span> : null}
        </p>
      </section>

      <section className="insp-section">
        <h3>复位值</h3>
        <FieldRow
          label="复位值"
          hint={`期望 ${field.width} 位十六进制`}
        >
          <TextInput
            mono
            value={field.reset}
            validate={(v) => {
              const n = parseBigInt(v);
              if (n === null || n < 0n) return '无效数值';
              if (n > (1n << BigInt(field.width)) - 1n) return '超出位宽';
              return '';
            }}
            onCommit={(v) => {
              const n = parseBigInt(v);
              if (n !== null && n >= 0n && n <= (1n << BigInt(field.width)) - 1n) {
                patch({ reset: toHexWidth(n, field.width) }, '修改复位值');
              }
            }}
          />
        </FieldRow>
        <p className="insp-hint">
          当前值 <b className="mono">{toHexWidth(cur, field.width)}</b>
          {cur !== (parseBigInt(field.reset) ?? 0n) ? <span className="diff-tag"> ≠ 复位</span> : null}
        </p>
      </section>

      {field.type === 'enum' ? (
        <section className="insp-section">
          <h3>枚举</h3>
          <textarea
            className="input textarea is-mono"
            rows={5}
            spellCheck={false}
            value={enumDraft}
            placeholder={'IDLE=0\nRUN=1'}
            onChange={(e) => setEnumDraft(e.target.value)}
            onBlur={() => {
              if (enumDraft !== field.enums) patch({ enums: enumDraft }, '编辑枚举');
            }}
          />
          <p className="insp-hint">
            {parsed.entries.length} 条有效
            {parsed.errors.length ? (
              <span className="insp-err"> · {parsed.errors.length} 条有误：{parsed.errors[0]}</span>
            ) : null}
          </p>
        </section>
      ) : null}

      <section className="insp-section">
        <h3>描述</h3>
        <textarea
          className="input textarea"
          rows={3}
          value={descDraft}
          placeholder="该字段的含义、约束…"
          onChange={(e) => setDescDraft(e.target.value)}
          onBlur={() => {
            if (descDraft !== field.desc) patch({ desc: descDraft }, '编辑描述');
          }}
        />
        {field.access !== 'RW' ? (
          <p className="insp-hint">{ACCESS_META[field.access].hint}</p>
        ) : null}
      </section>

      <section className="insp-section">
        <div className="insp-btnrow">
          <Button size="sm" icon="copy" onClick={() => dispatch({ t: 'field/duplicate', ids: [field.id] })}>
            复制字段
          </Button>
          <Button size="sm" icon="edit" onClick={() => dispatch({ t: 'field/update', id: field.id, patch: { type: field.type === 'reserved' ? 'uint' : 'reserved' } })}>
            {field.type === 'reserved' ? '设为普通字段' : '标记为保留'}
          </Button>
          <Button size="sm" variant="danger" icon="trash" onClick={() => dispatch({ t: 'field/delete', ids: [field.id] })}>
            删除
          </Button>
        </div>
      </section>
    </div>
  );
}

/* -------------------------------- 多选属性 -------------------------------- */

function MultiProps({ fields, count }: { fields: Field[]; count: number }) {
  const { dispatch } = useEditor();
  const types = new Set(fields.map((f) => f.type));
  const accesses = new Set(fields.map((f) => f.access));

  return (
    <div className="insp-stack">
      <section className="insp-section">
        <h3>批量编辑</h3>
        <p className="insp-hint">已选 {count} 个字段，修改会应用到全部选中项。</p>
        <FieldRow label="类型">
          <Select<FieldType | ''>
            value={types.size === 1 ? [...types][0] : ''}
            options={[
              { value: '', label: '（多个类型）' },
              ...FIELD_TYPES.map((t) => ({ value: t, label: TYPE_META[t].label })),
            ]}
            onChange={(t) => {
              if (!t) return;
              for (const f of fields) dispatch({ t: 'field/update', id: f.id, patch: { type: t }, label: '批量修改类型' });
            }}
            ariaLabel="批量类型"
          />
        </FieldRow>
        <FieldRow label="访问">
          <Select<AccessType | ''>
            value={accesses.size === 1 ? [...accesses][0] : ''}
            options={[
              { value: '', label: '（多个属性）' },
              ...ACCESS_LIST.map((a) => ({ value: a, label: ACCESS_META[a].label })),
            ]}
            onChange={(a) => {
              if (!a) return;
              for (const f of fields) dispatch({ t: 'field/update', id: f.id, patch: { access: a }, label: '批量修改访问' });
            }}
            ariaLabel="批量访问属性"
          />
        </FieldRow>
      </section>

      <section className="insp-section">
        <h3>位置</h3>
        <div className="insp-grid2">
          <Button
            size="sm"
            onClick={() => {
              const sorted = [...fields].sort((a, b) => a.startBit - b.startBit);
              let cursor = sorted[0]?.startBit ?? 0;
              for (const f of sorted) {
                dispatch({ t: 'field/geometry', changes: [{ id: f.id, startBit: cursor, width: f.width }] });
                cursor += f.width;
              }
            }}
          >
            紧凑排列
          </Button>
          <Button size="sm" onClick={() => dispatch({ t: 'field/duplicate', ids: fields.map((f) => f.id) })}>
            全部复制
          </Button>
        </div>
      </section>

      <section className="insp-section">
        <div className="insp-btnrow">
          <Button size="sm" variant="danger" icon="trash" onClick={() => dispatch({ t: 'field/delete', ids: fields.map((f) => f.id) })}>
            删除全部
          </Button>
        </div>
      </section>
    </div>
  );
}
