/**
 * figure-kit · client half
 *
 * 把 show_figure 的调用画成对话里的一张卡：一页一个变化，点「下一步」往后走，
 * 点图的任意地方就把「我现在看到第几页」送回会话。
 *
 * 画法：场景坐标系（默认 760×300）+ 按容器实际宽度缩放；元素用绝对定位，
 * 箭头用一条 SVG 铺在底层。颜色全部走 --dsw-alias-* token，深浅色自动跟随。
 */
window.__ModuleLoader__.load({
  id: 'dsh-onesheet',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useMemo, useRef, useState } = React

    const SLOT = 'tool.call.toolview'
    const CHAT_SLOT = 'conversation.chat.node'
    const TOOL = 'show_figure'

    //#region 场景读取（参数可能是 lazy view、JSON 文本或已解析对象）

    function parseMaybe(value) {
      if (typeof value !== 'string') return value
      const trimmed = value.trim()
      if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
        try {
          return JSON.parse(trimmed)
        } catch {
          return value
        }
      }
      return value
    }

    function readField(args, name) {
      if (args === undefined || args === null) return undefined
      if (typeof args === 'string') return parseMaybe(readField(JSON.parse(args), name))
      if (typeof args !== 'object') return undefined
      // 结算后的 lazy view 自带一份解析好的整个对象。
      const whole = args.sealed === true ? args.object : undefined
      if (whole && typeof whole === 'object') {
        const own = whole[name]
        if (own !== undefined) return own
      }
      if (typeof args.text === 'function') {
        try {
          const text = args.text(name)
          if (text !== undefined) return parseMaybe(text)
        } catch {}
      }
      if (typeof args.value === 'function') {
        try {
          const value = args.value(name)
          if (value !== undefined) return Array.isArray(value) && value.length === 1 ? value[0] : value
        } catch {}
      }
      return args[name]
    }

    function readScene(block) {
      if (!block || typeof block !== 'object') return undefined
      try {
        if (typeof window !== 'undefined' && !window.__fkProbe) {
          window.__fkProbe = true
          const a = block.args
          console.log(
            'fk-block', Object.keys(block).join(','), 'args=', a && typeof a, a && Object.keys(a).join(','),
            'value=', a && typeof a.value, 'text=', a && typeof a.text, 'get=', a && typeof a.get,
            'sampleTitle=', a && typeof a.text === 'function' ? a.text('title') : undefined,
            'sampleTitleValue=', a && typeof a.value === 'function' ? a.value('title') : undefined,
          )
        }
      } catch {}
      const steps = readField(block.args, 'steps') || readField(block.argsRaw, 'steps')
      if (!Array.isArray(steps) || steps.length === 0) return undefined
      return {
        title: readField(block.args, 'title') || '图',
        sub: readField(block.args, 'sub') || '',
        w: Number(readField(block.args, 'w')) || 760,
        h: Number(readField(block.args, 'h')) || 300,
        // 顶层整图：新名字 view，兼容旧名字 svg（原始参数就在 block.args 里，卡直接读参数）
        svg: readField(block.args, 'view') || readField(block.args, 'svg') || '',
        steps: steps.filter((step) => step && typeof step === 'object'),
      }
    }

    //#endregion

    //#region 样式（只注入一次，卸载时摘掉）

    const CSS = `
.fk-card{border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);border-radius:16px;padding:18px 20px 14px;margin:6px 0;box-sizing:border-box}
.fk-head{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}
.fk-title{font-size:15px;font-weight:700;color:var(--dsw-alias-label-primary);line-height:1.4}
.fk-sub{font-size:12.5px;color:var(--dsw-alias-label-secondary)}
.fk-fold{margin-left:auto;padding:2px 9px;border-radius:99px;border:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-secondary);font:11px/1.5 system-ui;cursor:pointer;opacity:.75}
.fk-fold:hover{opacity:1;border-color:#f5c74a;color:var(--dsw-alias-label-primary)}
.fk-collapsed{padding-top:14px!important;padding-bottom:14px!important}
.fk-collapsed .fk-stage,.fk-collapsed .fk-say,.fk-collapsed .fk-foot,.fk-collapsed .fk-hint,.fk-collapsed .fk-map-row{display:none!important}
.fk-stage{position:relative;width:100%;margin-top:12px}
.fk-item{position:absolute;box-sizing:border-box;animation:fk-in .34s ease-out both}
.fk-box{border:0 solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-layer-2);display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:0 6px;overflow:visible}
.fk-box[data-state="wrong"]{border-color:var(--dsw-alias-state-error-primary)!important;border-style:dashed}
.fk-box[data-state="wrong"] .fk-t,.fk-box[data-state="wrong"] .fk-subt{color:var(--dsw-alias-state-error-primary)}
.fk-box[data-state="missing"]{border-style:dashed!important;border-color:var(--dsw-alias-border-l2)!important;background:transparent!important}
.fk-box[data-state="missing"] .fk-t,.fk-box[data-state="missing"] .fk-subt{color:var(--dsw-alias-label-secondary)!important}
.fk-box[data-ring="1"]::after{content:"";position:absolute;inset:var(--fk-ring-inset,-6px);border:var(--fk-ring-width,2.5px) solid #f5c74a;border-radius:var(--fk-ring-radius,16px);pointer-events:none;animation:fk-breathe 1.8s ease-in-out infinite}
@keyframes fk-breathe{0%,100%{opacity:1}50%{opacity:.5}}
.fk-t{color:var(--dsw-alias-label-primary);font-weight:700;line-height:1.3;white-space:pre-wrap;word-break:break-word}
.fk-subt{color:var(--dsw-alias-label-secondary);line-height:1.3;margin-top:3px}
.fk-text{color:var(--dsw-alias-label-primary);line-height:1.4;white-space:pre-wrap}
.fk-circle{position:absolute;border-radius:50%;border:1px solid var(--dsw-alias-border-l2);display:flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2)}
.fk-circle[data-ring="1"]{border-color:#efc252;box-shadow:0 0 0 4px color-mix(in srgb,#efc252 22%,transparent)}
.fk-svg .fk-anim{transition:opacity .22s ease,transform .22s ease}
/* note */
.fk-svg [data-note-for]{display:none}
.fk-svg [data-note-for=""]{display:block}
.fk-svg [data-name],.fk-svg [data-go]{cursor:pointer}
.fk-box[data-name],.fk-box[data-go]{cursor:pointer}
.fk-box[data-name]:hover,.fk-box[data-go]:hover{border-color:#f5c74a!important;box-shadow:0 0 0 2px rgba(245,199,74,.35)}
    .fk-svg [data-name]:hover>rect,.fk-svg [data-go]:hover>rect{stroke:#f5c74a!important;stroke-width:2.2!important}
    .fk-svg [data-name]:hover,.fk-svg [data-go]:hover{filter:brightness(.97);outline:2px dashed #f5c74a;outline-offset:2px}
    .fk-svg [data-name]:hover,.fk-svg [data-go]:hover{filter:brightness(.985)}
.fk-quote{margin-top:10px;padding:8px 10px;border:1px dashed var(--dsw-alias-border-l2);border-radius:8px;font-size:13px;line-height:1.5;white-space:pre-wrap;color:var(--dsw-alias-label-primary);user-select:text}
    .fk-svg [data-name].fk-sel>rect{stroke-width:2.6}
.fk-svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.fk-svg svg{width:100%;height:auto;display:block}
.fk-arrows{display:block;overflow:visible;pointer-events:none}
.fk-stage[data-svg="1"]{height:auto!important}
.fk-stage[data-svg="1"] .fk-svg{position:relative;inset:auto;height:auto}
.fk-caret{display:inline-block;color:var(--dsw-alias-brand-primary);animation:fk-blink .9s steps(2,start) infinite}
@keyframes fk-blink{0%,100%{opacity:.15}50%{opacity:.9}}
@keyframes fk-in{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:none}}
.fk-stage[data-svg="1"] .fk-svg svg{animation:fk-in .32s ease-out both}
.fk-svg .rise{animation:fk-in .4s ease-out both}
.fk-say{margin-top:16px;font-size:15px;line-height:1.6;min-height:1.6em;color:var(--dsw-alias-label-primary)}
.fk-n{color:var(--dsw-alias-brand-primary);font-weight:600;margin-right:8px;font-variant-numeric:tabular-nums}
.fk-note{margin-top:4px;font-size:12.5px;line-height:1.6;color:var(--dsw-alias-label-secondary)}
.fk-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:16px;padding-top:12px;border-top:1px solid var(--dsw-alias-border-l1)}
.fk-dots{display:flex;align-items:center;gap:9px}
.fk-doc{background:var(--dsw-alias-bg-layer-1)!important;border:1px solid var(--dsw-alias-border-l1)!important;border-radius:16px!important;box-shadow:none!important;padding:20px 22px!important}
.fk-doc .fk-title{font-size:15px!important;font-weight:600!important}
.fk-doc .fk-sub{margin-top:2px}
.fk-doc .fk-say{margin-top:12px!important}
.fk-doc .fk-foot{margin-top:14px!important;border-top:0!important;padding-top:0!important}
.fk-doc .fk-dot{width:5px!important;height:5px!important;opacity:.55}
.fk-doc .fk-btn{font-size:12px!important;padding:4px 10px!important;background:transparent!important;border-color:transparent!important}
.fk-doc .fk-map-btn{position:fixed;right:16px;top:64px;z-index:2147482998;padding:7px 12px;border-radius:99px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:12px/1.3 system-ui;box-shadow:0 6px 18px rgba(0,0,0,.14);cursor:pointer}
.fk-map-btn:hover{border-color:#f5c74a}
.fk-map{position:fixed;right:16px;top:104px;z-index:2147482999;width:290px;max-height:62vh;overflow:auto;padding:10px;border-radius:14px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);box-shadow:0 10px 30px rgba(0,0,0,.18);font:12px/1.5 system-ui;color:var(--dsw-alias-label-primary)}
.fk-map h4{margin:0 0 8px;font:600 12px/1.4 system-ui;color:var(--dsw-alias-label-secondary)}
.fk-map ol{margin:0;padding:0;list-style:none}
.fk-map li{padding:6px 8px;border-radius:8px;cursor:pointer;display:flex;gap:8px;align-items:baseline}
.fk-map li:hover{background:var(--dsw-alias-bg-layer-2)}
.fk-map li>b{color:var(--dsw-alias-label-secondary);font-weight:600;min-width:16px}
.fk-map li>span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fk-mode{position:fixed;left:16px;bottom:52px;z-index:5;pointer-events:auto;padding:4px 10px;border-radius:99px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font:12px/1.4 system-ui;cursor:pointer}
.fk-mode:hover{border-color:#f5c74a}
.fk-mode-hint{position:fixed;left:16px;bottom:92px;z-index:6;max-width:300px;padding:6px 10px;border-radius:10px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);font:12px/1.5 system-ui;box-shadow:0 6px 18px rgba(0,0,0,.08);opacity:0;transition:opacity .2s ease;pointer-events:none}
.fk-mode-on{border-color:#f5c74a;color:#8a6a12;background:color-mix(in srgb,#f5c74a 14%,var(--dsw-alias-bg-layer-1))}
.fk-link{margin-left:auto;padding:2px 8px;border-radius:99px;border:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-secondary);font:12px/1.4 system-ui;cursor:pointer}
.fk-link:hover{border-color:#f5c74a;color:var(--dsw-alias-label-primary)}
.fk-map li>i{font-style:normal;color:var(--dsw-alias-label-secondary);opacity:.8}
@media (max-width:640px){.fk-mode{left:8px;bottom:10px;font-size:11px;padding:3px 8px}.fk-mode-hint{left:8px;bottom:46px;max-width:70vw}}
.fk-hint{display:none}
.fk-dot{width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-border-l2);border:0;padding:0;cursor:pointer;transition:background .25s,transform .25s}
.fk-dot[data-on="1"]{background:var(--dsw-alias-brand-primary);transform:scale(1.3)}
.fk-btn{border:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-primary);border-radius:9px;font-size:13px;line-height:1;padding:7px 15px;cursor:pointer}
.fk-btn:hover:not(:disabled){border-color:var(--dsw-alias-border-l2)}
.fk-btn:disabled{opacity:.35;cursor:default}
.fk-status{margin-top:8px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.fk-hint{margin-top:6px;font-size:12px;color:var(--dsw-alias-label-secondary);text-align:center;opacity:.7}
.fk-row{display:flex;align-items:center;gap:8px;padding:4px 2px;font-size:13px;color:var(--dsw-alias-label-secondary)}
.fk-status[data-tone="ok"]{color:var(--dsw-alias-state-success-primary)}
.fk-status[data-tone="bad"]{color:var(--dsw-alias-state-error-primary)}
.fk-page{font-size:12px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
@media (prefers-reduced-motion: reduce){.fk-item,.fk-box[data-ring="1"]::after{animation:none}}
`

    function installStyle() {
      const el = document.createElement('style')
      el.dataset.figureKit = '1'
      el.textContent = CSS
      document.head.appendChild(el)
      return el
    }

    //#endregion

    const PAGE_CACHE = new Map()

    const DEMO = {
      title: '图卡自检',
      sub: '没有真实参数时显示这张，用来检查渲染',
      w: 760,
      h: 300,
      steps: [
        {
          say: '第一步：把一块板子摆上来。',
          items: [{ k: 'box', x: 40, y: 60, w: 200, h: 80, t: '主控', sub: 'MCU', ring: true }],
        },
        {
          say: '第二步：第二条线接过来。',
          items: [
            { k: 'box', x: 40, y: 60, w: 200, h: 80, t: '主控', sub: 'MCU' },
            { k: 'box', x: 420, y: 150, w: 200, h: 80, t: '驱动', ring: true },
            { k: 'arrow', x1: 240, y1: 110, x2: 420, y2: 180 },
          ],
        },
        {
          // fresh:true —— 这一页换布局重画，前两页的框和箭头都不该再出现
          fresh: true,
          say: '第三步：换一张画布重画（fresh:true），前面那两格不会留在下面。',
          items: [
            { k: 'box', x: 40, y: 150, w: 300, h: 70, t: '电源', sub: 'fresh 之后的左格' },
            { k: 'box', x: 420, y: 150, w: 300, h: 70, t: '负载', sub: '只圈这一格', ring: true },
          ],
        },
      ],
    }

    function Item(props) {
      const { item, width, height, scale, onPick } = props
      if (!item || typeof item !== 'object') return null
      // 字号和几何用同一个比例：场景现在是按 760 宽设计的（与参考卡 1100 等比换算过），
      // 所以 u 直接等于 scale。以前这里是 width/1100，导致框被放大而字没放大，字明显偏小。
      const u = scale > 0 ? scale : width / 760
      if (item.k === 'arrow') {
        return null
      }
      if (item.k === 'circle') {
        const d = Math.max(8, (Number(item.r) || 12) * 2) * scale
        return h('div', {
          className: 'fk-circle fk-item',
          'data-ring': item.ring ? '1' : '0',
          'data-name': item.name || item.t || undefined,
          style: {
            left: Number(item.x) * scale,
            top: Number(item.y) * scale,
            width: d,
            height: d,
            fontSize: `${13 * u}px`,
          },
        }, item.t || '')
      }
      const style = {
        left: Number(item.x) * scale,
        top: Number(item.y) * scale,
        width: Math.max(8, Number(item.w || 120) * scale),
        height: Math.max(8, Number(item.h || 44) * scale),
        fontSize: `${15 * u}px`,
        borderRadius: `${12 * u}px`,
        borderWidth: `${2 * u}px`,
        cursor: item.k === 'box' ? 'pointer' : 'default',
      }
      const pick = (event) => {
        event.stopPropagation()
        if (typeof onPick === 'function') onPick(item.name || item.t || item.sub || '')
      }
      // 只有方框算「有身份的东西」，能点；文字和水印只是旁白，点了不该往回发消息
      if (item.k === 'text') {
        return h('div', { className: 'fk-text fk-item', style }, item.t || '')
      }
      return h(
        'div',
        {
          className: 'fk-box fk-item',
          'data-ring': item.ring ? '1' : '0',
          'data-state': item.state === 'wrong' || item.state === 'missing' ? item.state : undefined,
          style: {
            ...style,
            '--fk-ring-inset': `${-4 * u}px`,
            '--fk-ring-width': `${3.5 * u}px`,
            '--fk-ring-radius': `${15 * u}px`,
          },
          onClick: pick,
        },
        h('div', { className: 'fk-t' }, item.t || ''),
        item.sub ? h('div', { className: 'fk-subt', style: { fontSize: `${12 * u}px`, marginTop: `${3 * u}px` } }, item.sub) : null,
      )
    }

    function Arrows(props) {
      const { items, w, h: sceneHeight, scale } = props
      const arrows = (items || []).filter((item) => item && item.k === 'arrow')
      if (arrows.length === 0) return null
      // 箭头按场景坐标 1:1 画到像素上（宽高都用场景尺寸 × scale），
      // 不能用「铺满当前 stage」的方式，否则 stage 被裁短时箭头会被纵向压扁。
      const s = Number(scale) || 0
      // 粗细分两级：线条按参考卡 2px、箭头尖按参考卡 9px，都换算成场景单位（R 单位/参考单位）。
      const R = Number(w) / 1100
      return h(
        'svg',
        {
          className: 'fk-arrows',
          viewBox: `0 0 ${w} ${sceneHeight}`,
          style: { position: 'absolute', left: 0, top: 0, width: w * s, height: sceneHeight * s },
        },
        h(
          'defs',
          null,
          h(
            'marker',
            {
              id: 'fk-arrowhead',
              viewBox: '0 0 10 10',
              refX: '9',
              refY: '5',
              markerWidth: String(9 * R),
              markerHeight: String(9 * R),
              markerUnits: 'userSpaceOnUse',
              orient: 'auto-start-reverse',
            },
            h('path', { d: 'M 0 0 L 10 5 L 0 10 z', fill: 'var(--dsw-alias-label-secondary)' }),
          ),
        ),
        arrows.map((item, index) =>
          h('line', {
            key: index,
            x1: item.x1,
            y1: item.y1,
            x2: item.x2,
            y2: item.y2,
            stroke: 'var(--dsw-alias-label-secondary)',
            strokeWidth: String(2 * R),
            markerEnd: 'url(#fk-arrowhead)',
          }),
        ),
      )
    }

    /** 卡片高度跟着内容走：取所有页里最低的那个元素，别留一大片空白。 */
    function cleanSvg(raw) {
      return String(raw || '')
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, '')
        .replace(/\son[a-z]+\s*=\s*'[^']*'/gi, '')
        .replace(/javascript:/gi, '')
    }

    /**
     * 场景级 SVG 的分步显隐（照 vibe-learning 的约定）：
     *   data-step="3"    = 从第 3 页起一直在
     *   data-step="2-3"  = 只在第 2 到第 3 页
     *   data-say="3"     = 只在第 3 页出现；翻过去就隐藏（想常驻请用 data-step）
     * 没标这两个属性的元素一直都显示（相当于第 1 页起）。
     */
    /**
     * 极简 TeX → MathML（零依赖）：支持 _{}/^{}、\frac{}{}、\sqrt{}、\text{}，
     * 以及常用符号（\cdot \times \pm \Delta \mu \Omega \le \ge \approx \sum \int）。
     * 用法：SVG 里写 <text data-tex="V_{out}=A\cdot V_{os}">…</text>，渲染时换成 MathML。
     */
    function texToMathML(raw) {
      const GREEK = {
        alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', theta: 'θ', lambda: 'λ', mu: 'μ',
        pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φ', omega: 'ω', Delta: 'Δ', Omega: 'Ω', Sigma: 'Σ',
      }
      const SYMBOL = {
        cdot: '·', times: '×', pm: '±', mp: '∓', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠',
        approx: '≈', sim: '∼', propto: '∝', to: '→', rightarrow: '→', leftarrow: '←', infty: '∞',
        partial: '∂', nabla: '∇', degree: '°', circ: '∘', sum: '∑', int: '∫', prod: '∏',
      }
      const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

      function readGroup(st) {
        while (st.i < st.src.length && /\s/.test(st.src[st.i])) st.i += 1
        if (st.src[st.i] === '{') {
          st.i += 1
          const from = st.i
          let depth = 1
          while (st.i < st.src.length && depth > 0) {
            if (st.src[st.i] === '{') depth += 1
            else if (st.src[st.i] === '}') depth -= 1
            if (depth > 0) st.i += 1
          }
          const inner = st.src.slice(from, st.i)
          st.i += 1
          return inner
        }
        if (st.src[st.i] === '\\') {
          const m = /^\\[a-zA-Z]+/.exec(st.src.slice(st.i))
          if (m) { st.i += m[0].length; return m[0] }
        }
        const ch = st.src[st.i] || ''
        st.i += ch ? 1 : 0
        return ch
      }

      function parse(text) {
        const st = { i: 0, src: String(text || "") }
        const nodes = []
        let last = -1
        const wrap = (inner) => {
          const out = parse(inner)
          return out.length === 1 ? out[0] : '<mrow>' + out.join('') + '</mrow>'
        }
        const attach = (tag, inner) => {
          const body = wrap(inner)
          if (last >= 0) {
            nodes[last] = '<' + tag + '>' + nodes[last] + body + '</' + tag + '>'
          } else {
            nodes.push('<' + tag + '><mrow></mrow>' + body + '</' + tag + '>')
            last = nodes.length - 1
          }
        }
        while (st.i < st.src.length) {
          const ch = st.src[st.i]
          if (ch === '_') { st.i += 1; attach('msub', readGroup(st)); continue }
          if (ch === '^') {
            st.i += 1
            const body = wrap(readGroup(st))
            if (last >= 0 && nodes[last].indexOf('<msub>') === 0) {
              nodes[last] = nodes[last].replace('<msub>', '<msubsup>').replace('</msub>', body + '</msubsup>')
            } else if (last >= 0) {
              nodes[last] = '<msup>' + nodes[last] + body + '</msup>'
            } else {
              nodes.push('<msup><mrow></mrow>' + body + '</msup>')
              last = nodes.length - 1
            }
            continue
          }
          if (ch === '\\') {
            const m = /^\\[a-zA-Z]+/.exec(st.src.slice(st.i))
            if (m) {
              const name = m[0].slice(1)
              st.i += m[0].length
              if (name === 'frac') {
                const a = readGroup(st)
                const b = readGroup(st)
                nodes.push('<mfrac><mrow>' + wrap(a) + '</mrow><mrow>' + wrap(b) + '</mrow></mfrac>')
                last = nodes.length - 1
                continue
              }
              if (name === 'sqrt') {
                const a = readGroup(st)
                nodes.push('<msqrt><mrow>' + wrap(a) + '</mrow></msqrt>')
                last = nodes.length - 1
                continue
              }
              if (name === 'text' || name === 'mathrm') {
                const a = readGroup(st)
                nodes.push('<mtext>' + esc(a) + '</mtext>')
                last = nodes.length - 1
                continue
              }
              if (name === ',' || name === ';' || name === ' ') {
                nodes.push('<mspace width="0.2em"></mspace>')
                last = nodes.length - 1
                continue
              }
              const sym = GREEK[name] || SYMBOL[name] || name
              nodes.push('<mi>' + esc(sym) + '</mi>')
              last = nodes.length - 1
              continue
            }
            st.i += 1
            continue
          }
          if (/\s/.test(ch)) { st.i += 1; continue }
          if (/[0-9]/.test(ch)) {
            let num = ''
            while (st.i < st.src.length && /[0-9.]/.test(st.src[st.i])) { num += st.src[st.i]; st.i += 1 }
            nodes.push('<mn>' + esc(num) + '</mn>')
            last = nodes.length - 1
            continue
          }
          if (/[a-zA-Z]/.test(ch)) {
            st.i += 1
            // 连续字母当作一个变量名（如 Vout），更接近 TeX 观感
            let word = ch
            while (st.i < st.src.length && /[a-zA-Z]/.test(st.src[st.i])) { word += st.src[st.i]; st.i += 1 }
            nodes.push(word.length > 1 ? '<mi>' + esc(word) + '</mi>' : '<mi>' + esc(word) + '</mi>')
            last = nodes.length - 1
            continue
          }
          if ('=<>+-()[]'.indexOf(ch) >= 0) {
            st.i += 1
            nodes.push('<mo>' + esc(ch) + '</mo>')
            last = nodes.length - 1
            continue
          }
          st.i += 1
          nodes.push('<mo>' + esc(ch) + '</mo>')
          last = nodes.length - 1
        }
        return nodes
      }

      const out = parse(raw)
      return '<math display="inline" style="font-size:1em"><mrow>' + out.join('') + '</mrow></math>'
    }

    /** 把 SVG 里带 data-tex 的 <text> 换成 foreignObject + MathML。 */
    function typesetSvg(root) {
      if (!root) return
      const nodes = root.querySelectorAll('text[data-tex]')
      nodes.forEach((node) => {
        try {
          const box = node.getBBox()
          const doc = window.document
          const foreign = doc.createElementNS('http://www.w3.org/2000/svg', 'foreignObject')
          const own = window.getComputedStyle(node)
          const fontSize = parseFloat(own.fontSize) || 13
          const fill = own.fill && own.fill !== 'none' ? own.fill : 'currentColor'
          foreign.setAttribute('x', String(box.x - 2))
          foreign.setAttribute('y', String(box.y - 4))
          foreign.setAttribute('width', String(Math.max(box.width + 14, 40)))
          foreign.setAttribute('height', String(fontSize * 2))
          const wrap = doc.createElement('div')
          wrap.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml')
          wrap.setAttribute('style', 'display:flex;align-items:center;height:100%;font:' + fontSize + 'px system-ui;color:' + fill + ';white-space:nowrap;overflow:visible')
          wrap.innerHTML = texToMathML(node.getAttribute('data-tex') || '')
          foreign.appendChild(wrap)
          node.parentNode.replaceChild(foreign, node)
        } catch (error) { /* 量不到尺寸就保留原文 */ }
      })
    }

    function revealSvg(root, page) {
      if (!root) return
      const parse = (value) => {
        const m = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(String(value || '').trim())
        if (!m) return null
        const from = Number(m[1])
        return { from, to: m[2] ? Number(m[2]) : 0 }
      }
      const current = page + 1
      const previous = Number(root.getAttribute('data-fk-page') || 0)
      root.setAttribute('data-fk-page', String(current))
      const forward = current >= previous
      const nodes = root.querySelectorAll('[data-step],[data-say]')
      for (let i = 0; i < nodes.length; i += 1) {
        const el = nodes[i]
        const stepRange = parse(el.getAttribute('data-step'))
        const sayRange = parse(el.getAttribute('data-say'))
        let on = false
        if (stepRange && sayRange) {
          const stepOn = current >= stepRange.from && (stepRange.to ? current <= stepRange.to : true)
          on = stepOn && current >= sayRange.from
        } else if (stepRange) {
          on = current >= stepRange.from && (stepRange.to ? current <= stepRange.to : true)
        } else if (sayRange) {
          // 翻过去就隐藏：只在自己那一页显示，不叠字、不留痕
          on = current === sayRange.from
        } else {
          continue
        }
        // data-dim="k"：第 k 页之后还在，但淡下去（"前面讲过的放到一边"）
        const dimAt = Number(el.getAttribute('data-dim') || 0)
        const dimmed = on && dimAt > 0 && current > dimAt
        const target = on ? (dimmed ? 'd' : '1') : '0'
        const before = el.getAttribute('data-fk-on')
        if (before === null) {
          // 首次渲染：直接就位，不要做进场动画
          el.classList.add('fk-anim')
          el.style.transition = 'none'
          el.style.opacity = on ? (dimmed ? '0.32' : '1') : '0'
          el.style.transform = 'none'
          el.style.pointerEvents = on ? '' : 'none'
          el.setAttribute('data-fk-on', target)
          requestAnimationFrame(() => {
            el.style.transition = ''
          })
          continue
        }
        if (before === target) continue
        const lift = forward ? 6 : -6
        if (on) {
          el.style.transform = `translateY(${lift}px)`
          el.style.opacity = '0'
          el.style.pointerEvents = ''
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              el.style.opacity = dimmed ? '0.32' : '1'
              el.style.transform = 'translateY(0)'
            })
          })
        } else {
          el.style.opacity = '0'
          el.style.transform = `translateY(${lift > 0 ? -4 : 4}px)`
          el.style.pointerEvents = 'none'
        }
        el.setAttribute('data-fk-on', target)
      }
    }

    // 把一句引用塞进输入框（不直接发出去）。优先走 CodeMirror 的粘贴事件，
    // 退到 textarea 的原生 setter，再退到剪贴板。
    const doc = typeof document === 'undefined' ? null : document

    // 输入框可能在 shadow root 里（Codinput 的编辑器就是这样）：按层深入找
    function deepQuery(selector) {
      if (!doc) return null
      const seen = new Set()
      const walk = (root) => {
        if (!root || seen.has(root) || !root.querySelector) return null
        seen.add(root)
        const found = root.querySelector(selector)
        if (found) return found
        const all = root.querySelectorAll ? root.querySelectorAll('*') : []
        for (let i = 0; i < all.length; i += 1) {
          const host = all[i]
          if (host && host.shadowRoot) {
            const hit = walk(host.shadowRoot)
            if (hit) return hit
          }
        }
        return null
      }
      return walk(doc)
    }

    function composerDiag() {
      try {
        const cm = deepQuery('.cm-content')
        const c = cm && cm.cmView
        const v1 = c && c.view
        const v2 = c && c.rootView && c.rootView.view
        return {
          cm: Boolean(cm), cmView: Boolean(c), viewA: Boolean(v1), viewB: Boolean(v2),
          textarea: Boolean(deepQuery('textarea')),
          editor: Boolean(deepQuery('.cm-editor')),
        }
      } catch (error) {
        return { error: String(error) }
      }
    }

    // 图卡模式：面板只负责“敲一条命令”，开关本身在宿主（/cardmode）


    function setPillUi(next) {
      try { localStorage.setItem('fk-mode-card', next) } catch {}
      const el = doc && doc.getElementById('fk-mode-pill')
      if (!el) return
      el.setAttribute('data-on', next)
      el.textContent = next === '1' ? '图卡 · 开' : '图卡 · 关'
      el.classList.toggle('fk-mode-on', next === '1')
    }

    async function switchCardMode() {
      const el = doc && doc.getElementById('fk-mode-pill')
      const before = el && el.getAttribute('data-on') === '1' ? '1' : '0'
      const optimistic = before === '1' ? '0' : '1'
      setPillUi(optimistic)
      try {
        const response = await fetch('/api/onesheet/cardmode', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'toggle' }),
          credentials: 'same-origin',
        })
        const payload = await response.json()
        if (!payload || !payload.ok) throw new Error('bad payload')
        setPillUi(payload.on ? '1' : '0')
        showModeHint(payload.on ? '开' : '关')
      } catch (error) {
        setPillUi(before)
        showModeHint(before === '1' ? '开' : '关', '改不动：宿主路由没通，先用 /cardmode on|off')
      }
    }

    function probeHost(ctx) {
      try {
        const id = typeof window !== 'undefined' ? window.__fkSessionId : null
        const binding = id && ctx && ctx.sessions ? ctx.sessions.binding(id) : null
        const session = binding && binding.session
        const scope = id && ctx.sessions.scope ? ctx.sessions.scope(id) : null
        console.log('[fk] probe', JSON.stringify({
          hasId: Boolean(id),
          bindingKeys: binding ? Object.keys(binding).slice(0, 12) : null,
          sessionKeys: session ? Object.keys(session).slice(0, 20) : null,
          hasPrompt: Boolean(session && session.prompt),
          hasCommands: Boolean(session && session.commands),
          scopeKeys: scope ? Object.keys(scope).slice(0, 20) : null,
        }))
      } catch (error) {
        console.log('[fk] probe failed', String(error))
      }
    }

    function showModeHint(word, extra) {
      if (!doc || !doc.body) return
      let el = doc.getElementById('fk-mode-hint')
      if (!el) {
        el = doc.createElement('div')
        el.id = 'fk-mode-hint'
        el.className = 'fk-mode-hint'
        ;(doc.getElementById('root') || doc.body).appendChild(el)
      }
      el.textContent = extra || ('图卡模式：' + word + (word === '开' ? '（回答只出图卡）' : '（回到普通回答）'))
      el.style.opacity = '1'
      clearTimeout(el.__t)
      el.__t = setTimeout(() => { el.style.opacity = '0' }, 2600)
    }

    // 弹层（设置、弹窗、确认框）开着时，胶囊要让位：既不显示，也不接管点击
    function modalOpen() {
      try {
        const layer = doc.querySelector('[class*="overlayLayer"]')
        if (layer && layer.childElementCount > 0) return true
        return Boolean(doc.querySelector('[aria-modal="true"],[role="dialog"]'))
      } catch { return false }
    }

    function mountModePill(ctx) {
      if (!doc || !doc.body) return
      // 元素本身可能被别的浮层盖住：在 document 捕获阶段按几何位置兜底
      if (!window.__fkModeClickBound) {
        window.__fkModeClickBound = true
        doc.addEventListener('click', (e) => {
          const el = doc.getElementById('fk-mode-pill')
          if (!el) return
          const r = el.getBoundingClientRect()
          if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return
          // 被别的图层盖住时（弹窗、抽屉）就把点击让给它，不要穿透
          const top = doc.elementFromPoint(e.clientX, e.clientY)
          if (top && top !== el && !el.contains(top)) return
          e.preventDefault()
          e.stopPropagation()
          try {
            if (typeof switchCardMode === 'function') void switchCardMode()
            else if (typeof window.__fkToggle === 'function') void window.__fkToggle()
          } catch (error) {
            try { console.log('[fk] toggle failed', String(error)) } catch {}
          }
        }, true)
      }
      let pill = doc.getElementById('fk-mode-pill')
      if (!pill) {
        pill = doc.createElement('button')
        pill.id = 'fk-mode-pill'
        pill.type = 'button'
        pill.className = 'fk-mode'
        let saved = '0'
        try { saved = localStorage.getItem('fk-mode-card') || '0' } catch {}
        pill.setAttribute('data-on', saved)
        pill.addEventListener('click', (e) => {
          e.preventDefault()
          e.stopPropagation()
          try {
            if (typeof switchCardMode === 'function') void switchCardMode()
            else if (typeof window.__fkToggle === 'function') void window.__fkToggle()
          } catch (error) {
            try { console.log('[fk] toggle failed', String(error)) } catch {}
          }
        })
        ;(doc.getElementById('root') || doc.body).appendChild(pill)
      }
      const on = pill.getAttribute('data-on') === '1'
      pill.textContent = on ? '图卡 · 开' : '图卡 · 关'

      pill.classList.toggle('fk-mode-on', on)
      // 和宿主对一次状态（启动时 + 每 15 秒）：别让本地缓存的标签和真实状态漂移
      const syncStatus = async () => {
        try {
          const r = await fetch('/api/onesheet/cardmode', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ action: 'status' }),
            credentials: 'same-origin',
          })
          const payload = await r.json()
          if (payload && payload.ok) setPillUi(payload.on ? '1' : '0')
        } catch {}
      }
      if (!window.__fkModeSynced) {
        window.__fkModeSynced = true
        void syncStatus()
        window.setInterval(() => { void syncStatus() }, 15000)
      }
    }

    function insertIntoComposer(text) {
      if (!doc) return 'none'
      const cm = deepQuery('.cm-content[contenteditable="true"]') || deepQuery('.cm-content')
      if (typeof location !== 'undefined' && /(?:^|[?&])figdebug=1/.test(location.search)) {
        try {
          console.log('[fk] composer probe', JSON.stringify({
            cm: Boolean(cm),
            cmView: Boolean(cm && cm.cmView),
            rootView: Boolean(cm && cm.cmView && cm.cmView.rootView),
            view: Boolean(cm && cm.cmView && cm.cmView.rootView && cm.cmView.rootView.view),
            area: Boolean(doc.querySelector('textarea')),
            active: doc.activeElement ? (doc.activeElement.className || doc.activeElement.tagName) : null,
          }))
        } catch {}
      }
      // CodeMirror 会把 view 挂在 contentDOM 的 cmView 上，直接 dispatch 最稳
      try {
        const c = cm && cm.cmView
        const editor = c && (c.view || (c.rootView && c.rootView.view))
        if (editor && editor.state && editor.dispatch) {
          const head = editor.state.selection.main.head
          editor.focus()
          editor.dispatch({ changes: { from: head, insert: text }, selection: { anchor: head + text.length } })
          return 'inserted'
        }
      } catch {
        // 继续往下退
      }
      const area = doc.querySelector('textarea')
      const target = cm || area
      if (target) {
        if (typeof target.focus === 'function') target.focus()
        try {
          const dt = new DataTransfer()
          dt.setData('text/plain', text)
          const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })
          target.dispatchEvent(ev)
          if (ev.defaultPrevented || cm) return 'inserted'
        } catch {
          // 继续往下退
        }
        // CodeMirror：合成 paste 未必被接受，再试 execCommand（浏览器原生插入）
        try {
          if (typeof target.focus === 'function') target.focus()
          if (doc.execCommand && doc.execCommand('insertText', false, text)) return 'inserted'
        } catch {
          // 继续往下退
        }
      }
      if (area) {
        try {
          const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
          setter.call(area, (area.value ? area.value + ' ' : '') + text)
          area.dispatchEvent(new Event('input', { bubbles: true }))
          return 'inserted'
        } catch {
          // 继续往下退
        }
      }
      // 普通模式的输入框若是 contenteditable（不是 textarea），也走原生插入
      try {
        const ce = deepQuery('[contenteditable="true"]')
        if (ce && ce.focus) {
          ce.focus()
          const selection = doc.getSelection ? doc.getSelection() : null
          if (selection && !selection.rangeCount) {
            const range = doc.createRange()
            range.selectNodeContents(ce)
            range.collapse(false)
            selection.removeAllRanges()
            selection.addRange(range)
          }
          if (doc.execCommand && doc.execCommand('insertText', false, text)) return 'inserted'
        }
      } catch {
        // 继续往下退
      }
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text)
          return 'copied'
        }
      } catch {
        // ignore
      }
      return 'none'
    }

    function contentHeight(scene) {
      if (scene && typeof scene.svg === 'string' && scene.svg.trim()) return scene.h
      if ((scene.steps || []).some((step) => step && step.svg)) return scene.h
      let bottom = 0
      for (const step of scene.steps) {
        for (const item of step.items || []) {
          if (!item || typeof item !== 'object') continue
          if (item.k === 'arrow') {
            bottom = Math.max(bottom, Number(item.y1) || 0, Number(item.y2) || 0)
          } else if (item.k === 'circle') {
            bottom = Math.max(bottom, (Number(item.y) || 0) + (Number(item.r) || 12) * 2)
          } else {
            bottom = Math.max(bottom, (Number(item.y) || 0) + (Number(item.h) || 44))
          }
        }
      }
      return Math.min(scene.h, Math.max(90, bottom + 12))
    }

    // 自检用：带 ?figdemo=1 画示例卡；?figdemo=svg 画「场景级 SVG + data-step」那张，
    // 用来确认渐进揭示/变淡与点击回传，不依赖宿主是否已重启（svg 参数是宿主字段）。
    const DEMO_SVG = {
      title: 'SVG 渐进揭示自检',
      sub: '一张完整图，按 data-step 一页页亮；话贴在图里',
      w: 760,
      h: 240,
      svg:
        '<svg viewBox="0 0 760 240" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;display:block">' +
        '<rect x="40" y="70" width="180" height="90" rx="10" style="fill:var(--dsw-alias-bg-layer-1);stroke:var(--dsw-alias-border-l2);stroke-width:1.5"/>' +
        '<text x="130" y="112" text-anchor="middle" style="font:700 15px var(--dsw-alias-font-family, system-ui);fill:var(--dsw-alias-label-primary)">命令</text>' +
        '<text x="130" y="136" text-anchor="middle" style="font:12px system-ui;fill:var(--dsw-alias-label-secondary)">dsh web</text>' +
        '<rect x="290" y="70" width="180" height="90" rx="10" style="fill:var(--dsw-alias-bg-layer-1);stroke:var(--dsw-alias-border-l2);stroke-width:1.5"/>' +
        '<text x="380" y="112" text-anchor="middle" style="font:700 15px system-ui;fill:var(--dsw-alias-label-primary)">进程</text>' +
        '<text x="380" y="136" text-anchor="middle" style="font:12px system-ui;fill:var(--dsw-alias-label-secondary)">127.0.0.1:63337</text>' +
        '<rect x="540" y="70" width="180" height="90" rx="10" style="fill:var(--dsw-alias-bg-layer-1);stroke:var(--dsw-alias-border-l2);stroke-width:1.5"/>' +
        '<text x="630" y="112" text-anchor="middle" style="font:700 15px system-ui;fill:var(--dsw-alias-label-primary)">页面</text>' +
        '<text x="630" y="136" text-anchor="middle" style="font:12px system-ui;fill:var(--dsw-alias-label-secondary)">同一个 SPA</text>' +
        '<g data-step="2"><line x1="224" y1="115" x2="286" y2="115" style="stroke:var(--dsw-alias-label-secondary);stroke-width:2"/></g>' +
        '<g data-step="3"><line x1="474" y1="115" x2="536" y2="115" style="stroke:var(--dsw-alias-label-secondary);stroke-width:2"/></g>' +
        '<g data-step="3-3"><rect x="536" y="66" width="188" height="98" rx="14" style="fill:none;stroke:#f5c74a;stroke-width:2.5"/></g>' +
        '<g data-say="1"><text x="40" y="38" style="font:13px system-ui;fill:var(--dsw-alias-label-primary)">一条命令起服务，它把地址打出来。</text></g>' +
        '<g data-say="2"><text x="40" y="196" style="font:13px system-ui;fill:var(--dsw-alias-label-primary)">进程听一个端口，端口不固定。</text></g>' +
        '<g data-say="3"><text x="40" y="222" style="font:13px system-ui;fill:var(--dsw-alias-label-primary)">页面是这个进程给的，换会话不改地址。</text></g>' +
        '</svg>',
      steps: [
        { say: '一条命令起服务，它把地址打出来。' },
        { say: '进程听一个端口，端口不固定。' },
        { say: '页面是这个进程给的，换会话不改地址。' },
      ],
    }

    function FigureCard(props) {
      const { phase, block, send, demo, t, node } = props
      const scene = useMemo(
        // 优先读工具调用参数（参数里带一切，包括顶层 view/svg）；没有 block 时才退回宿主写的节点数据。
        () => (demo === true ? DEMO : demo && typeof demo === 'object' ? demo : (block ? readScene(block) || (node && node.data && node.data.scene) : node && node.data && node.data.scene)),
        // 依赖只认稳定标识：session 每帧都可能给新的 node/block 对象，用对象本身做依赖会让卡片反复重挂。
        [block && block.callId, demo, node && node.id],
      )
      const cardKey = (node && node.id ? String(node.id) : block && block.callId ? block.callId : demo ? 'demo' : 'card') + '|' + (scene ? scene.title : '')
      const [page, setPageRaw] = useState(() => PAGE_CACHE.get(cardKey) || 0)
      const [width, setWidth] = useState(0)
      const [status, setStatus] = useState('')
      const [typed, setTyped] = useState('')
      const stageRef = useRef(null)
      // 场景级 SVG：一张完整图，用 data-step 标"每样东西第几页出来"（vibe-learning 那套写法）。
      const svgMode = Boolean(scene && typeof scene.svg === 'string' && scene.svg.trim())
      const [svgHasSay, setSvgHasSay] = useState(false)
      const [svgHasName, setSvgHasName] = useState(false)
      // 引用兜底：插入失败时，在卡底显示一段已被选中的文字，Ctrl+C 就能拿走
      const [quote, setQuote] = useState('')
      const quoteRef = useRef(null)
      const [collapsed, setCollapsed] = useState(false)
      useEffect(() => {
        try { if (typeof window !== 'undefined' && window.__fkMapTick) window.__fkMapTick() } catch {}
      }, [])
      useEffect(() => {
        if (typeof location === 'undefined' || !/(?:^|[?&])figdebug=1/.test(location.search)) return
        try {
          let argKeys = '?'
          try {
            const o = block && block.args && block.args.sealed === true ? block.args.object : undefined
            argKeys = o ? Object.keys(o).join('|') : '?'
          } catch {}
          console.log('fk-scene', JSON.stringify(scene && Object.keys(scene)), 'svg=', scene && typeof scene.svg === 'string' ? scene.svg.length : 'none', 'args=', argKeys, 'nodeScene=', Boolean(node && node.data && node.data.scene))
        } catch {}
      }, [scene])

      const stepCount = scene ? scene.steps.length : 0
      const safePage = Math.min(page, Math.max(0, stepCount - 1))
      // items 模式走这里：跟 SVG 模式一样写输入框，不再往会话里发消息
      const pickQuote = (name) => {
        const title = scene && scene.title ? scene.title : '这张图'
        const ref = '@图卡《' + title + '》第 ' + (safePage + 1) + ' 页' + (name ? ' · ' + name : '')
        const how = insertIntoComposer(ref)
        setStatus(
          how === 'inserted'
            ? '已放进输入框：' + ref
            : how === 'copied'
              ? '已复制，粘进输入框：' + ref
              : '没找到输入框（先 Ctrl+R 再点一次）',
        )
        window.setTimeout(() => setStatus(''), 3200)
      }
      // 前面几页画过的东西留在图上（只把黄圈留给当前页），这样“一步一步走”才看得出累积。
      const accumulated = useMemo(() => {
        const list = []
        if (!scene) return list
        const upto = Math.min(safePage, scene.steps.length - 1)
        // fresh:true 的那一页从它开始重画，前面各页留下的元素不再显示——换布局、或最后一页做总览时用。
        let from = 0
        for (let i = upto; i > 0; i -= 1) {
          if (scene.steps[i] && scene.steps[i].fresh === true) {
            from = i
            break
          }
        }
        for (let i = from; i <= upto; i += 1) {
          const items = scene.steps[i].items || []
          for (let j = 0; j < items.length; j += 1) {
            const item = items[j]
            list.push({ key: i + ":" + j, item, ring: i === upto && Boolean(item.ring) })
          }
        }
        return list
      }, [scene, safePage])
      // 会话边跑边追加事件时整张卡会被重挂载，页码存到模块级缓存里，别一跳就退回第 1 页。
      const setPage = useCallback(
        (next) => {
          PAGE_CACHE.set(cardKey, next)
          setPageRaw(next)
        },
        [cardKey],
      )

      useEffect(() => {
        setStatus('')
        setPageRaw(PAGE_CACHE.get(cardKey) || 0)
      }, [cardKey])

      // 场景级 SVG：话和图都在这一张里，翻页只改显隐，不重画。
      useEffect(() => {
        if (!svgMode) return undefined
        const root = stageRef.current
        if (!root) return undefined
        setSvgHasSay(Boolean(root.querySelector('[data-say],[data-fk-label]')))
        setSvgHasName(Boolean(root.querySelector('[data-name],[data-go]')))
        // 悬停提示：给每个可点元素补一个原生 <title>（浏览器会显示小气泡）
        root.querySelectorAll('[data-name]').forEach((el) => {
          if (el.querySelector(':scope > title')) return
          const label = el.getAttribute('data-name')
          const title = document.createElementNS('http://www.w3.org/2000/svg', 'title')
          title.textContent = '点击引用：' + label
          el.insertBefore(title, el.firstChild)
        })
        // 先把 TeX 换成 MathML（此时都还可见，getBBox 才量得到），再按页隐藏
        typesetSvg(root)
        revealSvg(root, safePage)
        if (!root.dataset.fkHover) {
          root.dataset.fkHover = '1'
          const clearBands = () => {
            // 底带是我们自己插的 rect，不排除它的话，"移出"会命中它而不是真正要还原的形状
            root.querySelectorAll('[data-fk-band]').forEach((node) => node.remove())
          }
          const paint = (el, on) => {
            if (!el) return
            const shape = el.querySelector('rect:not([data-fk-band]),ellipse,path,circle')
            const band = el.querySelector('[data-fk-band]')
            if (!on) {
              if (band) band.remove()
              if (shape && shape.dataset && shape.dataset.fkStroke !== undefined) {
                shape.style.stroke = shape.dataset.fkStroke || ''
                shape.style.strokeWidth = shape.dataset.fkWidth || ''
              }
              return
            }
            if (band) return
            if (shape) {
              if (!shape.dataset.fkStroke || shape.dataset.fkStroke === '__set__') {
                shape.dataset.fkStroke = shape.style.stroke || shape.getAttribute('stroke') || ''
                shape.dataset.fkWidth = shape.style.strokeWidth || shape.getAttribute('stroke-width') || ''
                shape.dataset.fkStroke = shape.dataset.fkStroke || '__empty__'
              }
              shape.style.stroke = '#f5c74a'
              shape.style.strokeWidth = '2.4'
              return
            }
            try {
              const box = el.getBBox()
              const rect = window.document.createElementNS('http://www.w3.org/2000/svg', 'rect')
              rect.setAttribute('data-fk-band', '1')
              rect.setAttribute('x', String(box.x - 6))
              rect.setAttribute('y', String(box.y - 3))
              rect.setAttribute('width', String(box.width + 12))
              rect.setAttribute('height', String(box.height + 6))
              rect.setAttribute('rx', '6')
              rect.setAttribute('fill', 'rgba(245,199,74,.16)')
              rect.setAttribute('stroke', 'none')
              rect.setAttribute('pointer-events', 'none')
              el.insertBefore(rect, el.firstChild)
            } catch (error) { /* getBBox 在隐藏元素上会抛，忽略 */ }
          }
          root.addEventListener('pointerover', (e) => {
            const g = e.target && e.target.closest ? e.target.closest('[data-name],[data-go]') : null
            if (g && root.contains(g)) paint(g, true)
          })
          root.addEventListener('pointerout', (e) => {
            const g = e.target && e.target.closest ? e.target.closest('[data-name],[data-go]') : null
            if (g && root.contains(g)) paint(g, false)
          })
          root.addEventListener('pointerleave', clearBands)
        }
        return undefined
      }, [svgMode, scene, safePage])

      useEffect(() => {
        const el = stageRef.current
        if (!el) return undefined
        const read = () => {
          const next = el.clientWidth
          if (next > 0) setWidth(next)
        }
        read()
        if (typeof ResizeObserver === 'undefined') return undefined
        const observer = new ResizeObserver(read)
        observer.observe(el)
        return () => observer.disconnect()
      }, [scene])

      useEffect(() => {
        const full = scene && scene.steps[safePage] ? scene.steps[safePage].say || '' : ''
        const reduce =
          typeof window !== 'undefined' &&
          window.matchMedia &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches
        if (reduce || full.length < 2) {
          setTyped(full)
          return undefined
        }
        let index = 0
        setTyped('')
        const timer = setInterval(() => {
          index += 1
          setTyped(full.slice(0, index))
          if (index >= full.length) clearInterval(timer)
        }, 18)
        return () => clearInterval(timer)
      }, [scene, safePage])

      // SVG 里标了 class="draw" 的线，按自身长度做一次描画动画；标了 class="rise" 的走淡入。
      useEffect(() => {
        const el = stageRef.current
        if (!el) return undefined
        const svg = el.querySelector('svg')
        if (!svg) return undefined
        const lines = svg.querySelectorAll('.draw')
        lines.forEach((line) => {
          try {
            if (typeof line.getTotalLength !== 'function') return
            const length = line.getTotalLength()
            if (!length) return
            line.style.strokeDasharray = `${length}`
            line.style.strokeDashoffset = `${length}`
            line.getBoundingClientRect()
            line.style.transition = 'stroke-dashoffset .7s ease-out'
            line.style.strokeDashoffset = '0'
          } catch {
            /* 不是 path 就跳过 */
          }
        })
        const numbers = svg.querySelectorAll('.count')
        numbers.forEach((node) => {
          const to = Number(node.getAttribute('data-to'))
          if (!Number.isFinite(to)) return
          const dec = Number(node.getAttribute('data-dec') || 0)
          const start = typeof performance !== 'undefined' ? performance.now() : Date.now()
          const tick = (now) => {
            const p = Math.min(1, (now - start) / 700)
            const eased = 1 - Math.pow(1 - p, 3)
            node.textContent = (to * eased).toFixed(dec)
            if (p < 1) requestAnimationFrame(tick)
            else node.textContent = to.toFixed(dec)
          }
          node.textContent = (0).toFixed(dec)
          requestAnimationFrame(tick)
        })
        return undefined
      }, [scene, safePage])

      const click = useCallback(
        (element) => {
          if (!scene) return
          const payload = {
            type: 'figure_click',
            figureId: (node && node.id) || (block && (block.callId || block.name)) || 'figure',
            title: scene.title,
            page: safePage + 1,
            total: stepCount,
          }
          const page = scene.steps[safePage]
          if (page && page.say) payload.say = page.say
          if (element) payload.element = element
          if (typeof send !== 'function') {
            setStatus('这个位置拿不到发送通道')
            return
          }
          setStatus('发送中…')
          Promise.resolve(send(JSON.stringify(payload))).then(
            () => {
              setStatus('已把这一页发回会话')
              setTimeout(() => setStatus((now) => (now === '已把这一页发回会话' ? '' : now)), 2400)
            },
            (error) => setStatus(`没发出去：${(error && error.message) || error}`),
          )
        },
        [scene, node, block, safePage, stepCount, send],
      )

      if (!scene) {
        return h(
          'div',
          { className: 'fk-card' },
          h('div', { className: 'fk-title' }, phase === 'result' ? '这张图没有可显示的内容' : '正在画图…'),
        )
      }

      useEffect(() => {
        if (!quote || !quoteRef.current) return
        try {
          const range = document.createRange()
          range.selectNodeContents(quoteRef.current)
          const selection = doc.getSelection ? doc.getSelection() : null
          if (selection) {
            selection.removeAllRanges()
            selection.addRange(range)
          }
        } catch {
          // 选区失败也不影响显示
        }
      }, [quote])

      const scale = width > 0 ? width / scene.w : 0
      // 高度跟着“当前页已经累积到哪”走，别按所有页里最高的那一页留空。
      const accBottom = accumulated.reduce((max, entry) => {
        const it = entry.item
        if (it.k === "box" || it.k === "text") return Math.max(max, Number(it.y || 0) + Number(it.h || 44))
        if (it.k === "circle") return Math.max(max, Number(it.y || 0) + 2 * Number(it.r || 20))
        return Math.max(max, Number(it.y1 || 0), Number(it.y2 || 0))
      }, 0)
      const stageHeight = Math.min(scene.h, Math.max(90, accBottom + 12)) * scale
      // 外壳（字号、内边距、圆角、按钮……）全部按参考卡 940 宽的数值等比缩，
      // v = 每 1 个参考 CSS 像素的像素数。stage 内宽 888 对应卡宽 940。
      const v = width > 0 ? width / 888 : 0
      const px = (n) => (v > 0 ? `${(n * v).toFixed(2)}px` : undefined)
      const step = scene.steps[safePage] || { items: [] }
      const tone = status.startsWith('已把') ? 'ok' : status.startsWith('没发') || status.startsWith('这个') ? 'bad' : ''
      const tr = (key, fallback) => {
        const value = t ? t(key) : undefined
        return !value || value === key ? fallback : value
      }

      return h(
        'div',
        {
          className: (svgMode ? 'fk-card fk-doc' : 'fk-card') + (collapsed ? ' fk-collapsed' : ''),
          tabIndex: 0,
          style: {
            padding: `${px(26)} ${px(26)} ${px(18)}`,
            borderRadius: px(16),
          },
          onKeyDown: (event) => {
            if (event.key === 'ArrowLeft') setPage(Math.max(0, safePage - 1))
            if (event.key === 'ArrowRight') setPage(Math.min(stepCount - 1, safePage + 1))
          },
        },
        h(
          'div',
          { className: 'fk-head', style: { gap: px(10) } },
          h('div', { className: 'fk-title', style: { fontSize: px(21) } }, scene.title),
          scene.sub ? h('div', { className: 'fk-sub', style: { fontSize: px(13) } }, scene.sub) : null,
          h(
            'button',
            {
              className: 'fk-fold',
              title: collapsed ? '展开这张' : '收起这张（只留标题）',
              onClick: (event) => {
                if (event && event.stopPropagation) event.stopPropagation()
                setCollapsed((value) => !value)
              },
            },
            collapsed ? '展开' : '收起',
          ),
        ),
        h(
          'div',
          {
            className: 'fk-stage',
            ref: stageRef,
            'data-svg': svgMode || step.svg ? '1' : undefined,
            style: { marginTop: px(12), height: svgMode || step.svg ? 'auto' : stageHeight > 0 ? stageHeight : scene.h * 0.9 },
            onClick: (event) => {
              // 点中的可能只是框里的字（字和框是兄弟节点），所以先按祖先找，
              // 找不到再用坐标在带 data-name 的元素里做一次命中测试，取面积最小的那个。
              const target = event && event.target
              let holder = target && typeof target.closest === 'function' ? target.closest('[data-name],[data-go]') : null
              if (!holder && event && typeof event.clientX === 'number' && event.currentTarget) {
                const named = Array.from(event.currentTarget.querySelectorAll('[data-name],[data-go]'))
                let best = null
                let bestArea = Infinity
                named.forEach((element) => {
                  const box = element.getBoundingClientRect && element.getBoundingClientRect()
                  if (!box || !box.width || !box.height) return
                  if (event.clientX < box.left || event.clientX > box.right) return
                  if (event.clientY < box.top || event.clientY > box.bottom) return
                  const area = box.width * box.height
                  if (area < bestArea) {
                    bestArea = area
                    best = element
                  }
                })
                holder = best
              }
              const source = holder || (e.target && e.target.closest ? e.target.closest('text,g') : null)
              const name = source
                ? (source.getAttribute && source.getAttribute('data-name') || (source.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 18))
                : ''
              // data-go="k"：点它直接跳到第 k 页（历史缩略卡用它回看）
              const go = holder ? Number(holder.getAttribute('data-go') || 0) : 0
              if (go > 0) setPageRaw(go - 1)
              // 点卡片：把这一格的引用写进输入框（不替你发送），并给一个看得见的反馈
              const ref = '@图卡《' + (scene.title || '未命名') + '》第 ' + (safePage + 1) + ' 页' + (name ? ' · ' + name : '')
              const how = insertIntoComposer(ref)
              if (holder) {
                holder.classList.add('fk-hit')
                setTimeout(() => holder.classList.remove('fk-hit'), 900)
              }
              if (how === 'inserted') {
                setQuote('')
                setStatus('已放进输入框：' + ref)
              } else if (how === 'copied') {
                setStatus('已复制，粘贴进输入框：' + ref)
              } else {
                setStatus('没找到输入框（Ctrl+R 后再点一次）')
              }
              setTimeout(() => setStatus(''), 3200)
            },
            role: 'button',
            tabIndex: 0,
            title: '点图 = 告诉我你在看这一页',
          },
          svgMode
            ? h('div', { className: 'fk-svg', dangerouslySetInnerHTML: { __html: cleanSvg(scene.svg) } })
            : step.svg
              ? h('div', { className: 'fk-svg', dangerouslySetInnerHTML: { __html: cleanSvg(step.svg) } })
              : h(Arrows, { items: accumulated.map((entry) => entry.item), w: scene.w, h: scene.h, scale }),
          svgMode || step.svg
            ? null
            : accumulated.map((entry, index) =>
                h(Item, {
                  key: entry.key,
                  // 黄圈只圈当前页：前面各页的元素留在图上，但把 ring 强制关掉。
                  item: Object.assign({}, entry.item, { ring: entry.ring === true }),
                  width,
                  height: scene.h,
                  scale,
                  onPick: pickQuote,
                }),
              ),
        ),
        quote
          ? h('div', { className: 'fk-quote', ref: quoteRef, style: { marginTop: px(10), fontSize: px(13) } }, quote)
          : null,
        step.say && !(svgMode && svgHasSay)
          ? h(
              'div',
              { className: 'fk-say', style: { marginTop: px(20), fontSize: px(15), minHeight: px(26) } },
              h('span', { className: 'fk-n', style: { marginRight: px(6) } }, `${safePage + 1}/${stepCount}`),
              typed === '' ? h('span', { className: 'fk-caret' }, '▍') : null,
              typed === '' ? '' : typed,
            )
          : null,
        step.note ? h('div', { className: 'fk-note', style: { marginTop: px(6), fontSize: px(13) } }, step.note) : null,
        h(
          'div',
          { className: 'fk-foot', style: { marginTop: px(18), paddingTop: px(14) } },
          h(
            'button',
            {
              className: 'fk-btn',
              disabled: safePage === 0,
              style: { fontSize: px(13), padding: `${px(7)} ${px(15)}`, borderRadius: px(9) },
              onClick: () => setPage(Math.max(0, safePage - 1)),
            },
            tr('prev', '上一步'),
          ),
          h(
            'div',
            { className: 'fk-dots', style: { gap: px(9) } },
            scene.steps.map((_, index) =>
              h('button', {
                key: index,
                className: 'fk-dot',
                'data-on': index === safePage ? '1' : '0',
                'aria-label': `第 ${index + 1} 页`,
                style: { width: px(7), height: px(7) },
                onClick: () => setPage(index),
              }),
            ),
          ),
          h(
            'button',
            {
              className: 'fk-btn',
              disabled: safePage >= stepCount - 1,
              style: { fontSize: px(13), padding: `${px(7)} ${px(15)}`, borderRadius: px(9) },
              onClick: () => setPage(Math.min(stepCount - 1, safePage + 1)),
            },
            tr('next', '下一步'),
          ),
          typeof window !== 'undefined' && typeof window.__fkOpenMap === 'function'
            ? h('button', {
                className: 'fk-link',
                type: 'button',
                style: { fontSize: px(12) },
                onClick: (event) => { event.stopPropagation(); window.__fkOpenMap() },
              }, tr('map', '地图'))
            : null,
        ),
        typeof location !== 'undefined' && /(?:^|[?&])figdebug=1/.test(location.search)
          ? h('div', { className: 'fk-hint', style: { fontSize: px(11) } }, 'scene keys: ' + Object.keys(scene || {}).join(',') + ' | svg=' + String(typeof (scene && scene.svg)) + ' len=' + String(scene && typeof scene.svg === 'string' ? scene.svg.length : 0))
          : svgMode && svgHasName
            ? h('div', { className: 'fk-hint', style: { marginTop: px(10), fontSize: px(12) } }, '点方框 = 引用到输入框（v0.3.3）')
            : stepCount > 1 ? h('div', { className: 'fk-hint', style: { marginTop: px(10), fontSize: px(12) } }, tr('hint', '← → 键也能翻 · v0.3.3')) : null,

        status ? h('div', { className: 'fk-status', style: { fontSize: px(12) }, 'data-tone': tone }, status) : null,
      )
    }

    //#endregion

    function sendText(ctx, sessionId) {
      return async (text) => {
        if (!sessionId) throw new Error('没有拿到 sessionId')
        const binding = ctx.sessions.binding(sessionId)
        const session = binding && binding.session
        if (!session) throw new Error('会话还没准备好')
        await session.prompt([{ type: 'text', text }], 'queue')
      }
    }

    const NS = 'figure-kit'

    const zh = { prev: '上一步', next: '下一步' }
    const en = { prev: 'Back', next: 'Next' }

    const inject = ['slots', 'sessions', 'locale', 'uiConversation']
    const FIGURE_KIND = 'figure'

    // 实验开关：为 true 时用自绘的工具行替换宿主自带行（已验证可行，默认关）。
    // 结论：`tool.call.toolview` 是**整行替换**——自带行的图标、"工具调用"字样、
    // 展开看原始参数的箭头、运行中/失败的状态色都会一起没。要用就得把这些复刻一遍，
    // 而那套样式随 DSH 版本漂移，所以默认不启用；标签问题用「别传顶层 sub」解决。
    const TOOLROW_SPIKE = false

    function FigureToolRow(props) {
      const block = props && props.block
      const args = block && block.args
      const title = readField(args, 'title')
      const steps = readField(args, 'steps')
      const pages = Array.isArray(steps) ? steps.length : 0
      return h(
        'div',
        { className: 'fk-row' },
        `OneSheet · 图卡 · ${title || '未命名'}${pages ? ` · ${pages} 页` : ''}` +
          (typeof location !== 'undefined' && /(?:^|[?&])figdebug=1/.test(location.search)
            ? ` · view=${(() => { const v = readField(args, 'view'); return typeof v === 'string' ? v.length : 'none' })()} svg=${(() => { const v = readField(args, 'svg'); return typeof v === 'string' ? v.length : 'none' })()} keys=${(() => { try { const o = args && args.sealed === true ? args.object : undefined; return o ? Object.keys(o).join('|') : '?' } catch { return '?' } })()}`
            : ''),
      )
    }

    function parseSceneArgs(args) {
      try {
        const parsed = typeof args === 'string' ? JSON.parse(args) : args
        if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.steps) || !parsed.steps.length) return undefined
        return {
          title: String(parsed.title || ''),
          sub: parsed.sub ? String(parsed.sub) : '',
          w: Number(parsed.w) || 760,
          h: Number(parsed.h) || 300,
          // 整图：新名字 view，兼容旧名字 svg —— 节点数据里必须带上，否则卡片只能拿到 items
          svg:
            typeof parsed.view === 'string' && parsed.view.trim()
              ? parsed.view
              : typeof parsed.svg === 'string'
                ? parsed.svg
                : '',
          steps: parsed.steps,
        }
      } catch {
        return undefined
      }
    }

    // 一张图要从「工具行」里挪到对话正文流里：把 show_figure 的调用+结果折叠成一个 chat 节点。
    const figureDefinition = {
      kind: FIGURE_KIND,
      target: 'chat',
      match: (event) => {
        try {
          if (event.type === 'tool/call' && event.data && event.data.name === TOOL) {
            return { id: String(event.data.callId), role: 'start' }
          }
          if (event.type === 'tool/result' && event.data && event.data.message && event.data.message.source) {
            return { id: String(event.data.message.source.callId), role: 'update' }
          }
        } catch {}
        return null
      },
      start: (_context, match) => ({ scene: parseSceneArgs(match.event.data.arguments) }),
      update: (context) => context.state,
      buildViewNode: (context) => {
        const scene = context.state && context.state.scene
        if (!scene) return null
        return {
          key: context.key,
          kind: FIGURE_KIND,
          id: context.id,
          target: 'chat',
          anchorSeq: context.start.event.seq,
          // session 层：turn/step 层的节点都会被折进「执行 N 次思考」，session 层的不会。
          location: { kind: "session" },
          visibility: 'visible',
          data: { scene },
        }
      },
    }


    function apply(ctx) {
      ctx.effect(() => {
        try {
          return ctx.locale.register(NS, { zh, en })
        } catch {
          return () => {}
        }
      }, 'figure-kit: dictionaries')

      ctx.effect(() => {
        const style = installStyle()
        return () => style.remove()
      }, 'figure-kit: styles')

      ctx.effect(() => {
        if (typeof window === 'undefined') return () => {}
        const timer = window.setTimeout(() => {
          try { window.__fkToggle = () => switchCardMode() } catch {}
          try { mountModePill(ctx) } catch {}
          try { window.setInterval(() => { try { mountModePill(ctx) } catch {} }, 1500) } catch {}
        }, 800)
        return () => {
          window.clearTimeout(timer)
          const el = doc && doc.getElementById('fk-mode-pill')
          if (el) el.remove()
        }
      }, 'figure-kit: card mode pill')


      ctx.effect(
        () => {
          try {
            return ctx.uiConversation.events.register(figureDefinition)
          } catch {
            return () => {}
          }
        },
        'figure-kit: chat node definition',
      )

      ctx.effect(
        () =>
          ctx.slots.inject(CHAT_SLOT, () => {
            try {
              return ctx.slots.register(
                {
                  name: CHAT_SLOT,
                  key: FIGURE_KIND,
                  locale: NS,
                  inject: (sessionId) => {
                    if (typeof window !== 'undefined') window.__fkSessionId = sessionId
                    return { send: sendText(ctx, sessionId) }
                  },
                },
                FigureCard,
              )
            } catch {
              return () => {}
            }
          }),
        'figure-kit: chat node view',
      )

      // 自检用：?figdemo=1 画示例卡（items 累积 + fresh）；?figdemo=svg 画「场景级 SVG + data-step」那张。
      // 借 todo_write 的格子，不依赖宿主工具是否已重启（svg 是宿主字段）。生产路径不受影响。
      const demoFlag =
        typeof location !== 'undefined' ? (/(?:^|[?&])figdemo=(1|svg)/.exec(location.search) || [])[1] || '' : ''
      const demo = demoFlag === 'svg' ? DEMO_SVG : demoFlag === '1' ? true : false
      if (demo) {
        ctx.effect(
          () =>
            ctx.slots.inject(SLOT, () => {
              try {
                return ctx.slots.register(
                  {
                    name: SLOT,
                    key: 'todo_write',
                    locale: NS,
                    inject: (sessionId) => ({ send: sendText(ctx, sessionId), demo }),
                  },
                  FigureCard,
                )
              } catch {
                return () => {}
              }
            }),
          'figure-kit: demo view',
        )
      }

      // 会话地图：整会话扫一遍，不靠虚拟滚动“碰巧加载到”。纯 DOM。
      if (typeof window !== 'undefined' && !window.__fkMap) {
        window.__fkMap = true
        let btn = null
        let panel = null
        let cache = null
        let known = 0
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
        const titleOf = (card) => {
          const t = card.querySelector('.fk-title')
          return t ? String(t.textContent || '').trim() : '（无标题）'
        }
        const pagesOf = (card) => card.querySelectorAll('.fk-dots .fk-dot').length
        const liveCards = () => Array.prototype.slice.call(window.document.querySelectorAll('.fk-card'))
        const findScroller = () => {
          const cards = liveCards()
          let node = cards.length ? cards[cards.length - 1].parentElement : null
          while (node && node !== window.document.body) {
            const style = window.getComputedStyle(node)
            const scrollable = /(auto|scroll)/.test(style.overflowY)
            if (scrollable && node.scrollHeight > node.clientHeight + 40) return node
            node = node.parentElement
          }
          const all = window.document.querySelectorAll('div')
          for (let i = 0; i < all.length; i++) {
            const el = all[i]
            if (el.scrollHeight > el.clientHeight + 600 && /(auto|scroll)/.test(window.getComputedStyle(el).overflowY)) return el
          }
          return window.document.scrollingElement
        }
        const scan = async (onProgress) => {
          const scroller = findScroller()
          if (!scroller) return { entries: liveCards().map((card) => ({ card, title: titleOf(card), pages: pagesOf(card) })), complete: true }
          const savedTop = scroller.scrollTop
          const step = Math.max(260, Math.floor(scroller.clientHeight * 0.85))
          const seen = new Map()
          const total = Math.max(1, scroller.scrollHeight)
          let position = 0
          let guard = 0
          while (position <= scroller.scrollHeight + step && guard < 160) {
            scroller.scrollTop = position
            await sleep(70)
            for (const card of liveCards()) {
              if (!seen.has(card)) seen.set(card, { card, title: titleOf(card), pages: pagesOf(card) })
            }
            if (onProgress) onProgress(Math.min(1, (position + step) / total), seen.size)
            position += step
            guard++
          }
          scroller.scrollTop = savedTop
          return { entries: Array.from(seen.values()), complete: guard < 160 }
        }
        const close = () => {
          if (panel) { panel.remove(); panel = null }
        }
        const render = (entries, complete, progress) => {
          if (panel) panel.remove()
          panel = window.document.createElement('div')
          panel.className = 'fk-map'
          const h4 = window.document.createElement('h4')
          h4.textContent = progress !== undefined
            ? '正在扫这个会话… ' + Math.round(progress * 100) + '%'
            : '地图 · 这个会话里的 ' + entries.length + ' 张图' + (complete ? '' : '（未扫完）')
          const ol = window.document.createElement('ol')
          entries.forEach((entry, index) => {
            const li = window.document.createElement('li')
            li.title = entry.title
            const b = window.document.createElement('b')
            b.textContent = String(index + 1)
            const span = window.document.createElement('span')
            span.textContent = entry.title
            const i = window.document.createElement('i')
            i.textContent = entry.pages > 1 ? entry.pages + ' 页' : ''
            li.appendChild(b); li.appendChild(span); li.appendChild(i)
            li.addEventListener('click', () => {
              try {
                const card = entry.card && entry.card.isConnected ? entry.card : null
                const target = card || liveCards().filter((c) => titleOf(c) === entry.title)[0]
                if (target) {
                  target.scrollIntoView({ block: 'center', behavior: 'smooth' })
                  target.style.outline = '2px solid #f5c74a'
                  target.style.outlineOffset = '3px'
                  setTimeout(() => { target.style.outline = ''; target.style.outlineOffset = '' }, 1400)
                }
              } catch {}
              close()
            })
            ol.appendChild(li)
          })
          panel.appendChild(h4)
          panel.appendChild(ol)
          window.document.body.appendChild(panel)
        }
        const open = async () => {
          const count = liveCards().length
          if (!cache || cache.count !== count) {
            render([], true, 0)
            const result = await scan((progress) => render([], true, progress))
            cache = { count: liveCards().length, entries: result.entries, complete: result.complete }
          }
          render(cache.entries, cache.complete)
        }
        // 入口挂在每张卡的脚上（卡片可见 = 入口可见），不再用浮动按钮
        window.__fkOpenMap = () => {
          if (panel) { close() } else { open().catch(() => close()) }
        }
        window.__fkMapTick = () => {}
        window.addEventListener('wheel', close, { passive: true, capture: true })
      }


      // 实验：给 show_figure 画自己的工具行。先看它是不是连外框一起替换。
      const rowDebug = typeof location !== 'undefined' && /(?:^|[?&])figdebug=1/.test(location.search)
      if (TOOLROW_SPIKE || rowDebug) {
        ctx.effect(
          () =>
            ctx.slots.inject(SLOT, () => {
              try {
                return ctx.slots.register({ name: SLOT, key: 'show_figure', locale: NS }, FigureToolRow)
              } catch {
                return () => {}
              }
            }),
          'figure-kit: show_figure tool row (spike)',
        )
      }
    }

    try {
      if (typeof document !== 'undefined') {
        document.documentElement.setAttribute('data-fk-build', 'v1935')
        if (/(?:^|[?&])figdebug=1/.test(location.search)) console.log('[fk] client build v1935')
      }
    } catch {}
    return { inject, apply }
  },
})
