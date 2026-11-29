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

![默认界面](docs/tree-view.png)

界面分三栏：左侧文件夹树与模板，中间位网格与寄存器值条，右侧属性面板，底部是
字段表 / 值解码 / 校验。文件夹带一个基址，里面的寄存器自上而下推算地址。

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
3. 所有改动自动存进浏览器 localStorage（键 `bitmapstudio.v4`），关掉页面再开还在。
4. 顶栏「导出」得到 JSON：可以在别的机器上「导入」，也可以作为交付物入库。

> 根目录的 `index.html` 是开发入口（引用 `/src/main.tsx`），不能直接双击；
> 要分发的永远是 `dist/index.html`。

## 2. 能做什么

**画布**（`src/ui/BitGrid.tsx`）

- 32 位一行（可选 8 / 16 / 32 列），支持 MSB / LSB 两种位序显示。
- 空白处横向拖拽：新建字段，自动吸附到整位；拖拽中实时预览合法 / 非法放置。
- 拖动字段主体：整体移动，自动限制在本 DW 行内，越界或重叠即变红、松手不生效。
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
- 拖动位图可以换顺序、也能拖进别的文件夹；能放到哪里由规则决定，非法目标会显示
  红色插入线并且不会落下去。
- 位图可以「锁定地址」：锁定后它自己不能拖动，其它位图也不能从它前面拖到后面
  （或反过来）——它是链条上的栅栏，后面的位图从它后面继续排。
- 选中文件夹时右侧是文件夹属性：基址、包含的位图数，以及一张算好的
  「地址分配」清单（地址 / 名称 / 字节数），点标题就能跳过去。
- 改文件夹基址或行数导致某段压到一起时，用红字点名冲突，不会偷偷改别人的地址。

**校验**（`src/model/doc.ts` 的 `validate`）

错误（红）：位段越界、跨 DW 边界、字段重叠、重名、复位值超宽、枚举值超宽。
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

**文档**

- 左侧可建文件夹、可建多个位图（一块寄存器 / 一组寄存器）、复制、重命名、单独导出。
- 删除字段 / 位图 / 文件夹都会先弹确认框；删完可以撤销，地址链自动重排。
- 导入只接受本工具导出的 JSON（`app/schemaVersion/groups/bitmaps` 齐全、v4）；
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

## 4. 数据结构（schema v4）

```json
{
  "app": "bitmap-studio",
  "schemaVersion": 4,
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
- **一个字段不允许跨 DW 行**：跨寄存器字段没有物理意义，直接判错而不是给个警告。
- **地址不落盘**：位图的地址由「文件夹基址 + 顺序 + 行数」算出来，只有锁定的位图才在
  `base` 里写死，避免两份真相互相打架。
- **只认一种格式**：`parseDoc()` 严格校验 schema v4，不认识的输入直接报错并给出原因，
  而不是猜着修——宁可拒绝，也不生成半份错误的寄存器描述。

## 5. 开发

```bash
npm install        # 装依赖（Node 22+）
npm run dev        # Vite 开发服务器，热更新
npm run typecheck  # tsc --noEmit
npm run build      # tsc -b && vite build → dist/index.html（单文件，约 391 KB）
npm test           # 构建 + jsdom 冒烟(29) / 端到端(35) 测试
```

构建产物只有一个文件，`vite-plugin-singlefile` 会把 JS/CSS 全部内联进 `index.html`，
所以可以直接双击、丢内网共享盘、塞进 U 盘，或者放到任意静态托管上。

```
src/
  model/      纯数据层：类型、位运算、几何、校验、序列化（无 React 依赖）
  store/      useReducer 状态机：撤销栈、自动保存、所有编辑动作
  ui/         BitGrid 画布、Inspector、BottomPanel、Library、对话框、组件库
  styles/     单份主题 CSS（浅色企业工具风）
scripts/
  harness.mjs        jsdom 测试底座（把 dist/index.html 的内联脚本加载进 jsdom）
  smoke.mjs          首屏结构 + 基本编辑（29 项）
  e2e.mjs            位图切换 / 新建 / 模板 / 缩放 / 位序 / 解码 / 解析 / 导入（35 项）
  audit.mjs          CSS 类名与图标覆盖率静态检查
  cdp.mjs            极简 CDP 驱动，用于真实浏览器交互验证
  feature-check.mjs  分享只读链接 / 接管 / 位翻转调试的回归脚本
  tree-check.mjs     文件夹树 / 地址链 / 拖动 / 锁定 / 删除确认的回归脚本
  parse-check.mjs    解析器的单值 / 歧义 / 批量分组 / 名称匹配 / 写入回归脚本
  dump-sample.mjs    从运行中的界面导出一份示例 JSON
```

`npm test` 跑的是「构建 → jsdom 加载真实产物 → 模拟点击/键盘」的链路；测试对的是
`dist/index.html` 本身，所以构建配置坏了测试就会红。真实浏览器回归需要先起一个
带调试端口的 Edge/Chrome（见 `scripts/cdp.mjs` 顶部注释），再由
`node scripts/cdp.mjs scripts/feature-check.mjs` 驱动。

**每次 push 到 `main`**，GitHub Actions 会重新构建、跑完两套测试，再把 `dist/`
发布到 GitHub Pages —— 线上页面永远等于当前 `main` 的源码。

## 6. 已知边界

- 不支持导入 SVD / SystemRDL，也不生成 C 头文件；应用内只认 JSON（要转 C 见
  `examples/json2h.py`，那是外挂脚本，不属于应用功能）。
- 单份文档活在当前浏览器，没有云同步 / 协作。
- 分享链接把整份文档塞进 URL：2 个 32 位寄存器约 1.1 KB，位数多了链接会变长
  （超过 6000 字符时对话框会建议改用导出 JSON）。本地 `file://` 打开时，接收方
  需要先拿到同一个 `index.html`。
- 界面只有中文；地址与数值固定用等宽字体。
- 单文件产物约 364 KB（React 生产包 + 全部样式），离线一次性加载。
- 解析器一次最多 50 行；解析结果不写文档，除非点「写入画布」。
