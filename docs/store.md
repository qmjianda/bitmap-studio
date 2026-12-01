# 定义商店：把位图定义变成可共享的“应用包”

> 目标：任何人画好一套寄存器，不用发压缩包、不用教对方怎么导入，只要把 JSON 放进一个静态目录，
> 别人在 App 里点“安装”就能用；商店地址可以换成公司内网、个人 Pages 或任何静态站点。

## 1. 为什么是“静态商店 + 原生文档”

共享定义有几种常见做法，各有代价：

| 方案 | 优点 | 问题 |
| --- | --- | --- |
| 发 JSON 文件 | 零成本 | 版本、来源、更新全靠人肉；收包的人要会导入 |
| 云端数据库 + 账号 | 能计费、能审核 | 要后端、要登录、要运维；离线单文件产品被迫联网 |
| Git 仓库 | 天然版本化 | 非开发者不会用；App 要嵌 Git 客户端或依赖平台 API |
| **静态 catalog + pack** | 纯文件、可 CDN、可 Git、可内网 | 没有账号与审核，需要靠哈希/签名补信任 |

BitMap Studio 的发布形态是**一个离线 HTML 文件**，所以商店也坚持同一哲学：

- **没有后端**：一个 `catalog.json` 加若干 `packs/*.json`，任何静态服务器都能托管。
- **没有新格式**：pack 就是一份合法的 schema v5 文档，额外带一个可选的 `pack` 元数据块。
  现有“导入 JSON”能直接读它，商店只是把“找文件、下载、校验、导入”自动化。
- **没有锁定**：默认商店是相对路径 `./store/`，部署时跟 App 同源；用户随时可以改成任意 URL。
- **没有执行**：pack 只有数据，App 不 `eval`、不插脚本、不信任包里的任何“指令”。

这个设计让“共享”从“发文件”变成“订阅一个地址”，但仍然是可离线、可镜像、可审计的。

## 2. 数据协议

### 2.1 商店目录 `catalog.json`

```json
{
  "schema": "bitmap-store/1",
  "name": "BitMap Studio 官方定义商店",
  "description": "可共享的寄存器 / 协议数据结构定义。",
  "homepage": "https://qmjianda.github.io/bitmap-studio/",
  "updatedAt": "2026-12-01T00:00:00.000Z",
  "packs": [
    {
      "id": "nvme-1.4-ch4",
      "name": "NVMe 1.4 · 第 4 章数据结构",
      "version": "2.0.0",
      "summary": "SQE、CQE、PRP、SGL、Namespace/Controller List 的 64 位逐位定义。",
      "author": "BitMap Studio",
      "license": "MIT",
      "tags": ["nvme", "storage", "pcie", "spec"],
      "file": "packs/nvme-1.4-ch4.json",
      "sha256": "c01dcaf4e35b06ec9dd0347f5ecb7cf6cda168cddd5a3efde913ee304d5637e7",
      "size": 28868,
      "bitmapCount": 12,
      "updatedAt": "2026-12-01T00:00:00.000Z"
    }
  ]
}
```

`file` 相对 `catalog.json` 解析，也可以写绝对 URL。`sha256` / `size` / `bitmapCount`
都是可选的，但官方目录全部填写；App 会用它们做完整性校验。

### 2.2 定义包 `packs/*.json`

pack 是 schema v5 文档，顶层多一个 `pack`：

```json
{
  "app": "bitmap-studio",
  "schemaVersion": 5,
  "activeId": "bm_uart_ctrl",
  "pack": {
    "id": "vendor-uart",
    "name": "某 SoC UART 寄存器",
    "version": "1.0.0",
    "summary": "UART 控制、状态、波特率分频。",
    "author": "你的名字",
    "license": "MIT",
    "source": "芯片手册第 12 章",
    "updatedAt": "2026-11-30",
    "tags": ["uart", "soc"]
  },
  "groups": [],
  "bitmaps": []
}
```

