import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { formatAddr } from '../model/doc';
import { useEditor } from '../store/editor';
import { useView } from './view';
import { Library } from './Library';
import { Canvas } from './Canvas';
import { Inspector } from './Inspector';
import { StatusBar } from './StatusBar';
import { ConfirmDelete, ExportDialog, HelpDialog, ImportDialog, ShareDialog } from './dialogs';
import { ParseDialog } from './ParseDialog';
import { StoreDialog } from './StoreDialog';
import { clearShareHash, decodeShareDoc, readSharePayload } from '../share';
import { Button } from './primitives';
import { PanelResizer } from './PanelResizer';
import {
  clampPanelWidth,
  defaultPanelWidths,
  loadPanelWidths,
  PANEL_LIMITS,
  savePanelWidths,
} from './panelLayout';

type DialogKind = 'export' | 'import' | 'help' | 'share' | 'parse' | 'store' | null;

const isTyping = (el: EventTarget | null): boolean => {
  const node = el as HTMLElement | null;
  if (!node) return false;
  const tag = node.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || node.isContentEditable;
};

export function App() {
  const { state, dispatch, bitmap, slot, group } = useEditor();
  const docAddr = slot ? formatAddr(slot.start) : '—';
  const groupName = group ? group.name : '';
  const { setZoom, zoom } = useView();
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [panels, setPanels] = useState(loadPanelWidths);

  /* ------------------------- 左右面板宽度 ------------------------- */
  useEffect(() => {
    const timer = window.setTimeout(() => savePanelWidths(panels), 180);
    return () => window.clearTimeout(timer);
  }, [panels]);

  useEffect(() => {
    const onResize = () => {
      setPanels((cur) => {
        const library = clampPanelWidth('left', cur.library, cur.inspector);
        const inspector = clampPanelWidth('right', cur.inspector, library);
        return library === cur.library && inspector === cur.inspector ? cur : { library, inspector };
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const resetPanelWidth = (side: 'left' | 'right') => {
    const defaults = defaultPanelWidths();
    setPanels((cur) =>
      side === 'left'
        ? { ...cur, library: clampPanelWidth('left', defaults.library, cur.inspector) }
        : { ...cur, inspector: clampPanelWidth('right', defaults.inspector, cur.library) },
    );
  };

  const setPanelWidth = (side: 'left' | 'right', width: number) => {
    setPanels((cur) => {
      if (side === 'left') {
        const library = clampPanelWidth('left', width, cur.inspector);
        return library === cur.library ? cur : { ...cur, library };
      }
      const inspector = clampPanelWidth('right', width, cur.library);
      return inspector === cur.inspector ? cur : { ...cur, inspector };
    });
  };

  /* -------------------- 全局快捷键（画布之外的兜底入口） -------------------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        setDialog('export');
        return;
      }
      if (mod && (e.key === 'o' || e.key === 'O')) {
        e.preventDefault();
        setDialog('import');
        return;
      }
      if (e.key === 'F1' || (mod && e.key === '/')) {
        e.preventDefault();
        setDialog('help');
        return;
      }
      if (mod && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        setDialog('parse');
        return;
      }
      if (e.key === 'Escape' && dialog) {
        setDialog(null);
        return;
      }
      // 日常编辑快捷键：输入框内不拦截
      if (isTyping(e.target)) return;
      if (mod && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        setZoom(Math.min(2, Math.round((zoom + 0.1) * 10) / 10));
      }
      if (mod && e.key === '-') {
        e.preventDefault();
        setZoom(Math.max(0.5, Math.round((zoom - 0.1) * 10) / 10));
      }
      if (mod && e.key === '0') {
        e.preventDefault();
        setZoom(1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialog, setZoom, zoom]);

  // BitGrid / 底部面板的 F1、Ctrl+/、解析入口走自定义事件
  useEffect(() => {
    const openHelp = () => setDialog('help');
    const openParse = () => setDialog('parse');
    window.addEventListener('bs:help', openHelp);
    window.addEventListener('bs:parse', openParse);
    return () => {
      window.removeEventListener('bs:help', openHelp);
      window.removeEventListener('bs:parse', openParse);
    };
  }, []);

  /* --------------------------- 只读分享链接 --------------------------- */
  useEffect(() => {
    const load = () => {
      const payload = readSharePayload();
      if (!payload) return;
      decodeShareDoc(payload).then((doc) => {
        if (!doc) return;
        dispatch({ t: 'doc/load', doc });
        dispatch({ t: 'doc/lock', on: true });
      });
    };
    load();
    // 同一个标签页里粘贴分享链接属于 same-document 跳转，不会重新加载页面
    window.addEventListener('hashchange', load);
    return () => window.removeEventListener('hashchange', load);
  }, [dispatch]);

  const takeOver = () => {
    clearShareHash();
    dispatch({ t: 'doc/lock', on: false });
  };

  /* ------------------------------- Toast ------------------------------- */
  const notice = state.notice;
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(
      () => dispatch({ t: 'notice', notice: null }),
      notice.action || notice.undo ? 8000 : 4200,
    );
    return () => window.clearTimeout(timer);
  }, [notice, dispatch]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <BrandGlyph />
          </span>
          <span className="brand-text">
            <span className="brand-name">BitMap Studio</span>
            <span className="brand-sub">寄存器位域编辑器</span>
          </span>
        </div>

        <div className="topbar-doc">
          {bitmap ? (
            <>
              <span className="doc-name">{bitmap.name}</span>
              <span className="doc-base is-mono">{docAddr}</span>
              {groupName ? <span className="doc-group">{groupName}</span> : null}
              {bitmap.desc ? <span className="doc-desc">{bitmap.desc}</span> : null}
            </>
          ) : (
            <span className="doc-desc">未打开位图</span>
          )}
        </div>

        <div className="topbar-actions">
          <Button size="sm" icon="layers" onClick={() => setDialog('store')} title="定义商店：安装共享的位图定义包">
            商店
          </Button>
          <Button size="sm" icon="upload" onClick={() => setDialog('import')} title="导入 JSON (Ctrl+O)">
            导入
          </Button>
          <Button size="sm" icon="download" onClick={() => setDialog('export')} title="导出 JSON (Ctrl+S)">
            导出
          </Button>
          <Button size="sm" icon="search" onClick={() => setDialog('parse')} title="解析寄存器值 (Ctrl+K)">
            解析
          </Button>
          <Button size="sm" icon="link" onClick={() => setDialog('share')} title="生成只读分享链接">
            分享
          </Button>
          <Button size="sm" variant="ghost" icon="help" onClick={() => setDialog('help')} title="帮助 (F1)">
            帮助
          </Button>
        </div>
      </header>

      {state.readOnly ? (
        <div className="share-bar" role="status">
          <span className="sb-dot" />
          <span className="share-bar-text">
            只读分享视图：<b>编辑已锁定</b>，改动不会保存到你本地。
          </span>
          <span className="share-bar-spring" />
          <Button size="sm" variant="primary" onClick={takeOver} title="把这份文档复制到你本地并解锁编辑（会替换当前本地文档）">
            接管这份文档
          </Button>
        </div>
      ) : null}

      <div
        className="app-body"
        style={
          {
            '--library-w': `${panels.library}px`,
            '--inspector-w': `${panels.inspector}px`,
          } as CSSProperties
        }
      >
        <Library />
        <PanelResizer
          side="left"
          width={panels.library}
          min={PANEL_LIMITS.left.min}
          max={PANEL_LIMITS.left.max}
          onChange={(width) => setPanelWidth('left', width)}
          onReset={() => resetPanelWidth('left')}
        />
        <Canvas />
        <PanelResizer
          side="right"
          width={panels.inspector}
          min={PANEL_LIMITS.right.min}
          max={PANEL_LIMITS.right.max}
          onChange={(width) => setPanelWidth('right', width)}
          onReset={() => resetPanelWidth('right')}
        />
        <Inspector />
      </div>

      <StatusBar onHelp={() => setDialog('help')} />

      <ExportDialog open={dialog === 'export'} onClose={() => setDialog(null)} />
      <ImportDialog open={dialog === 'import'} onClose={() => setDialog(null)} />
      <StoreDialog open={dialog === 'store'} onClose={() => setDialog(null)} />
      <ShareDialog open={dialog === 'share'} onClose={() => setDialog(null)} />
      <ParseDialog open={dialog === 'parse'} onClose={() => setDialog(null)} />
      <HelpDialog open={dialog === 'help'} onClose={() => setDialog(null)} />
      <ConfirmDelete />

      {notice ? (
        <div className={`toast is-${notice.tone}`} role="status">
          <span className="toast-text">{notice.text}</span>
          {notice.action || notice.undo ? (
            <button
              className="toast-action"
              onClick={() => {
                if (notice.action) notice.action();
                else if (notice.undo) dispatch({ t: 'undo' });
                dispatch({ t: 'notice', notice: null });
              }}
            >
              {notice.actionLabel ?? '撤销'}
            </button>
          ) : null}
          <button className="toast-close" aria-label="关闭提示" onClick={() => dispatch({ t: 'notice', notice: null })}>
            ×
          </button>
        </div>
      ) : null}
    </div>
  );
}

function BrandGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <rect x="1.5" y="3.5" width="6" height="11" rx="1.6" fill="currentColor" opacity="0.9" />
      <rect x="9.2" y="3.5" width="7.3" height="4.9" rx="1.6" fill="currentColor" opacity="0.55" />
      <rect x="9.2" y="9.7" width="7.3" height="4.8" rx="1.6" fill="currentColor" opacity="0.3" />
    </svg>
  );
}
