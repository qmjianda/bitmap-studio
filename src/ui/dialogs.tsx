import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Bitmap, Doc } from '../model/types';
import { exportPayload, parseDoc, totalBits } from '../model/doc';
import { useEditor, makeNotice } from '../store/editor';
import { buildShareUrl, encodeShareDoc } from '../share';
import { Button, FieldRow, Kbd, Modal, Segmented } from './primitives';

/* ================================ 导出 ================================ */

export function ExportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, bitmap, dispatch } = useEditor();
  const [scope, setScope] = useState<'all' | 'active'>('all');
  const [copied, setCopied] = useState(false);

  const payload = useMemo(() => {
    const only = scope === 'active' && bitmap ? [bitmap.id] : undefined;
    return JSON.stringify(exportPayload(state.doc, only), null, 2);
  }, [scope, bitmap, state.doc]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(payload);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      dispatch({ t: 'notice', notice: makeNotice('剪贴板不可用，请手动全选复制', 'error') });
    }
  };

  const download = () => {
    const name = scope === 'active' && bitmap ? bitmap.name : 'bitmap-studio';
    const blob = new Blob([payload], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${name}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const count = scope === 'active' && bitmap ? 1 : state.doc.bitmaps.length;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="导出 JSON"
      description="导出文件带 schemaVersion，可再次导入本工具，结构稳定便于脚本生成。"
      width={620}
      icon="download"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            关闭
          </Button>
          <Button icon="copy" onClick={copy}>
            {copied ? '已复制' : '复制'}
          </Button>
          <Button variant="primary" icon="download" onClick={download}>
            下载文件
          </Button>
        </>
      }
    >
      <div className="dlg-row">
        <Segmented
          value={scope}
          onChange={setScope}
          options={[
            { value: 'all', label: `全部位图 (${state.doc.bitmaps.length})` },
            { value: 'active', label: '当前位图', title: bitmap ? bitmap.name : '没有打开的位图' },
          ]}
        />
        <span className="dim">共 {count} 个位图</span>
      </div>
      <textarea className="json-box is-mono" readOnly value={payload} spellCheck={false} />
    </Modal>
  );
}

/* ================================ 导入 ================================ */

export function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { dispatch } = useEditor();
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [fileName, setFileName] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const parsed = useMemo(() => {
    if (!text.trim()) return { doc: null as Doc | null, bitmaps: [] as Bitmap[], error: '' };
    try {
      const res = parseDoc(JSON.parse(text));
      return res.ok
        ? { doc: res.doc, bitmaps: res.doc.bitmaps, error: '' }
        : { doc: null, bitmaps: [] as Bitmap[], error: res.error };
    } catch (e) {
      return { doc: null, bitmaps: [] as Bitmap[], error: e instanceof Error ? `JSON 解析失败：${e.message}` : 'JSON 解析失败' };
    }
  }, [text]);

  const readFile = async (file: File) => {
    setFileName(file.name);
    const content = await file.text();
    setText(content);
  };

  const submit = () => {
    if (!parsed.doc) return;
    dispatch({ t: 'doc/import', doc: parsed.doc, mode });
    onClose();
    setText('');
    setFileName('');
  };

  const bad = !!text.trim() && !parsed.error && parsed.bitmaps.length === 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="导入位图"
      description="本工具导出的 JSON（schema v5，支持 64 位行）。"
      width={620}
      icon="upload"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button variant="primary" disabled={!parsed.bitmaps.length || !!parsed.error} onClick={submit}>
            导入 {parsed.bitmaps.length ? `${parsed.bitmaps.length} 个位图` : ''}
          </Button>
        </>
      }
    >
      <div
        className="dropzone"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const f = e.dataTransfer.files?.[0];
          if (f) void readFile(f);
        }}
        onClick={() => fileRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') fileRef.current?.click();
        }}
      >
        <span className="dropzone-title">{fileName || '拖入 .json 文件，或点击选择'}</span>
        <span className="dropzone-hint">也可以直接粘贴到下方文本框</span>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void readFile(f);
            e.target.value = '';
          }}
        />
      </div>

      <textarea
        className="json-box is-mono"
        placeholder={'{\n  "bitmaps": [ ... ]\n}'}
        value={text}
        spellCheck={false}
        onChange={(e) => {
          setText(e.target.value);
          setFileName('');
        }}
      />

      <div className="dlg-row">
        <FieldRow label="导入方式" hint={mode === 'merge' ? '保留现有位图，重名自动加后缀。' : '清空现有位图后写入，可撤销。'}>
          <Segmented
            value={mode}
            onChange={setMode}
            options={[
              { value: 'merge', label: '合并' },
              { value: 'replace', label: '替换' },
            ]}
          />
        </FieldRow>
        <span className={`dim ${parsed.error || bad ? 'text-danger' : ''}`}>
          {parsed.error || (bad ? '未识别到任何位图' : parsed.bitmaps.length ? `识别到 ${parsed.bitmaps.length} 个位图` : '')}
        </span>
      </div>

      {parsed.bitmaps.length ? (
        <div className="import-preview">
          {parsed.bitmaps.map((b) => (
            <div key={b.id} className="import-item">
              <span className="import-name">{b.name}</span>
              <span className="dim">
                {b.rows}×{b.bitsPerRow} · {totalBits(b)} 位 · {b.fields.length} 字段 · {b.base}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </Modal>
  );
}

/* ================================ 分享 ================================ */

export function ShareDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, dispatch } = useEditor();
  const [url, setUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setBusy(true);
    encodeShareDoc(state.doc)
      .then((payload) => {
        if (!alive) return;
        setUrl(buildShareUrl(payload));
      })
      .catch(() => {
        if (alive) setUrl('');
      })
      .finally(() => {
        if (alive) setBusy(false);
      });
    return () => {
      alive = false;
    };
  }, [open, state.doc]);

  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      dispatch({ t: 'notice', notice: makeNotice('剪贴板不可用，请手动全选复制', 'error') });
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="分享只读视图"
      description="整份文档编码进链接里，打开的人只能看不能改；不上传任何数据，内网也安全。"
      width={620}
      icon="link"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            关闭
          </Button>
          <Button
            icon="link"
            disabled={!url}
            onClick={() => {
              window.open(url, '_blank', 'noopener');
            }}
          >
            预览
          </Button>
          <Button variant="primary" icon="copy" onClick={copy} disabled={!url}>
            {copied ? '已复制' : '复制链接'}
          </Button>
        </>
      }
    >
      <div className="dlg-row">
        <span className="dim">
          {state.doc.bitmaps.length} 个位图 · 链接 {url.length} 字符
        </span>
        <span className="dim">
          {url.startsWith('file:')
            ? '本地打开：把 index.html 一起发给对方'
            : url.length > 6000
              ? '链接偏长，建议改用导出 JSON'
              : '链接自成一体，接收方无需安装'}
        </span>
      </div>
      <textarea
        className="json-box is-mono"
        readOnly
        spellCheck={false}
        value={busy ? '正在生成分享链接…' : url}
        onFocus={(e) => e.currentTarget.select()}
      />
    </Modal>
  );
}

