# Third-Party Notices

`dsh-onesheet` 自己按 MIT 发布（见 `LICENSE`）。

但 `client.js` **内联**了第三方的代码与字体资源，所以发布包里必须随附这一份声明。

## KaTeX 0.16.11

- 上游：https://github.com/KaTeX/KaTeX
- 站点：https://katex.org
- 许可证：MIT
- 内联位置：`client.js` 里的 `KATEX_JS`（压缩后的 KaTeX 运行时）与 `KATEX_CSS`（KaTeX 样式表）
- 用途：把 LaTeX 源码渲染成 HTML + MathML，供 `show_figure` 的卡片与 SVG 里的 `<text data-tex>` 使用

```
The MIT License (MIT)

Copyright (c) 2013-2020 Khan Academy and other contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## KaTeX 字体（20 个 `KaTeX_*.woff2`，以 base64 内联在 `KATEX_CSS` 里）

- 上游：https://github.com/KaTeX/KaTeX/tree/main/dist/fonts （字形源自 https://github.com/KaTeX/katex-fonts）
- 许可证：SIL Open Font License 1.1（全文见 https://openfontlicense.org/open-font-license-official-text/ 与上游仓库的 `LICENSE`）
- 来源说明：这些字形由 Computer Modern / Latin Modern 家族转换而来，作为 KaTeX 发行版的一部分以 OFL 1.1 分发

SIL OFL 1.1 要求：字体（含内联后的字形数据）可以随软件分发，但必须保留上述版权与许可声明，且不得单独以「字体产品」名义售卖。本文件即该声明的保留位置。

## 升级时怎么办

换 KaTeX 版本时，`KATEX_JS` / `KATEX_CSS` 会一起被替换。此时请同步：

1. 本文件里的版本号（`0.16.11`）与字体数量（20）；
2. 若上游 `LICENSE` 有变动，更新上面的 MIT 正文。

`figkit/check-cards.mjs` 会做静态体检，但**不**校验本文件与内联资源是否同步 —— 升级 KaTeX 时请手动核对一次。
