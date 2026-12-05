/**
 * figure-kit · host half
 *
 * 一个工具：show_figure(scene)。它不解释内容，只负责把一张"可以一步步点"的图
 * 收下来、校验、规范成固定的场景格式，画面由 client 半边的 FigureCard 画。
 *
 * 场景格式（与 figkit/card.py 一致）：
 *   { title, sub?, w?, h?, steps: [ { say, note?, items: [...], fresh? } ] }
 *   w 按 760 设计；框尺寸照参考卡 figkit/bat-card.html 的 ×0.6909 写（138.2×74.6）。
 *   sub 会顶掉工具行标题（参数按字母序，sub 排 title 前），通常别传。
 *   fresh: true = 这一页从零重画，前面各页的元素不再显示。
 *   元素：box / arrow / text / circle
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export const inject = ['tools', 'systemPrompt', 'commands', 'connection']

const MAX_PAGES = 12
const MAX_ITEMS_PER_PAGE = 40
const MAX_TEXT = 240
const MAX_SVG = 12000

const ITEM_KINDS = ['box', 'arrow', 'text', 'circle']

function text(value, limit) {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (trimmed === '') return undefined
  return trimmed.length > limit ? `${trimmed.slice(0, limit - 1)}…` : trimmed
}

function num(value, fallback, min, max) {
  const parsed = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, parsed))
}

function normalizeItem(raw, index, width, height) {
  const where = `steps[${index}]`
  if (typeof raw !== 'object' || raw === null) throw new Error(`${where}: 元素必须是对象`)
  const kind = text(raw.k, 16)
  if (!ITEM_KINDS.includes(kind)) {
    throw new Error(`${where}: k 只能是 ${ITEM_KINDS.join(' / ')}，收到 ${JSON.stringify(raw.k)}`)
  }
  if (kind === 'arrow') {
    return {
      k: 'arrow',
      x1: num(raw.x1, 0, 0, width),
      y1: num(raw.y1, 0, 0, height),
      x2: num(raw.x2, width, 0, width),
      y2: num(raw.y2, 0, 0, height),
    }
  }
  if (kind === 'circle') {
    return {
      k: 'circle',
      x: num(raw.x, 0, 0, width),
      y: num(raw.y, 0, 0, height),
      r: num(raw.r, 12, 2, Math.max(width, height)),
      t: text(raw.t, 40),
      ring: raw.ring === true,
      state: raw.state === 'wrong' || raw.state === 'missing' ? raw.state : undefined,
    }
  }
  const item = {
    k: kind,
    x: num(raw.x, 0, -width, width * 2),
    y: num(raw.y, 0, -height, height * 2),
    w: num(raw.w, kind === 'text' ? 160 : 140, 10, width * 2),
    h: num(raw.h, kind === 'text' ? 28 : 52, 10, height * 2),
    t: text(raw.t, MAX_TEXT),
    sub: text(raw.sub, MAX_TEXT),
    ring: raw.ring === true,
  }
  if (item.t === undefined && item.k === 'box') throw new Error(`${where}: box 需要 t`)
  return item
}

function normalize(args) {
  if (typeof args !== 'object' || args === null) throw new Error('参数必须是对象')
  const title = text(args.title, 80)
  if (title === undefined) throw new Error('title 不能为空')
  const steps = args.steps
  if (!Array.isArray(steps) || steps.length === 0) throw new Error('steps 至少要有一页')
  if (steps.length > MAX_PAGES) throw new Error(`steps 最多 ${MAX_PAGES} 页，收到 ${steps.length} 页`)

  const width = num(args.w, 760, 480, 1200)
  const height = num(args.h, 300, 140, 640)

  const pages = steps.map((step, index) => {
    const where = `steps[${index}]`
    if (typeof step !== 'object' || step === null) throw new Error(`${where}: 必须是对象`)
    const say = text(step.say, MAX_TEXT)
    if (say === undefined) throw new Error(`${where}: say 不能为空——这一步要让读者看到的那句话`)
    const items = Array.isArray(step.items) ? step.items : []
    if (items.length > MAX_ITEMS_PER_PAGE) throw new Error(`${where}: 一页最多 ${MAX_ITEMS_PER_PAGE} 个元素`)
    return {
      say,
      note: text(step.note, MAX_TEXT),
      svg: text(step.svg, MAX_SVG),
      fresh: step.fresh === true,
      items: items.map((item) => normalizeItem(item, index, width, height)),
    }
  })

  return {
    title,
    sub: text(args.sub, 120),
    w: width,
    h: height,
    replace: args.replace === true || args.replace === 'last' || args.replace === 'prev' ? 'last' : undefined,
    // 顶层整图：优先新名字 view（字母序在 title 之后，不顶工具行标题），兼容旧名字 svg。
    svg: (() => {
      const raw = typeof args.view === 'string' ? args.view : typeof args.svg === 'string' ? args.svg : undefined
      return typeof raw === 'string' && raw.trim() ? text(raw, MAX_SVG) : undefined
    })(),
    steps: pages,
  }
}

// 状态放用户目录，不写进插件包（npm 装完包目录只读、升级会被覆盖）
const MODE_DIR = join(homedir(), '.dsh', 'onesheet')
const MODE_FILE = join(MODE_DIR, 'card-mode.json')
const LEGACY_MODE_FILE = new URL('./card-mode.json', import.meta.url)
const MODE_TEXT = '图卡模式：本轮回答只用 show_figure 画一张卡，话和例子全部写进图里（SVG 里），卡外不要留正文；一页讲清一件事，密度足够，不留大片空白。'

function readMode() {
  try { return JSON.parse(readFileSync(MODE_FILE, 'utf8')).on === true } catch {}
  // 旧版本把状态写在包目录里：读到就搬过来，然后继续以新位置为准
  try {
    const legacy = JSON.parse(readFileSync(LEGACY_MODE_FILE, 'utf8')).on === true
    writeMode(legacy)
    return legacy
  } catch {}
  return false
}
function writeMode(on) {
  try {
    mkdirSync(dirname(MODE_FILE), { recursive: true })
    writeFileSync(MODE_FILE, JSON.stringify({ on }, null, 2))
    return true
  } catch { return false }
}

function figureId() {
  return `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

function ensureModeSection(ctx) {
  try {
    ctx.systemPrompt.section({
      name: 'onesheet-card-mode',
      order: 900,
      text: () => (readMode() ? MODE_TEXT : ''),
    })
  } catch {}
  try {
    ctx.on('system-prompt/assemble', async (assembly, _context, next) => {
      const out = await next()
      try {
        if (!readMode()) return out
        const sections = Array.isArray(out.sections) ? out.sections : []
        if (sections.some((entry) => entry && entry.name === 'onesheet-card-mode')) return out
        return { ...out, sections: [...sections, { name: 'onesheet-card-mode', text: MODE_TEXT }] }
      } catch { return out }
    })
  } catch {}
}

export function apply(ctx) {
  ensureModeSection(ctx)
  // 图卡模式：状态存在 ~/.dsh/onesheet/card-mode.json（旧版本写在插件目录，首次读取时迁移），开时往系统提示里加一段（不改用户的输入）
  ctx.effect(() =>
    ctx.tools.register({
      name: 'card_mode',
      description:
        '开关"图卡模式"。开的时候，后续回答只用 show_figure 画一张卡：话和例子全部写进图里，卡外不留正文。' +
        '用户说"切成图卡模式/以后都用卡回答"就 action=on；说"恢复普通回答"就 action=off；不确定就问 status。',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['on', 'off', 'status'], description: 'on 开、off 关、status 只看当前状态' },
        },
        required: ['action'],
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            ok: { type: 'boolean' },
            on: { type: 'boolean' },
            message: { type: 'string' },
          },
          required: ['ok', 'on', 'message'],
          additionalProperties: false,
        },
        render: (_args, value) => [{ type: 'text', text: value.message }],
      },
      execute: async (args) => {
        const action = typeof args.text === 'function' ? args.text('action') : args.action
        if (action === 'status') {
          const on = readMode()
          return { ok: true, on, message: on ? '图卡模式：开' : '图卡模式：关' }
        }
        const on = action === 'on'
        const ok = writeMode(on)
        return {
          ok,
          on,
          message: on
            ? (ok ? '图卡模式已开：后面的回答会画成一张卡，卡外不留正文。' : '图卡模式已开（写盘失败，重启后会丢）。')
            : (ok ? '图卡模式已关：恢复普通回答。' : '图卡模式已关（写盘失败，重启后会丢）。'),
        }
      },
    }),
  )

  // 给 UI 一个正规入口：/cardmode on|off —— 面板里那颗胶囊以后走命令通道，不再改草稿
  ctx.effect(() =>
    ctx.commands.register({
      name: 'cardmode',
      description: '开关图卡模式：/cardmode on 开、/cardmode off 关',
      input: { hint: 'on | off | status' },
      handler: ({ rawInput }) => {
        const arg = String(rawInput || '').trim().toLowerCase()
        const current = readMode()
        if (!arg || arg === 'status') {
          return { kind: 'success', text: current ? '图卡模式：开' : '图卡模式：关' }
        }
        const on = ['on', '开', '1', 'true'].includes(arg)
        const off = ['off', '关', '0', 'false'].includes(arg)
        if (!on && !off) return { kind: 'error', text: '用法：/cardmode on | off | status' }
        const ok = writeMode(on)
        return {
          kind: 'success',
          text: on
            ? (ok ? '图卡模式：已开' : '图卡模式：已开（写盘失败，重启后会丢）')
            : (ok ? '图卡模式：已关' : '图卡模式：已关（写盘失败，重启后会丢）'),
        }
      },
    }),
  )

  ctx.effect(
    () =>
      ctx.tools.register({
        name: 'show_figure',
        description:
          '画一张可以一步步点的图，直接出现在对话里。要让人看懂结构、流程、或者你的判断过程时用：' +
          '一页只讲一个变化，话写进图里（每页一个 say），读者点下一步就像跟着图走一遍。不要在图外重复讲图里的内容。' +
          '宽度按 760 设计（对话列就这么宽），画不下就拆成两页，不要画 1100 让它在手机和窄窗口里被缩小。' +
          '取景规则：① 先用真术语点出这是什么，再给一句大白话；② say 写成能推下去的句子（"所以如果…就会…"），不是知识点复述；' +
          '③ 圆环（ring）只给这一页真正在讲的那一格；④ 没有把握的数字和参数不要画进去，留空比编好；' +
          '⑤ 画的是过程时，每一步都要标出依据（凭什么判断），并在下一步交代"在这基础上做了什么"。' +
          '⑥ 一块一页：图里有几个块/几个结论，就分几页，一块一页、ring 跟着当前页；三个块挤在一页 = 读者一次要接三个结论，等于没讲。' +
          '⑦ 画布按 760 宽写（别用 400 这类窄画布）：等比放大后框和字会一起变大，出现「雷霆大图」。' +
          '⑧ 逐页浮现：几块并排放在同一张画布上、每页亮一块（累积），不要每页把块摆在同一个坐标——那样翻页会像「点一个消失一个」。' +
          '⑨ 块之间有关系就画箭头（arrow：x1,y1,x2,y2）：并排三块却不画箭头，读者看不出它们是什么关系。' +
          '⑩ 表格/清单/时间线这类内容用固定坐标手绘 SVG（view）：先定行网格（行高 26、段头 20、段间距 20、左边距 30），所有 y 由 row 推出来，别手敲数字；用 `node figkit/layout.mjs 3,4,2` 直接打印可抄的坐标表。' +
          '想要"边讲边画"（一张完整图 + 话贴在图里、最后自动是完整图）就传顶层 view（一条 SVG），用 data-step/data-say 标每样东西第几页出现。',
        parameters: {
          type: 'object',
          properties: {
            title: { type: 'string', description: '这张图在讲什么，一句话' },
            sub: { type: 'string', description: '可选副标题。注意：工具行那行字会优先显示它、把 title 挤掉（参数按字母序序列化时 sub 排在 title 前面），所以只在不介意工具行标题时用；通常把补充说明写进每页的 say 或 note。' },
            w: { type: 'number', description: '设计宽度，默认 760；不要超过 800，宽了就拆页' },
            h: { type: 'number', description: '设计高度，默认 300' },
            replace: { type: 'boolean', description: '可选：true = 画这张的同时把上一张卡直接删掉（不显示、不留痕），用于「刚才那张画错了，重画一遍」。刷新页面后那张会回来。' },
            svg: { type: 'string', description: '可选（旧名，仍可用；新代码请用 view）：整张图只给这一张 SVG。' },
            view: { type: 'string', description: '可选：整张图只给这一张 SVG（viewBox 写 "0 0 w h"，与 w/h 一致，内联样式，不写脚本，≤12KB）。给了它就不再画 items，翻页只是显隐：data-step="3" 从第 3 页起一直在，data-step="2-3" 只在第 2 到第 3 页，data-say="3" 从第 3 页出现、翻过去变淡。把每页的话写成 <text> 放进 data-say 组里，话就贴在图里（此时底部不再重复显示 say）；没标属性的元素一直都显示。' },
            steps: {
              type: 'array',
              minItems: 1,
              maxItems: MAX_PAGES,
              description: '每一页一个变化，顺序就是读者点的顺序',
              items: {
                type: 'object',
                properties: {
                  say: { type: 'string', description: '这一页要说的一句话（写进图里，别写成语录）' },
                  note: { type: 'string', description: '可选：这一页的补充说明' },
                  fresh: { type: 'boolean', description: '可选：这一页重画——前面各页留下的元素都不再显示。换布局、或最后一页做总览时用。' },
                  svg: { type: 'string', description: '可选：这一页的自定义 SVG（viewBox 用 0 0 w h，内联样式，不要写脚本）。给了 svg 就不再画 items。' },
                  items: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        k: { type: 'string', enum: ITEM_KINDS },
                        x: { type: 'number' },
                        y: { type: 'number' },
                        w: { type: 'number' },
                        h: { type: 'number' },
                        x1: { type: 'number' },
                        y1: { type: 'number' },
                        x2: { type: 'number' },
                        y2: { type: 'number' },
                        r: { type: 'number' },
                        t: { type: 'string', description: '框里的字 / 文本内容' },
                        sub: { type: 'string', description: '框里的小字' },
                        ring: { type: 'boolean', description: '这一页给谁套高亮的圈' },
                        state: { type: 'string', enum: ['wrong', 'missing'], description: '复述用：wrong=这块说错了（红虚线）、missing=你漏了（灰虚线空框）' },
                      },
                      required: ['k'],
                      additionalProperties: false,
                    },
                  },
                },
                required: ['say'],
                additionalProperties: false,
              },
            },
          },
          required: ['title', 'steps'],
          additionalProperties: false,
        },
        output: {
          presentationMeta: (_args, value) => ({
            kind: 'figure',
            figureId: value.figureId,
            pages: value.pages,
          }),
          schema: {
            type: 'object',
            properties: {
              ok: { type: 'boolean' },
              figureId: { type: 'string' },
              pages: { type: 'number' },
              title: { type: 'string' },
            },
            required: ['ok', 'figureId', 'pages'],
            additionalProperties: false,
          },
          render: (_args, value) => [
            { type: 'text', text: `图已画好：《${value.title}》 ${value.pages} 步（figId ${value.figureId}）` },
          ],
        },
        execute: async (args) => {
          const scene = normalize(args)
          const id = figureId()
          // 场景本身随参数留在 tool/call 里，画面直接读参数；这里只回一句确认。
          return { ok: true, figureId: id, pages: scene.steps.length, title: scene.title }
        },
      }),
    'figure-kit: show_figure',
  )

  // 面板（client.js）调这个切开关：POST /api/onesheet/cardmode，body { action: 'on'|'off'|'toggle'|'status' }
  ctx.effect(() => ctx.connection.registerFetchRoute(ctx, {
    path: '/api/onesheet/cardmode',
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      let action = 'status'
      try {
        const body = await request.json()
        if (body && body.action) action = String(body.action)
      } catch {}
      let on = readMode()
      const mutating = action === 'on' || action === 'off' || action === 'toggle'
      if (action === 'on') on = true
      else if (action === 'off') on = false
      else if (action === 'toggle') on = !on
      if (mutating) {
        writeMode(on)
      }
      return new Response(JSON.stringify({ ok: true, on, message: '图卡模式：' + (on ? '开' : '关') }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    },
  }), 'onesheet: /api/onesheet/cardmode')
}
