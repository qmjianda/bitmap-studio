import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { makeNotice, useEditor } from '../store/editor';
import {
  DEFAULT_STORE_URL,
  StoreError,
  catalogUrlFor,
  fetchCatalog,
  fetchPack,
  formatBytes,
  loadStoreUrl,
  saveStoreUrl,
  verifyPackDoc,
  type StoreCatalog,
  type StorePackEntry,
} from '../store/catalog';
import { Badge, Button, Icon, Modal, Segmented } from './primitives';

type Phase = 'idle' | 'loading' | 'ready' | 'error';

interface UiError {
  message: string;
  hint?: string;
}

const describeError = (err: unknown): UiError => {
  if (err instanceof StoreError) return { message: err.message, hint: err.hint || undefined };
  if (err instanceof Error) return { message: err.message };
  return { message: '发生了未知错误' };
};

export function StoreDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, dispatch } = useEditor();
  const [url, setUrl] = useState(() => loadStoreUrl());
  const [catalog, setCatalog] = useState<StoreCatalog | null>(null);
  const [catalogHref, setCatalogHref] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<UiError | null>(null);
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [replaceAck, setReplaceAck] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [installed, setInstalled] = useState<Record<string, number>>({});
  const abortRef = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const connect = useCallback(async (raw: string, persist = true) => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setPhase('loading');
    setError(null);
    setCatalog(null);
    try {
      const res = await fetchCatalog(raw, ctrl.signal);
      if (ctrl.signal.aborted) return;
      setCatalog(res.catalog);
      setCatalogHref(res.url);
      setInstalled({});
      setPhase('ready');
      if (persist) saveStoreUrl(raw);
    } catch (err) {
      if (ctrl.signal.aborted || (err as Error)?.name === 'AbortError') return;
      setPhase('error');
      setError(describeError(err));
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const current = loadStoreUrl();
    setUrl(current);
    setQuery('');
    void connect(current, false);
    return () => abortRef.current?.abort();
  }, [open, connect]);

  const packs = useMemo(() => {
    const all = catalog?.packs ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter((p) =>
      [p.name, p.summary, p.author, p.id, ...(p.tags ?? [])]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }, [catalog, query]);

  const resolvedUrl = useMemo(() => {
    try {
      return catalogUrlFor(url).href;
    } catch {
      return '地址暂不可解析';
    }
  }, [url]);

  const install = async (entry: StorePackEntry) => {
    if (state.readOnly) {
      dispatch({ t: 'notice', notice: makeNotice('只读预览：先接管文档再安装定义包', 'info') });
      return;
    }
    if (mode === 'replace' && !replaceAck) return;
    setBusy(entry.id);
    setError(null);
    try {
      const doc = await fetchPack(entry, catalogHref);
      dispatch({ t: 'doc/import', doc, mode });
      setInstalled((prev) => ({ ...prev, [entry.id]: doc.bitmaps.length }));
      dispatch({
        t: 'notice',
        notice: makeNotice(`已安装「${entry.name}」：${doc.bitmaps.length} 张位图`, 'success'),
      });
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(null);
    }
  };

  const installLocal = async (file: File) => {
    if (state.readOnly) {
      dispatch({ t: 'notice', notice: makeNotice('只读预览：先接管文档再安装定义包', 'info') });
      return;
    }
    if (file.size > 5_000_000) {
      setError({ message: '文件太大（超过 5 MB）' });
      return;
    }
    if (mode === 'replace' && !replaceAck) {
      setError({ message: '替换当前文档前，请先勾选下方确认项' });
      return;
    }
    setBusy('local');
    setError(null);
    try {
      const raw: unknown = JSON.parse(await file.text());
      const doc = verifyPackDoc(raw);
      dispatch({ t: 'doc/import', doc, mode });
      dispatch({
        t: 'notice',
        notice: makeNotice(`已从文件安装：${doc.bitmaps.length} 张位图`, 'success'),
      });
    } catch (err) {
      setError(err instanceof SyntaxError ? { message: '文件不是合法 JSON' } : describeError(err));
    } finally {
      setBusy(null);
    }
  };

  const retry = () => void connect(url);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="定义商店"
      description="安装共享的位图定义包，或连接你自建的静态商店。商店只是一组 JSON，不需要后端。"
      width={920}
      icon="layers"
      footer={
        <div className="store-footer">
          <div className="store-mode">
            <Segmented
              value={mode}
              onChange={(v) => {
                setMode(v);
                setReplaceAck(false);
              }}
              options={[
                { value: 'merge', label: '合并安装', title: '保留当前文档，把包里的位图追加进来' },
                { value: 'replace', label: '替换当前', title: '清空当前文档，只保留这个包' },
              ]}
            />
            {mode === 'replace' ? (
              <label className="store-ack">
                <input
                  type="checkbox"
                  checked={replaceAck}
                  onChange={(e) => setReplaceAck(e.target.checked)}
                />
                替换会清空当前文档，先导出备份
              </label>
            ) : (
              <span className="store-hint">合并时重名位图会自动加后缀</span>
            )}
          </div>
          <div className="store-footer-actions">
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              className="store-file"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void installLocal(file);
              }}
            />
            <Button size="sm" icon="upload" onClick={() => fileRef.current?.click()} disabled={!!busy}>
              从文件安装
            </Button>
            <Button size="sm" variant="ghost" onClick={onClose}>
              关闭
            </Button>
          </div>
        </div>
      }
    >
      <div className="store-url-block">
        <div className="store-url-row">
          <input
            className="input is-mono"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') retry();
            }}
            placeholder={DEFAULT_STORE_URL}
            aria-label="商店地址"
            spellCheck={false}
          />
          <Button size="sm" icon="link" onClick={retry} disabled={phase === 'loading'}>
            连接
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setUrl(DEFAULT_STORE_URL);
              void connect(DEFAULT_STORE_URL);
            }}
            disabled={phase === 'loading'}
          >
            恢复默认
          </Button>
        </div>
        <div className="store-url-hint">
          支持目录或 <code>catalog.json</code> 完整地址；当前解析为{' '}
          <code>{resolvedUrl}</code>
        </div>
      </div>

      {error ? (
        <div className="store-alert" role="alert">
          <Icon name="alert" size={15} />
          <div>
            <b>{error.message}</b>
            {error.hint ? <p>{error.hint}</p> : null}
          </div>
          <Button size="sm" variant="ghost" onClick={retry}>
            重试
          </Button>
        </div>
      ) : null}

      {phase === 'loading' ? (
        <div className="store-empty">
          <span className="store-spinner" aria-hidden="true" />
          <p>正在读取商店目录…</p>
        </div>
      ) : null}

      {phase === 'error' && !catalog ? (
        <div className="store-empty">
          <Icon name="layers" size={28} />
          <p>商店暂时不可用。可以检查地址，或先把地址恢复为内置的 <code>./store/</code>。</p>
        </div>
      ) : null}

      {catalog && phase === 'ready' ? (
        <>
          <div className="store-meta">
            <Icon name="layers" size={14} />
            <b>{catalog.name}</b>
            <span>· {catalog.packs.length} 个定义包</span>
            {catalog.updatedAt ? <span>· 更新于 {catalog.updatedAt.slice(0, 10)}</span> : null}
            {catalog.homepage ? (
              <a href={catalog.homepage} target="_blank" rel="noreferrer">
                主页
              </a>
            ) : null}
            <span className="store-spring" />
            {state.readOnly ? <Badge tone="warn">只读模式</Badge> : null}
          </div>

          <div className="store-search">
            <Icon name="search" size={14} />
            <input
              className="input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索名称、作者或标签…"
              aria-label="搜索定义包"
            />
            <span className="dim">
              {packs.length}/{catalog.packs.length}
            </span>
          </div>

          {packs.length === 0 ? (
            <div className="store-empty">
              <p>没有匹配「{query}」的定义包。</p>
            </div>
          ) : (
            <div className="store-grid">
              {packs.map((entry) => {
                const isBusy = busy === entry.id;
                const done = installed[entry.id];
                const disabled =
                  !!busy || state.readOnly || (mode === 'replace' && !replaceAck);
                return (
                  <article className="store-card" key={entry.id}>
                    <div className="store-card-top">
                      <div className="store-card-title">
                        <div className="store-name">{entry.name}</div>
                        <div className="store-by">
                          {entry.author ?? '未署名'} · v{entry.version}
                        </div>
                      </div>
                      {done ? (
                        <Badge tone="ok">已安装 {done}</Badge>
                      ) : (
                        <Badge tone="neutral">{entry.bitmapCount ?? '?'} 张图</Badge>
                      )}
                    </div>
                    <p className="store-summary">{entry.summary}</p>
                    <div className="store-tags">
                      {(entry.tags ?? []).map((tag) => (
                        <span className="store-tag" key={tag}>
                          {tag}
                        </span>
                      ))}
                    </div>
                    <div className="store-card-foot">
                      <span className="store-size">
                        {entry.bitmapCount ?? '?'} 张位图 · {formatBytes(entry.size)} ·{' '}
                        {entry.license ?? '未声明许可'}
                      </span>
                      <Button
                        size="sm"
                        variant="primary"
                        icon="download"
                        disabled={disabled}
                        title={
                          state.readOnly
                            ? '只读预览中不能安装'
                            : mode === 'replace' && !replaceAck
                              ? '先勾选替换确认'
                              : done
                                ? '会再合并一份；重复位图可在左侧删除'
                                : '安装这个定义包'
                        }
                        onClick={() => void install(entry)}
                      >
                        {isBusy ? '安装中…' : done ? '再次安装' : mode === 'replace' ? '替换安装' : '安装'}
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      ) : null}

      <div className="store-note">
        <b>自己搭一个：</b>商店就是 <code>catalog.json</code> + <code>packs/*.json</code>。把{' '}
        <code>public/store</code> 原样托管到 GitHub Pages、Netlify 或 nginx，再把上面的地址改成它即可。
        每个 pack 同时是合法的 schema v5 文档，也能直接用「导入」打开。
      </div>
    </Modal>
  );
}
