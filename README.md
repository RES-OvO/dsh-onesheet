# OneSheet · 图卡

> Draw paged, clickable diagrams right inside a DSH conversation. (中文文档在下面)

在 DSH 对话的正文流里画「能翻页、能点」的图卡：一页只讲一个变化，点「下一步」就像跟着图走一遍。
点方框会把那一格引用进输入框（不直接发送）；每张卡的页脚有「地图」入口，能列出这段会话里画过的卡。

![示例卡](./docs/card.png)

*一张卡：一页一个变化，黄圈只圈当前这一步，页脚有「地图」入口；点方框会把那一格引用进输入框。*

![图卡模式开关](./docs/pill.png)

*输入框左下角的「图卡 · 开/关」胶囊，点一下就切。*

## 安装

```bash
# 在 DSH 里装（推荐，profile 里会写成 link 或依赖）
dsh plugin add dsh-onesheet

# 或者从本地开发目录装
dsh plugin add "link:/path/to/onesheet"
```

装完 `plugin_manager` 里应能看到 `dsh-onesheet`，工具列表里出现 `show_figure` 与 `card_mode`。
宿主改动（`index.js`）要重启 DSH 才生效；面板改动（`client.js`）刷新页面即可。

## 5 行上手

```json
{ "title": "启动.bat 现在是怎么跑起来的", "w": 760, "h": 180,
  "steps": [
    { "say": "双击之后，cmd 先按 GBK 读这个文件。", "items": [
      { "k": "box", "x": 20, "y": 20, "w": 200, "h": 76, "t": "双击 启动.bat", "ring": true } ] }
  ] }
```

调用 `show_figure(scene)`。`say` 是这一页唯一那句话；`items` 里的元素画在 760 宽的坐标系里。

## 图卡模式是"每轮都在"的

开关打开后，宿主在**每次装配 system prompt 时**都会把那段要求放进去（动态 section + 装配末尾兜底，见 `index.js` 的 `ensureModeSection`）。之前的 0.3.x 只挂了一个静态 section，遇到把这个 preset 用 "complete 段" 整体替换时那段会消失——0.3.2 起不会了。

## 收起一张卡

每张卡标题行右侧有「收起 / 展开」。收起的卡只剩一行标题，长会话里可以把自己不用的卡折起来，翻页和内容都还在，点「展开」原样回来。

## 数学公式（LaTeX）

公式用 KaTeX 的 **HTML + CSS** 排版（CSS 与 20 个字体都以 base64 内嵌，离线也有 Computer Modern），
不是浏览器原生 MathML —— 字距、分数线、根号、求和上下限都和 LaTeX 一致。

### 整行公式（SVG）

```html
<!-- 行内尺寸 -->
<text x="30" y="100" data-tex="\sum_{i=1}^{n} x_i^2=\frac{n(n+1)(2n+1)}{6}" style="font:16px serif">…</text>

<!-- 居中、大一号 -->
<text x="30" y="160" data-tex="\int_0^1 f(x)\,dx" data-tex-mode="display" style="font:16px serif">…</text>
```

### 文字里写 $…$（更省事）

items 的 `t` / `sub`、每页的 `say` / `note`、以及任意 SVG `<text>` 的正文都认：

```js
{ k: "box",  t: "质能方程 $E=mc^2$", sub: "c 是光速" }
{ k: "text", t: "设 $\sqrt{2}\approx 1.414$，而 $\frac{1}{2}$ 是一半" }
{ k: "text", t: "$$\sum_{i=1}^{n} i=\frac{n(n+1)}{2}$$" }   // 独占一行的 display
```

矩阵、分式、求和上下限、希腊字母、`\begin{pmatrix}` 等都可用。要写真正的美元符号就转义成 `\$`；
空公式、首尾带空白、跨行的 `$…$` 会被当成普通文字（防止「价格 $5 到 $9」这种误判）。
KaTeX 解析失败时退回自带的极简转换器，再不行就保留原文字。

## 点击与悬停

带 `data-name` 的格子既会**悬停高亮**（SVG 描边变黄、items 边框变黄 + 手型光标），也会**可点击**：

- 点一下 = 把 `@图卡《标题》第 N 页 · 那一格的名字` 写进输入框（**不发送**），卡底状态行会提示「已放进输入框」；
- 输入框里再补你的问题，回车才发出去。

要给格子加这个能力，在 SVG 里写 `data-name="名字"`（items 模式写 `"name"`）。
## 表格类内容：用行网格算坐标

表格、清单、时间线这类"一行一行"的内容，别用 `items` 让引擎自己排（会挤），也别手敲 y。
用仓库里的 `figkit/layout.mjs` 先算：

