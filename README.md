# BitMap Studio · 寄存器位域编辑器

[![Deploy](https://github.com/qmjianda/bitmap-studio/actions/workflows/pages.yml/badge.svg)](https://github.com/qmjianda/bitmap-studio/actions/workflows/pages.yml)
[![Live demo](https://img.shields.io/badge/demo-online-2563eb)](https://qmjianda.github.io/bitmap-studio/)

**[在线试用 →](https://qmjianda.github.io/bitmap-studio/)** ｜
[下载单文件](https://github.com/qmjianda/bitmap-studio/releases/latest)（离线双击即用）

把一个 32 / 64 位寄存器画成零重叠的位域图，填上字段名、类型、访问权限和复位值，
顺便解码任意寄存器值，最后导出成一份能发给同事的 JSON。

**发布形态是一个 HTML 文件**：`dist/index.html`（约 391 KB，JS/CSS 全部内联，
不联网、不装依赖，双击即用）。源码是模块化的 Vite + React 19 + TypeScript，
用成熟框架保证交互质量，用构建步骤保证交付只有一个文件。

共享定义走「定义商店」：一个静态 `catalog.json` + 若干 pack，默认内置 NVMe 1.4
第 4 章数据结构作为示例；商店地址可改，也可以整个自建。详见 [docs/store.md](docs/store.md)。

![默认界面](docs/tree-view.png)

界面分三栏：左侧文件夹树与模板，中间位网格与寄存器值条，右侧属性面板，底部是
字段表 / 值解码 / 校验。文件夹带一个基址，里面的寄存器自上而下推算地址。
左右两栏可拖动分隔条调整宽度（双击恢复默认，聚焦后可用方向键微调），宽度会记住。

![解析寄存器值](docs/parse-batch.png)

`Ctrl+K` 打开的解析器：整段贴寄存器 dump，按地址/名称匹配位图，分组成透视表；
只读，不会改动画布上的值。

---

## 1. 直接用

**在线**：打开 https://qmjianda.github.io/bitmap-studio/ （Chrome / Edge / Firefox 最新版）。

**离线**：从 [Releases](https://github.com/qmjianda/bitmap-studio/releases/latest) 下载
`index.html`，双击即可；或自己 `npm run build` 生成 `dist/index.html`。

1. 左侧「位图库」是一个两层树：文件夹 = 外设（有自己的基址），位图 = 寄存器。
   示例自带 `UART` / `GPIO` 两个文件夹；下方四个模板（UART / GPIO / DMA / TIMER）
   各建一个同基址的新文件夹，不会挤进现有文件夹。
2. 画布上拖拽即编辑，右侧属性面板改细节，底部面板看字段表 / 值解码 / 校验结果。
3. 所有改动自动存进浏览器 localStorage（键 `bitmapstudio.v5`），关掉页面再开还在。
4. 顶栏「导出」得到 JSON：可以在别的机器上「导入」，也可以作为交付物入库。
5. 顶栏「商店」可以浏览共享定义包，一键安装；默认商店是 `./store/`，地址随时可改。

> 根目录的 `index.html` 是开发入口（引用 `/src/main.tsx`），不能直接双击；
> 要分发的永远是 `dist/index.html`。

## 2. 能做什么

**画布**（`src/ui/BitGrid.tsx`）

- 每行 8 / 16 / 32 / 64 位可选（64 位即一个 QWORD），支持 MSB / LSB 两种位序显示。
- 空白处横向拖拽：新建字段，自动吸附到整位；拖拽中实时预览合法 / 非法放置。
- 拖动字段主体：整体移动，自动限制在本行内，越界或重叠即变红、松手不生效。
- 拖左右边缘手柄：改位宽。
- 自动适配宽度、50%–200% 缩放、悬停显示字段摘要、双击标题栏外区域清空选择。
- 拖到边缘时画布自动滚动。

**字段**

- 名称、起始位、位宽、类型（flag / uint / int / enum / reserved）、访问权限
  （RW / RO / WO / RC / W1C）、复位值、枚举表、描述。
- 枚举用文本编辑，一行一条：`IDLE=0`；解码和单元格里直接显示枚举名。
- 类型决定配色语义：flag 蓝、uint 青、int 紫、enum 琥珀、reserved 灰斜纹。

**文件夹与地址链**

- 文件夹有名字和基址；文件夹里的位图按**自上而下的顺序**依次占地址，每段
  `rows × bitsPerRow / 8` 字节，4 字节对齐。地址不落盘，随顺序和行数自动算出来。
- 文件夹可折叠，折叠状态记在本地；顶栏「全部折叠 / 全部展开」一次收起所有组，
  寄存器多的时候一屏能扫完。
- 文件夹与位图的操作都走同一套习惯：**单击**选中、**双击名称**或 **F2** 重命名、
  **Enter** 提交 / **Esc** 取消、右键或行尾 **⋯** 出菜单、**Delete** 删除（弹确认框）。
  展开箭头和「＋」是独立按钮，怎么点都不会误触发重命名。
- 键盘可以直接在树上走：`↑ ↓` 换行、`→` 展开 / 进入第一个寄存器、`←` 折叠 / 回上一级、
  `Home / End` 到首尾；焦点行有描边，选中即同步右侧属性面板。

![文件夹行悬停时出现的操作按钮](docs/tree-actions.png)

**在层级之间来回**

右侧属性面板顶部是一条路径：`文件夹 › 寄存器 › 字段`。点寄存器名就回到寄存器属性，
点文件夹名就回到文件夹属性；选中的字段再点一次也能退回去。另外两种更快的走法：

- 点侧栏里的寄存器（哪怕它已经是当前寄存器），右侧立刻回到寄存器属性；
- 点网格左侧那一列（`位号` 表头或 `DW0 / DW1` 行标签），同样回到寄存器属性。

![属性面板顶部的路径](docs/inspector-crumbs.png)
- 侧栏顶部有搜索框：按名字过滤寄存器，组名命中时整组展开，其余只列出匹配项。
- 拖动位图可以换顺序、也能拖进别的文件夹；能放到哪里由规则决定，非法目标会显示
  红色插入线并且不会落下去。
- 位图可以「锁定地址」：锁定后它自己不能拖动，其它位图也不能从它前面拖到后面
  （或反过来）——它是链条上的栅栏，后面的位图从它后面继续排。
- 选中文件夹时右侧是文件夹属性：基址、包含的位图数，以及一张算好的
  「地址分配」清单（地址 / 名称 / 字节数），点标题就能跳过去。
- 改文件夹基址或行数导致某段压到一起时，用红字点名冲突，不会偷偷改别人的地址。

**校验**（`src/model/doc.ts` 的 `validate`）

错误（红）：位段越界、跨行边界、字段重叠、重名、复位值超宽、枚举值超宽。
提醒（黄）：未覆盖的位。状态栏与「检查」页同步显示，点击问题直接跳到对应字段。

**值解码**

- 画布上方的值条接受 `0x… / 0b… / 十进制`，回车即写入寄存器值。
- 「值解码」页是**只读**的：逐字段显示原始位、按当前格式（HEX / DEC / BIN）解析的结果、
  枚举名、与复位值的差异；int 类型按补码解释。要换一个值解析，点页签右上角
  「解析其他值」或按 `Ctrl+K`。
- 位条：32 / 64 个方格按位号排开，点一下就翻转那一位，写芯片调试脚本时很好用。
  方格下沿的细线是所属字段的类型色。

**解析寄存器值**（`Ctrl+K`，`src/ui/ParseDialog.tsx`）

- 只读工具：不写文档、不改值条、不会带进导出的 JSON。需要落到画布上时明确点「写入画布」。
- 单值：`0x00100013`、`32'h00100013`、`0b…`、十进制都认。**前缀已经决定进制**；
  只有「裸数字」（不带任何前缀，如 `100013`）才存在两种读法，这时才出现
  「裸数字按 HEX / 按 DEC」开关，该行的进场标记会写明最终按哪种进制解析。
- 批量：可以整段贴寄存器 dump，一行一个，`名称 = 值` 或 `地址: 值` 都行；
  名称/地址能对上哪个位图，就按哪个位图的字段解释，分组成多张透视表（行 = 输入，列 = 字段）。
  名称比对忽略大小写与首尾空格。
- 名字对不上时**不会**悄悄拿当前位图去解读：该行会列进错误区，写出「没有这个寄存器」
  并按编辑距离给出最接近的名字（「是不是 UART_CTRL？」）；地址对不上则提示
  「没有登记这个地址的位图」。宁可少解析一行，也不给错答案。
- 输入寄存器名前几个字母会出现补全（`↑` `↓` 选择、`Enter` 插入）。补全只在行首的
  寄存器名上触发，已经写到 `=` 后面的值不会被打扰；补全打开时那一行不会被当成错误。

![寄存器名对不上时会报错并给出建议](docs/parse-names.png)
- 每行还会给出「已用 N 位 · 保留 N 位 · 未定义 N 位」，超出寄存器位宽的数值会单独告警。
- 「复制表格」输出 TSV，可直接贴进 Excel / 飞书表格。

**位翻转调试**（工具栏闪电按钮）

- 打开后网格变成「位板」：点任意格子直接翻转该位，不选择、不拖拽。
- 适合对着芯片手册猜寄存器值时做实验；再点一次退出。

**只读分享链接**（顶栏「分享」）

- 整份文档 deflate 压缩后编码进 URL 的 `#` 片段，不上传任何数据。
- 打开链接的人看到只读视图：顶栏下方一条「只读分享视图」提示，编辑入口全部禁用，
  点「接管这份文档」才会把内容落到自己的本地、变成可编辑。
- 打开链接不会覆盖接收方本地已有的文档（只读期间自动保存是关闭的），接管后才写入。
- 同一个标签页里粘贴链接也能生效（监听 `hashchange`）。

**定义商店**（顶栏「商店」，`src/ui/StoreDialog.tsx`）

- 静态协议：`catalog.json` 索引 + `packs/*.json` 定义包；pack 本身就是一份 schema v5
  文档，额外带可选的 `pack` 元数据，所以「商店安装」和「本地导入」读的是同一种文件。
- 默认地址 `./store/` 跟 App 同源；商店弹窗里可以改成公司内网、GitHub Pages 或任意
  静态站点，支持 `?store=` 覆盖，选择记在 `bitmapstudio.store.v1`。
- 安装前依次校验大小、sha256（有就校验）、`parseDoc`、逐位图 `validate`，再按
  「合并 / 替换」导入；替换需要二次确认，只读分享视图里禁用安装。
- 官方商店带 NVMe 1.4 第 4 章示例（SQE / CQE / PRP / SGL / Namespace / Controller List），
  也是「定义包能长什么样」的广告样例。自建与发布流程见 [docs/store.md](docs/store.md)。

![定义商店：官方 NVMe 包与安装入口](docs/store-dialog.png)

![NVMe SQE 的 512 位定义](docs/nvme-sqe.png)

**文档**

- 左侧可建文件夹、可建多个位图（一块寄存器 / 一组寄存器）、复制、重命名、单独导出。
- 删除字段 / 位图 / 文件夹都会先弹确认框；删完可以撤销，地址链自动重排。
- 导入只接受本工具导出的 JSON（`app/schemaVersion/groups/bitmaps` 齐全、v5）；
  其它内容会直接报错，不做猜测或静默修正。
- 120 步撤销 / 重做，1 秒内的同类编辑自动合并为一步。

## 3. 快捷键

| 操作 | 快捷键 |
| --- | --- |
| 新建字段 | `Enter` / 工具栏「新建」 |
| 复制 / 粘贴字段 | `Ctrl+D` / `Ctrl+C` `Ctrl+V` |
| 删除字段 | `Delete` |
| 撤销 / 重做 | `Ctrl+Z` / `Ctrl+Y`（`Ctrl+Shift+Z`） |
| 全选 | `Ctrl+A` |
| 按 1 bit 移动选中字段 | `← →`（`Ctrl` 加速 ×8） |
| 伸缩位宽 | `Shift+← / →`（再加 `Alt` 收缩） |
| 重命名字段 | `F2` |
| 切换底部页签 | 点击页签 |
| 解析寄存器值 | `Ctrl+K` |
| 导出 / 导入 | `Ctrl+S` / `Ctrl+O` |
| 缩放 | `Ctrl+=` / `Ctrl+-` / `Ctrl+0` |
| 帮助 | `F1` 或 `Ctrl+/` |

## 4. 定义商店

商店是纯静态的：一个目录、一份索引、若干 JSON，没有后端、没有账号。

```
public/store/
├── catalog.json          # 索引：包列表 / 版本 / 文件 / sha256
├── catalog.schema.json   # 索引的 JSON Schema
├── packs/
│   └── nvme-1.4-ch4.json # 首个官方包：12 张位图
├── verify.mjs            # 零依赖校验：哈希 / 字段边界 / 引用
└── README.md             # 商店自身的发布说明
```

构建时 Vite 会把 `public/store/` 复制到 `dist/store/`，所以单文件产物旁边多一个
`store/` 目录；把这两个一起发布，默认地址就能直接工作。只发 `index.html` 时，
商店会提示“连不上”，但不影响编辑、导入、导出和分享。

### 4.1 目录格式

```json
{
  "schema": "bitmap-store/1",
  "name": "BitMap Studio 官方定义商店",
  "packs": [
    {
      "id": "nvme-1.4-ch4",
      "name": "NVMe 1.4 · 第 4 章数据结构",
      "version": "2.0.0",
      "summary": "SQE、CQE、PRP、SGL、Namespace/Controller List 的位级定义。",
      "author": "BitMap Studio",
      "license": "MIT",
      "tags": ["nvme", "storage", "pcie", "spec"],
      "file": "packs/nvme-1.4-ch4.json",
      "sha256": "c01dcaf4e35b06ec9dd0347f5ecb7cf6cda168cddd5a3efde913ee304d5637e7",
      "size": 28868,
      "bitmapCount": 12
    }
  ]
}
```

`file` 相对 `catalog.json` 解析，也允许绝对 URL。`sha256` / `size` / `bitmapCount`
可选，但官方目录全部填写，App 会在安装前核对。

### 4.2 发布自己的包

1. App 里画好，导出 JSON。
2. 顶层加 `pack` 元数据：`id / name / version / summary / author / license / source / tags`。
3. 放到 `packs/<id>.json`，在 `catalog.json` 增加一项。
4. 算哈希与大小：

```bash
node -e "const fs=require('fs'),c=require('crypto');const b=fs.readFileSync('packs/vendor-uart.json');console.log(c.createHash('sha256').update(b).digest('hex'), b.length)"
```

5. 校验：`node public/store/verify.mjs`（已接入 `npm test`）。

### 4.3 自建商店

- **同源**：把 `public/store/` 原样放到站点，保持 `./store/`，App 不用改。
- **独立站点**：把 `public/store/` 复制成一个仓库，push 到 Pages / Netlify / Vercel /
  对象存储，在商店弹窗填 `https://你的域名/catalog.json`。
- **跨域**：静态服务器要返回 `Access-Control-Allow-Origin: *`；GitHub Pages / Netlify
  默认允许，nginx / 对象存储通常要手动加。
- **内网**：`http://10.0.0.12/store/catalog.json` 即可，不强制 HTTPS（公网建议 HTTPS）。

完整部署片段、目录字段表、信任边界和版本策略见 [docs/store.md](docs/store.md)。

## 5. 数据结构（schema v5）

```json
{
  "app": "bitmap-studio",
  "schemaVersion": 5,
  "exportedAt": "2026-11-29T02:00:00.000Z",
  "activeId": "bm_x1",
  "groups": [
    { "id": "g_1", "name": "UART", "base": "0x40011000", "items": ["bm_x1"] }
  ],
  "bitmaps": [
    {
      "id": "bm_x1",
      "name": "UART_CTRL",
      "desc": "串口控制寄存器",
      "base": null,
      "bitsPerRow": 32,
      "rows": 1,
      "bitOrder": "msb",
      "value": "0x00100013",
      "fields": [
        { "id": "f_1", "name": "ENABLE", "startBit": 0, "width": 1,
          "type": "flag", "access": "RW", "reset": "0x1", "desc": "模块使能", "enums": "" }
      ]
    }
  ]
}
```

`base: null` 表示跟随即地址链自动排；写成 `"0x40011000"` 就是锁定在这个地址。

设计上的几个硬约束：

- **位置只存 `startBit + width`**，行列、颜色、显示顺序全部派生，避免两份真相。
- **一个字段不允许跨行**：跨寄存器字段没有物理意义，直接判错而不是给个警告。
- **地址不落盘**：位图的地址由「文件夹基址 + 顺序 + 行数」算出来，只有锁定的位图才在
  `base` 里写死，避免两份真相互相打架。
- **导出固定 v5**：`parseDoc()` 校验 3 / 4 / 5 的旧文件（v3/v4 按当前结构解释）；
  但不认识的版本直接报错并给出原因，而不是猜着修——宁可拒绝，也不生成半份错误的寄存器描述。

## 6. 开发

```bash
npm install        # 装依赖（Node 22+）
npm run dev        # Vite 开发服务器，热更新
npm run typecheck  # tsc --noEmit
npm run build      # tsc -b && vite build → dist/index.html（单文件，约 420 KB）
npm test           # 商店校验 + 构建 + jsdom 冒烟 / 端到端 / 面板宽度测试
```

构建产物只有一个文件，`vite-plugin-singlefile` 会把 JS/CSS 全部内联进 `index.html`，
所以可以直接双击、丢内网共享盘、塞进 U 盘，或者放到任意静态托管上。

```
public/store/   官方定义商店：catalog、packs、schema、verify.mjs、README
src/
  model/      纯数据层：类型、位运算、几何、校验、序列化（无 React 依赖）
  store/      useReducer 状态机 + 商店协议（catalog.ts：URL / 拉取 / 哈希 / 校验）
  ui/         BitGrid 画布、Inspector、BottomPanel、Library、对话框、组件库
  styles/     单份主题 CSS（浅色企业工具风）
scripts/
  harness.mjs        jsdom 测试底座（把 dist/index.html 的内联脚本加载进 jsdom）
  smoke.mjs          首屏结构 + 基本编辑（29 项）
  e2e.mjs            位图切换 / 新建 / 模板 / 缩放 / 位序 / 解码 / 解析 / 导入（35 项）
  audit.mjs          CSS 类名与图标覆盖率静态检查
  cdp.mjs            极简 CDP 驱动，用于真实浏览器交互验证
  store-check.mjs    定义商店目录 / 安装 / 错误态的回归脚本（13 项）
  layout-check.mjs   左右面板拖拽 / 键盘微调 / 双击恢复 / 持久化（9 项）
  feature-check.mjs  分享只读链接 / 接管 / 位翻转调试的回归脚本
  tree-check.mjs     文件夹树 / 地址链 / 拖动 / 锁定 / 删除确认 / 折叠 / 搜索 / 行交互 / 层级路径的回归脚本（33 项）
  parse-check.mjs    解析器的单值 / 歧义 / 批量分组 / 名称匹配 / 写入回归脚本
  dump-sample.mjs    从运行中的界面导出一份示例 JSON
```

`npm test` 跑的是「构建 → jsdom 加载真实产物 → 模拟点击/键盘」的链路；测试对的是
`dist/index.html` 本身，所以构建配置坏了测试就会红。真实浏览器回归需要先起一个
带调试端口的 Edge/Chrome（见 `scripts/cdp.mjs` 顶部注释），再由
`node scripts/cdp.mjs scripts/feature-check.mjs` 驱动。

**每次 push 到 `main`**，GitHub Actions 会重新构建、跑完两套测试，再把 `dist/`
发布到 GitHub Pages —— 线上页面永远等于当前 `main` 的源码。

## 7. 已知边界

- 不支持导入 SVD / SystemRDL，也不生成 C 头文件；应用内只认 JSON（要转 C 见
  `examples/json2h.py`，那是外挂脚本，不属于应用功能）。
- 单份文档活在当前浏览器，没有云同步 / 协作。
- 商店是静态 JSON，没有账号、审核与强制签名；`sha256` 可选，只适合“信任你所填地址”的场景。
  企业分发建议在商店外再加 git 审核、CI 校验和内网镜像。
- 默认商店依赖 `dist/store/` 与 `index.html` 一起发布；只分发单个 HTML 时商店不可用，
  但编辑 / 导入 / 导出 / 分享链接都不受影响。
- 分享链接把整份文档塞进 URL：2 个 32 位寄存器约 1.1 KB，位数多了链接会变长
  （超过 6000 字符时对话框会建议改用导出 JSON）。本地 `file://` 打开时，接收方
  需要先拿到同一个 `index.html`。
- 界面只有中文；地址与数值固定用等宽字体。
- 单文件产物约 364 KB（React 生产包 + 全部样式），离线一次性加载。
- 解析器一次最多 50 行；解析结果不写文档，除非点「写入画布」。