/* ================================ 帮助 ================================ */

const SHORTCUTS: { group: string; rows: [string, string][] }[] = [
  {
    group: '画布',
    rows: [
      ['拖动空白格', '新建字段（横向拖动决定位宽）'],
      ['拖动字段', '移动位置（自动吸附，冲突时不可落）'],
      ['拖动字段左右边缘', '调整位宽'],
      ['双击字段', '重命名'],
      ['右键', '上下文菜单'],
      ['Ctrl + 滚轮', '缩放网格'],
    ],
  },
  {
    group: '选择',
    rows: [
      ['单击字段', '选中'],
      ['Shift + 单击', '加选 / 减选'],
      ['Ctrl + A', '全选当前位图'],
      ['Esc', '取消选择 / 取消拖拽'],
    ],
  },
  {
    group: '编辑',
    rows: [
      ['Enter', '新建 1 位字段'],
      ['Del', '删除选中字段'],
      ['Ctrl + C / V', '复制 / 粘贴字段'],
      ['Ctrl + D', '原地复制'],
      ['方向键', '移动字段 1 位（Ctrl 加速 8 位）'],
      ['Shift + 方向键', '增减位宽（Alt + Shift 收缩）'],
      ['Ctrl + Z', '撤销'],
      ['Ctrl + Shift + Z', '重做'],
    ],
  },
  {
    group: '文档',
    rows: [
      ['Ctrl + S', '导出 JSON'],
      ['Ctrl + O', '导入 JSON'],
      ['Ctrl + K', '解析寄存器值'],
      ['F1 / Ctrl + /', '打开本帮助'],
      ['F2', '重命名选中字段'],
    ],
  },
];

export function HelpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="BitMap Studio 使用帮助"
      description="寄存器位域编辑器 · 单文件本地运行，数据保存在浏览器 localStorage。"
      width={720}
      icon="help"
      footer={
        <Button variant="primary" onClick={onClose}>
          知道了
        </Button>
      }
    >
      <div className="help-grid">
        {SHORTCUTS.map((s) => (
          <section key={s.group} className="help-section">
            <h4>{s.group}</h4>
            <dl>
              {s.rows.map(([k, v]) => (
                <div key={k} className="help-row">
                  <dt>
                    {k.split(' + ').map((part, i) => (
                      <React.Fragment key={part}>
                        {i > 0 ? <span className="help-plus">+</span> : null}
                        <Kbd>{part}</Kbd>
                      </React.Fragment>
                    ))}
                  </dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <p className="help-note">
        单个字段不能跨越行边界（行宽 8/16/32/64 位）；重叠的字段不会被放置。字段位置以起始位 + 位宽存储，改每行位数或位序只影响显示；若改小布局，越界字段会被标为冲突而不是被删除。
      </p>
    </Modal>
  );
}

/* ============================== 删除确认 ============================== */

export function ConfirmDelete() {
  const { state, dispatch } = useEditor();
  const pending = state.pendingDelete;
  const isFields = pending?.kind === 'fields';
  const title = !pending
    ? ''
    : isFields
      ? `删除 ${(pending as { ids: string[] }).ids.length} 个字段？`
      : pending.kind === 'bitmap'
        ? `删除位图「${pending.label}」？`
        : `删除文件夹「${pending.label}」？`;
  const detail = !pending
    ? ''
    : pending.kind === 'fields'
      ? '这些位域会从画布上移除。删除后可以撤销。'
      : pending.kind === 'bitmap'
        ? '位图会从文件夹里移除，后面的位图地址会自动往前补。删除后可以撤销。'
        : '文件夹里的位图会一起删除，地址链会重排。删除后可以撤销。';

  return (
    <Modal
      open={!!pending}
      onClose={() => dispatch({ t: 'delete/cancel' })}
      title={title}
      description={detail}
      width={420}
      icon="trash"
      footer={
        <>
          <Button variant="ghost" onClick={() => dispatch({ t: 'delete/cancel' })}>
            取消
          </Button>
          <Button variant="danger" onClick={() => dispatch({ t: 'delete/confirm' })}>
            删除
          </Button>
        </>
      }
    >
      <p className="confirm-note">这一步会进入撤销历史，Ctrl+Z 或提示条上的「撤销」都能恢复。</p>
    </Modal>
  );
}