`pack` 字段不是 schema v5 的必填项，`parseDoc()` 会忽略未知顶层字段，所以：

- 商店安装：走 `verifyPackDoc()`，会额外核对 `pack.id/version` 与目录一致。
- 本地导入：直接把同一个文件拖进“导入”也能用，不依赖商店。

### 2.3 文件夹与地址

pack 里的 `groups[].base` 通常写 `"0x0"`，表示这是**结构偏移**，不是 MMIO 地址。
安装后用户可以把文件夹基址改成芯片真实地址，或保持 0 当“协议结构图”用。

## 3. App 端行为

1. 顶栏「商店」打开弹窗。
2. 读取地址：`?store=` 参数 → `localStorage['bitmapstudio.store.v1']` → `./store/`。
3. `GET catalog.json`：1 MB 上限、`cache: no-cache`、只允许 `http(s)`。
4. 渲染卡片；支持按名称/摘要/标签/作者过滤。
5. 安装：
   - `GET` pack（5 MB 上限）；
   - 若目录给了 `size`，先比字节数；
   - 若给了 `sha256`，优先用 WebCrypto 算摘要比对；非安全上下文（内网 HTTP）自动回退到内置纯 JS SHA-256；
   - `parseDoc()` 做 schema 校验；
   - 对每张位图跑 `validate()` 的 error 级检查（越界、重叠、跨行、重名、复位/枚举超宽）；
   - 核对 `pack.id/version` 与目录、`bitmapCount` 与实际；
   - `dispatch({ type: 'doc/import', mode: 'merge' | 'replace' })`。
6. 合并模式会重排重复 id、重名加 `_2`，不会覆盖现有位图；替换模式需要勾选确认。
7. 只读分享视图里禁用安装，先“接管这份文档”。

## 4. 官方商店与 NVMe 示例

仓库内 `public/store/` 就是官方商店，Vite 构建时复制到 `dist/store/`：

```
public/store/
├── catalog.json
├── catalog.schema.json
├── packs/nvme-1.4-ch4.json
├── verify.mjs
└── README.md
```

首个包依据 **NVM Express Base Specification 1.4** 第 4 章整理，7 个文件夹、12 张位图：

| 文件夹 | 位图 | 大小 |
| --- | --- | --- |
| 4.2 Submission Queue Entry | `NVME_SQE` | 64 B |
| 4.6 Completion Queue Entry | `NVME_CQE` | 16 B |
| 4.3 PRP | `NVME_PRP_ENTRY` | 8 B |
| 4.4 SGL | 3 个文件夹：通用 / 数据块与段 / 特殊类型，共 7 张位图 | 各 16 B |
| 4.10 Namespace List | `NVME_NAMESPACE_LIST_ENTRY` | 4 B |
| 4.11 Controller List | `NVME_CONTROLLER_LIST_ENTRY` | 2 B |

这是“广告例子”的核心：它证明这套格式不只画 32 位 MMIO 寄存器，也能画 64 字节命令、
128 位描述符，以及 64 位地址与 32 位 Key（在 64 位行内可直接放，无需拆段）。

## 5. 自建商店

### 方式 A：跟 App 同源（最简单）

把 `public/store/` 整个复制到你的站点，保持 `./store/` 路径即可。默认地址不用改。

### 方式 B：独立静态站点

1. 复制 `public/store/` 到任意目录，`git init` 后 push 到 GitHub / GitLab / Gitee。
2. 开启 Pages（或 Netlify / Vercel / 对象存储静态网站）。
3. 确认 `https://你的域名/catalog.json` 能直接打开。
4. 在 App 商店地址里填这个 URL；如果填的是目录，App 会自动补 `catalog.json`。

跨域时服务器要返回 CORS 头。nginx 示例：

```nginx
location /store/ {
  add_header Access-Control-Allow-Origin *;
  add_header Cache-Control "no-cache";
  types { application/json json; }
}
```

