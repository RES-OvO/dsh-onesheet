# OneSheet（dsh-onesheet）

把回答画成「能翻页、能点」的图卡，直接长在对话正文里。一页只讲一个变化，读者点「下一步」
就像跟着图走一遍；点某个方框，那一格会被引用着写进输入框（不发送），你再补一句问题回车。

### 它给了模型什么

- **`show_figure`** —— 收下一张卡：`title` + `steps[]`，每页一句 `say` 加若干元素或一条内联 SVG。
  工具本身不解释内容，只做校验与规范化，画面由面板半边渲染。
- **`card_mode`** —— 开关「图卡模式」：开着时后续回答只用一张卡，话全写进图里，卡外不留正文。
  输入框左下角的「图卡 · 开/关」胶囊和斜杠命令 `/cardmode on|off|status` 改的是同一份状态。

### 两种画法

**元素式（`items`）**：`box` / `arrow` / `text` / `circle`，按 760 宽的坐标系摆。适合几块并排加箭头；
多行文字容易挤，表格、清单、时间线不要用它。

**整图式（`view`）**：一条手写 `<svg viewBox="0 0 760 h">`，用 `data-step` 标「从第几页起出现」、
`data-say` 标「只在这一页说」、`data-dim` 让讲过的淡下去、`data-name` 让这一格可点、
`data-go` 让这一格跳回某一页。渲染前会去掉 `<script>`、`on*=` 和 `javascript:`。

元素式默认**累积**：后面各页只往上加，不挪旧坐标；要换布局就给那一页加 `fresh: true`。

### 数学公式

公式走 KaTeX 的 **HTML + CSS**（CSS 与字体 base64 内嵌，离线可用），字距与字形跟 LaTeX 一致；不再用
浏览器原生 MathML。三个入口：

| 写法 | 落在哪 | 效果 |
| --- | --- | --- |
| `<text data-tex="…">` | SVG | 整行公式，行内尺寸 |
| `<text data-tex="…" data-tex-mode="display">` | SVG | 居中、大一号，铺满画布宽 |
| `$…$` / `$$…$$` | items 的 `t`/`sub`、`say`、`note`、任意 SVG `<text>` 正文 | 行内公式 / 独占一行 |

写美元符号用 `\$`；空公式、首尾空白、跨行的 `$…$` 不当作公式。KaTeX 失败退回内置迷你转换器，再不行保留原文。
代价是体积：`client.js` 359KB → 725KB（字体 base64）。

### 图卡模式是怎么生效的

状态存在 `~/.dsh/onesheet/card-mode.json`。开着时宿主在**每次装配系统提示**时都会把自己塞回去：
一段 `order: 900` 的 section，外加 `system-prompt/assemble` 末尾兜底——所以把这个 preset 用
「complete 段」整体替换也不会再把它弄丢（0.3.2 起）。

模式在每轮开头固定：中途关掉，这一轮仍按开走，下一轮才恢复。

### 卡上还有什么

- 标题行右侧「收起 / 展开」：折成一行，翻页和内容都还在。
- 页脚「地图」：列出这段会话里画过的卡（只列已经渲染过的，不是全会话全量）。
- 颜色走 `--dsw-alias-*`，深色模式不用另画一套。

### 限制

- 图卡模式是**提示词级**约束，不是工具级闸门：漏画了它不会拦你。
- `steps` 1–12 页，每页元素 ≤ 40，单条文字 ≤ 240 字，内联 SVG ≤ 12000 字。
- 宽度按 760 设计；画不下就拆页，别画 1100 让它在窄窗口里被缩小。
- 点击引用走编辑器插入；DSH 结构大改时可能失效，那时退化成复制到剪贴板并在卡底提示。

### 兼容性

需要 DSH 0.2.x、`@deepseek-ai/cordis ~4.1.0`、Node ≥ 20。用到的宿主能力有
`tools` / `systemPrompt.section` / `commands.register` / `connection.registerFetchRoute` /
`slots.register`（`tool.call.toolview` 与 `conversation.chat.node`）——这些不是稳定公开 API，
升级 DSH 后请跑一遍仓库外的 `figkit/browser-check.mjs`。

MIT。
