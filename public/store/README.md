# BitMap Studio 定义商店

这是一个**纯静态**的位图定义商店。它没有后端、没有数据库，只有两个东西：

```
catalog.json        索引：有哪些包、版本、文件、哈希
packs/*.json        定义包：本身就是一份 BitMap Studio schema v5 文档
```

App 内置的默认地址是 `./store/`；你也可以把商店放到任意静态站点，在 App 的「商店」弹窗里改地址即可。

## 目录里有什么

| 文件 | 作用 |
| --- | --- |
| `catalog.json` | 商店索引。App 先读它，再按需下载单个 pack。 |
| `packs/nvme-1.4-ch4.json` | 首个官方包：NVMe 1.4 第 4 章数据结构（12 张位图）。 |
| `catalog.schema.json` | `catalog.json` 的 JSON Schema，方便编辑器补全。 |
| `verify.mjs` | 零依赖校验脚本：检查目录、哈希、字段边界、引用关系。 |

## 本地跑起来

在**仓库根目录**执行：

```bash
npx vite            # App 在 http://localhost:5173，默认商店是 /store/
```

或者单独把商店当静态站点：

```bash
cd public/store
python -m http.server 8080
# 然后在 App 的商店地址里填 http://localhost:8080/catalog.json
```

> 直接双击 `index.html` 用 `file://` 打开时，浏览器会拦截 `fetch`；请用 Vite、`vite preview` 或任意静态服务器。

## 发布到自己的域名

商店是纯静态文件，GitHub Pages、Netlify、Vercel、对象存储、nginx 都可以。关键是：

1. `catalog.json` 在站点根目录（或任意目录，地址填到 `catalog.json` 即可）。
2. `packs/` 与 `catalog.json` 保持相对路径。
3. 如果商店和 App **不同源**，静态服务器必须返回 CORS 头：

```nginx
location /store/ {
  add_header Access-Control-Allow-Origin *;
  add_header Cache-Control "no-cache";
  types { application/json json; }
}
```

GitHub Pages 和 Netlify 默认允许跨域读取静态文件；nginx / 对象存储通常需要自己加。

## 加一个定义包

1. 在 App 里画好位图，用「导出」得到 JSON（必须是 schema v5）。
2. 在 JSON 顶层加一个可选的 `pack` 元数据块：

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

3. 把文件放到 `packs/vendor-uart.json`。
4. 在 `catalog.json` 的 `packs` 里加一项。`sha256` 和 `size` 用脚本算：

```bash
node -e "const fs=require('fs'),c=require('crypto');const b=fs.readFileSync('packs/vendor-uart.json');console.log(c.createHash('sha256').update(b).digest('hex'), b.length)"
```

5. 跑校验：

```bash
node public/store/verify.mjs
```

### catalog 字段

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `schema` | 是 | 固定 `bitmap-store/1`。 |
| `name` | 是 | 商店名称。 |
| `description` | 否 | 一句话介绍。 |
| `homepage` | 否 | 商店主页。 |
| `updatedAt` | 否 | ISO 时间。 |
| `packs[].id` | 是 | 包 id，全局唯一，建议 kebab-case。 |
| `packs[].name` | 是 | 展示名称。 |
| `packs[].version` | 是 | 语义化版本。 |
| `packs[].summary` | 否 | 卡片摘要。 |
| `packs[].author` | 否 | 作者。 |
| `packs[].license` | 否 | 许可。 |
| `packs[].tags` | 否 | 最多 12 个标签。 |
| `packs[].file` | 是 | 相对 `catalog.json` 的路径或绝对 URL。 |
| `packs[].sha256` | 否 | 强烈建议。App 安装前会校验。 |
| `packs[].size` | 否 | 字节数，用于提前发现目录过期。 |
| `packs[].bitmapCount` | 否 | 位图数量，用于交叉校验。 |
| `packs[].updatedAt` | 否 | 该包更新时间。 |

## 安全边界

- 商店只能返回 JSON；App 不会执行包里的任何代码。
- 安装前会跑 `parseDoc` + 逐位图 `validate`，拒绝越界、重叠、跨行 的字段。
- 有 `sha256` 时用 WebCrypto 校验；失败会停止安装。
- 只允许 `http(s)` 地址，避免 `javascript:` / `file:` 之类协议。
- 包内容仍属于外部数据：App 只把它当数据导入，不当作指令。

## 许可与出处

首个包依据 **NVM Express Base Specification 1.4** 第 4 章整理；规范文本版权归 NVM Express 所有，这里只保留字段名、位号与简短说明。包 JSON 以 MIT 许可提供。

## 这个目录本身就是一个独立仓库

把 `public/store/` 整个复制出去，就是一个可以单独 push 的静态仓库：

```
your-store/
├── catalog.json
├── catalog.schema.json
├── packs/
│   └── nvme-1.4-ch4.json
├── verify.mjs
└── README.md
```

App 端不需要改代码：在商店弹窗里填 `https://your-store.example/catalog.json` 即可。