GitHub Pages、Netlify、Vercel 默认允许跨域 GET 静态文件；部分对象存储需要单独配置。

### 方式 C：内网文件服务器

IIS / nginx / Apache 都行，只要 `catalog.json` 和 `packs/` 的目录结构不变。
内网可以用 `http://10.0.0.12/store/catalog.json`，不需要 HTTPS（但公网建议 HTTPS）。

## 6. 发布一个 pack

1. App 里画好，导出 JSON。
2. 在顶层加 `pack` 元数据（见 2.2）。
3. 放到 `packs/<id>.json`。
4. 在 `catalog.json` 增加一项；用脚本算哈希和大小：

```bash
node -e "const fs=require('fs'),c=require('crypto');const b=fs.readFileSync('packs/vendor-uart.json');console.log(c.createHash('sha256').update(b).digest('hex'), b.length)"
```

5. 校验：

```bash
node public/store/verify.mjs
```

`verify.mjs` 是零依赖的，CI 里直接跑即可。它会检查：

- catalog 必填字段、id 唯一、sha256 格式；
- pack 存在、size / sha256 匹配；
- `app` / `schemaVersion` / `bitmaps` 合法；
- 字段越界、重叠、跨行；
- 文件夹引用、`activeId`、位图 id 唯一；
- 枚举值是否放得下字段宽度。

## 7. 信任与安全

静态商店没有“官方审核”这一层，所以把边界写清楚：

- **数据，不是代码**：pack 只会被 `JSON.parse` + 校验，不会执行。
- **协议白名单**：只接受 `http(s)`，拒绝 `javascript:` / `data:` / `file:`。
- **大小上限**：目录 1 MB、单包 5 MB，防止误拖大文件。
- **哈希可选但推荐**：有 `sha256` 就校验；没有也能装，但无法发现传输损坏或目录被替换。
- **字段校验**：复用应用自己的 `validate()`，越界/重叠/跨行的包装不进来。
- **来源提示**：卡片显示作者、许可、主页；安装前用户能看到这些信息。
- **不自动更新**：装完就是本地文档，商店不会后台改你的数据；要更新得手动再装一次。

如果要做企业级分发，建议在静态商店外面再加一层：

- 用 git 仓库管理 pack，PR 审核后合并；
- CI 跑 `verify.mjs` + 生成 catalog；
- 给 catalog 加签名（未来可扩展 `signature` 字段），App 侧固定公钥验签；
- 内网镜像 + 固定版本号，避免“今天装的包明天变了”。

## 8. 版本与兼容

- `bitmap-store/1` 是目录协议版本；pack 内部仍由 `schemaVersion: 5` 约束。
- 新增可选字段（如 `signature`、`dependencies`）不升协议版本；App 忽略未知字段。
- 删除/改名必填字段才升 `bitmap-store/2`，App 按 `schema` 分支处理。
- pack 的 `version` 用语义化版本；同一 `id` 的新版本覆盖旧文件，旧版本是否保留由商店自己决定。

## 9. 后续可做

- catalog 签名与公钥固定（防目录投毒）。
- pack 依赖（`dependencies: ["vendor-common"]`）与冲突检测。
- 安装前 diff 预览（新增/覆盖哪些位图）。
- 商店分类、排序、下载量（需要后端或静态统计）。
- 把 `public/store/` 拆成独立仓库模板，一键 fork。

---

相关文件：

- [`public/store/README.md`](../public/store/README.md) — 商店目录自身的说明
- [`public/store/catalog.schema.json`](../public/store/catalog.schema.json) — 目录 JSON Schema
- [`public/store/verify.mjs`](../public/store/verify.mjs) — 零依赖校验脚本
- [`src/store/catalog.ts`](../src/store/catalog.ts) — 协议与网络层
- [`src/ui/StoreDialog.tsx`](../src/ui/StoreDialog.tsx) — 商店 UI