```bash
node figkit/layout.mjs 3,4,2      # 三段、行数 3/4/2，打印每段每行的 y 和总高
node figkit/layout.mjs --svg-file <文件>   # 体检已有内联 SVG：同一行高文字重叠 / 越界
```

默认网格：行高 26、段标题 +20、段间距 20、段内边距 12、左右边距 30。
段高 = 行数×26 + 24（有段标题再 +20），整张卡高 = 各段之和 + 段间距 + 上下边距。
## 一块一页

图里有几个块 / 几个结论，就分几页：一块一页、`ring` 跟着当前页走。
三个块挤在一页里，读者一次要接三个结论，等于没讲——`check-cards.mjs` 会把「只有一页却塞了 ≥3 个块」判成问题。

## 两种画法

**A. 元素式**（`items`）

| k | 字段 | 说明 |
| --- | --- | --- |
| `box` | `x y w h t sub ring` | 方框；`ring:true` = 这一页给它套黄圈 |
| `arrow` | `x1 y1 x2 y2` | 直线箭头（前面各页的箭头会累积） |
| `text` | `x y w h t` | 纯文字块 |
| `circle` | `x y r t` | 圆点 |

**B. 整图式**（顶层 `view`，旧名 `svg`，≤12000 字）

一条 `<svg viewBox="0 0 760 h">`，用 `data-step` / `data-say` 控制每样东西第几页出现：

- `data-step="3"` —— 从第 3 页起一直在；`data-step="2-3"` —— 只在 2–3 页
- `data-say="3"` —— 只在第 3 页出现（翻过去就隐藏，不再变淡）
- `data-dim="2"` —— 从第 3 页起淡到 32%（讲完的历史留个影子）
- `data-name="8255"` —— 这一组可点；点击回传里带 `element: "8255"`
- `data-go="2"` —— 点它跳回第 2 页

渲染前会去掉 `<script>`、`on*=` 和 `javascript:`。颜色用 `--dsw-alias-*` 变量，深色模式自动适配。

## 尺寸与密度

- 宽度按 **760** 设计（对话列就这么宽），不要画 1100 让别人帮你缩小；画不下就拆页。
- 高度按内容给，别留大片空白；一页 6–7 行文字 + 一个小图比较合适。
- 默认**累积**：后面各页只往上加东西，不要挪已有坐标（挪了会叠重影）。要换布局给那一页加 `"fresh": true`。
- `steps` 1–12 页；每页元素 ≤ 40。
- 顶层 `sub` 会顶掉工具行标题（参数按字母序，`sub` 在 `title` 前），**通常别传**。

## 点起来的规矩

- 点框 → 卡底出现引用，并插入输入框（`insertIntoComposer`，不发送）。
- 点空白 → 只回页号。
- 收到 `figure_click` 时的接话顺序：先认位置 → 再讲那一格（一两句）→ 停住。

## 图卡模式开关

- 输入框左下角有「图卡 · 开/关」胶囊：点它切模式，状态存在 `~/.dsh/onesheet/card-mode.json`。
- 开着时，宿主往系统提示里加一段：本轮回答只用一张卡、话全写进图里。
- 也可以敲斜杠命令：`/cardmode on|off|status`。
- 模式在**每轮开头**固定：中途关掉，这一轮仍按开走。

## 已知限制

- 每轮开头读一次模式；中途切换下一轮才生效。
- 地图只列「已经渲染到页面过」的卡，不是全会话全量。
- 点击引用走的是编辑器插入；DSH 结构大改时可能失效（会退化成复制到剪贴板并在卡底提示）。

## 兼容性

- 需要 DSH 0.2.x（`peerDependencies` 里是 `@deepseek-ai/cordis ~4.1.0`）。
- 用到的宿主能力：`tools` / `systemPrompt.section` / `commands.register` / `connection.registerFetchRoute` / `slots.register`（`tool.call.toolview`）。
  这些不是稳定公开 API，升级 DSH 后请跑一遍 `browser-check`。

## 开发

插件本体之外还有一个开发工作区（仓库外的 `figkit/`）：场景样例、静态体检 `check-cards.mjs`、浏览器验收 `browser-check.mjs`。

```bash
node figkit/check-cards.mjs                        # 静态体检：内联 SVG + 场景文件
node figkit/browser-check.mjs --port 51539 \
  --shot docs/card.png --shot-pill docs/pill.png   # 真浏览器验收（会顺便出 README 截图）
```

`browser-check.mjs` 会自己签一个 `dsh-auth-*` cookie 进本机 GUI，断言卡片渲染、翻页、地图、胶囊、窄窗；
它依赖本机 `~/.dsh/.credentials.yaml` 和 Windows 上的 Edge，**普通用户不需要运行**。

## 许可

MIT，见 [LICENSE](./LICENSE)。
