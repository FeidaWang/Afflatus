# 选举结果页视觉重设计 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 `?layout=v2` 后面为维州 2026 立法议会提供一套以图表为主、互相联动的结果版面（半圆议席图、席位去向、三种着色的地图、等大席位图、散点图、哑铃图、席位带、重播时间轴）。

**Architecture:** 一个纯函数把「席位目录 + 快照 + 2022 基准」整理成每席一行的视图数据；每张图是一个「数据进、SVG 字符串出」的纯模块（与现有 `chamberMarkup`、`mapSvg` 同一风格），可单测。新文件 `src/pages/electionsVisual.js` 负责拼版面、联动和键盘操作，`elections.js` 只在开关条件满足时把主体交给它；不满足时走原路径，一行不变。发布器多写一个 `timeline.json` 供时间轴使用。

**Tech Stack:** 原生 JS 模块 + Vite；D3 子模块 `d3-scale`、`d3-shape`、`d3-force`、`d3-sankey`、`d3-interpolate`、`d3-array`；Vitest；Playwright。

**Spec:** `docs/superpowers/specs/2026-11-29-elections-visual-redesign-design.md`（执行者必须同时读它）。视觉对照：`prototypes/elections-visual-2026-11-29/index.html`（一次性样稿，不得在其上开发，不得从中复制 ECharts 代码）。

## Global Constraints

- 新版面只在三个条件同时满足时出现：网址带 `layout=v2`；议院是单席选区；快照里有 `comparison.offices[officeId]`。否则页面与现在逐字节一致，现有 `e2e/elections.spec.js` 不改且全部通过。
- 不引入 ECharts。只允许上面列出的六个 D3 子模块，且只能被 `elections.js` 这个按需加载的块引用；`electionsEntry.js` / `electionsHub.js` 不得直接或间接引用它们。
- 政党颜色、名称、字母标记只取自 `src/lib/electionRules.js` 的 `PARTIES`，不新增颜色。
- 「谁领先 / 是否已宣布」只取自 `seatStates()` 的结果（`leading` / `called` / `final` / `unavailable`），图表模块不得自己比较票数来判断领先。
- 状态画法：`leading` = 政党色按领先幅度变浅（两党对比 50% → 浅，62% 及以上 → 全色）；`called` 与 `final` = 全色 + 深色细描边；无领先者 = 中性灰 `#C7C8C4`；`stale` 沿用现有降饱和做法。新图里不用斜线填充。
- 色阶：工党摆动 0 到 −36 个百分点（上升按 0，超出截断），单一红 `#C8302E`；一国党得票 0 到 40%，单一橙 `#F36C21`。两届都没有工党候选人的选区在「工党摆动」下画中性灰。
- 每个可见文案都要有中英文两份，走现有的 `T(en, zh)`；`npm run lint:i18n` 通过。
- 每张图：`role="img"` + 一句 `aria-label` 概括；一个 Tab 停靠点，方向键在选区间移动，Enter 选中，Esc 取消。
- 390 px 宽度下页面不横向滚动。`prefers-reduced-motion` 时无过渡。
- `npm run css:check`（不新增 `!important`）通过。
- 提交信息沿用仓库风格 `feat(elections): …`，结尾加 `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`。

## Review Focus

1. 开票早期的快照（大多数选区 `contestLeader` 为空）：半圆图中间是灰色组、席位带最左是最低高度的灰色短柱、地图是灰色，不报错、不出现 `NaN`。→ Task 1、3、5 的测试。
2. 带 `layout=v2` 但快照没有 `comparison`（或切到上院）：回到旧版面，`layout=v2` 仍留在网址里。→ Task 2、7 的测试。
3. 线上没有 `timeline.json`（404 或格式不对）：时间轴不出现，现有重播条照常工作。→ Task 7 的测试。
4. 某选区两届都没有工党候选人、或 2022 当选方未知：摆动着色为灰，流向图归入「无 2022 对比」，选区卡显示「—」。→ Task 1、4 的测试。
5. 中文页 + 390 px + 最长选区名（`Narre Warren North`、`South-West Coast`）：选区卡和席位带标注不溢出。→ Task 8 的 e2e。

---

## 文件结构

| 文件 | 职责 |
|---|---|
| `src/lib/electionVisual.js`（新） | `visualEnabled`、`visualRows`、`shadeFill`、`visualTally` |
| `src/config/vicPriorWinners.generated.js`（新，生成） | 88 个选区的 2022 当选方 |
| `src/lib/electionCharts/hemicycle.js`、`seatStrip.js`、`seatFlow.js`、`dumbbell.js`、`scatter.js`、`atlas.js`、`equalSeats.js`、`timelineChart.js`（新） | 每张图一个纯函数 |
| `src/pages/electionsVisual.js`（新） | 版面、选区卡、联动、键盘、着色开关、重播绑定 |
| `src/pages/elections.js`（改） | 开关分支、把刷新和选中转给新版面、读取 `timeline.json` |
| `src/lib/electionState.js`（改） | `layout`、`shade` 两个网址状态 |
| `public/styles/elections.css`（改） | `.el-v2-*` 样式 |
| `scripts/elections/timeline.mjs`、`backfill-timeline.mjs`（新）；`publish.mjs`、`vec-public-store.mjs`、`build-vic-swing-baseline.mjs`（改） | 时间轴汇总文件与 2022 当选方 |
| `tests/electionVisual.test.js`、`tests/electionCharts.test.js`、`tests/electionTimeline.test.js`（新）；`tests/electionState.test.js`（改）；`e2e/elections-visual.spec.js`（新） | 测试 |

---

### Task 1: 视图数据与着色

**Files:**
- Create: `src/lib/electionVisual.js`, `src/config/vicPriorWinners.generated.js`
- Modify: `scripts/elections/build-vic-swing-baseline.mjs`, `package.json`（加六个 D3 子模块：`d3-scale@^4`、`d3-shape@^3`、`d3-force@^3`、`d3-sankey@^0.12`、`d3-interpolate@^3`、`d3-array@^3`）
- Test: `tests/electionVisual.test.js`

**Interfaces:**
- Consumes: `seatCatalogue`, `seatStates`, `raceIndex`, `vicPrimaryVotes`（`electionResults.js`）；`displayPartyId`、`PARTIES`（`electionRules.js`）；`snapshot.comparison.races[raceId].primary`。
- Produces:
  - `VIC_2022_WINNERS: Readonly<Record<seatId, partyId|null>>`
  - `visualEnabled(state, snapshot): boolean`（`state.layout === 'v2'`、议院 `positions` 全为 1、`snapshot?.comparison?.offices?.[state.office]` 存在）
  - `visualRows(seats, snapshot, states, priorWinners): Row[]`，`Row = { seatId, name:{en,zh}, areaId, index, status:'leading'|'called'|'final'|'none'|'unavailable', stale:boolean, party:string|null, leadPct:number|null, tcp:[{party,pct,name},{party,pct,name}]|null, primary:Record<partyId,number>, prior:{ winner:string|null, primary:Record<partyId,number> }, laborDelta:number|null, changed:boolean, progress:{reported,total} }`。`index` 是该席在 `seats` 里的位置。`leadPct` 是领先者的两党对比百分比。`laborDelta` 在两届都没有工党候选人时为 `null`。`changed` 仅当 `prior.winner` 与 `party` 都非空且不同时为真。
  - `shadeFill(row, shade:'result'|'labor'|'onenation', parties): { fill:string, ring:boolean }`（`ring` 表示已宣布的深色描边）
  - `visualTally(rows): Record<partyId|'none', number>`

- [ ] **Step 1: 写失败的测试**（`tests/electionVisual.test.js`，夹具沿用 `tests/electionResults.test.js` 里 `race()` / `candidate()` 的写法）

```js
it('一行一席，领先方与 seatStates 一致', () => {
  const rows = visualRows(seats, snapshot, seatStates(snapshot), { 'albert-park': 'labor' });
  expect(rows).toHaveLength(seats.length);
  expect(rows[0]).toMatchObject({ seatId: 'albert-park', status: 'leading', party: 'coalition', leadPct: 52.3, changed: true, prior: { winner: 'labor' } });
});
it('没有两党对比的选区没有领先者，也没有 NaN', () => {
  const row = visualRows(seats, noTcpSnapshot, seatStates(noTcpSnapshot), {})[0];
  expect(row).toMatchObject({ status: 'none', party: null, leadPct: null, tcp: null, changed: false });
});
it('两届都没有工党候选人时 laborDelta 为空，摆动着色为灰', () => {
  expect(noLabor.laborDelta).toBeNull();
  expect(shadeFill(noLabor, 'labor', PARTIES.au).fill).toBe('#C7C8C4');
});
it('领先按幅度变浅，已宣布为全色加描边', () => {
  expect(shadeFill({ ...lead, leadPct: 62 }, 'result', PARTIES.au)).toEqual({ fill: '#1F4E9C', ring: false });
  expect(shadeFill({ ...lead, leadPct: 50 }, 'result', PARTIES.au).fill).not.toBe('#1F4E9C');
  expect(shadeFill({ ...lead, status: 'final', leadPct: 50 }, 'result', PARTIES.au)).toEqual({ fill: '#1F4E9C', ring: true });
});
it('色阶在范围两端截断', () => {
  expect(shadeFill({ ...lead, laborDelta: -50 }, 'labor', PARTIES.au).fill).toBe('#C8302E');
  expect(shadeFill({ ...lead, laborDelta: 4 }, 'labor', PARTIES.au).fill).toBe(shadeFill({ ...lead, laborDelta: 0 }, 'labor', PARTIES.au).fill);
  expect(shadeFill({ ...lead, primary: { onenation: 55 } }, 'onenation', PARTIES.au).fill).toBe('#F36C21');
});
it('开关三个条件缺一不可', () => {
  expect(visualEnabled({ layout: 'v2', event: 'vic-2026', office: 'assembly' }, withComparison)).toBe(true);
  expect(visualEnabled({ layout: null, event: 'vic-2026', office: 'assembly' }, withComparison)).toBe(false);
  expect(visualEnabled({ layout: 'v2', event: 'vic-2026', office: 'council' }, withComparison)).toBe(false);
  expect(visualEnabled({ layout: 'v2', event: 'vic-2026', office: 'assembly' }, { ...withComparison, comparison: null })).toBe(false);
});
it('2022 当选方覆盖全部 88 席', () => {
  expect(Object.keys(VIC_2022_WINNERS)).toHaveLength(88);
});
```

- [ ] **Step 2:** Run `npx vitest run tests/electionVisual.test.js` — Expected: FAIL（模块不存在）。
- [ ] **Step 3:** `npm install` 六个 D3 子模块。
- [ ] **Step 4:** 在 `build-vic-swing-baseline.mjs` 末尾追加生成 `src/config/vicPriorWinners.generated.js`：每席取 `tcp` 里票数最多的一方；`tcp` 为空的 5 席（benambra、mildura、mornington、narracan、shepparton）先查该脚本读的 VEC 2022 结果包里是否有当选候选人的党派，有则用 `displayPartyId` 同样的归类写入，没有则写 `null`。文件头注释写明「Generated … Do not edit」。运行脚本生成文件并提交生成物。
- [ ] **Step 5:** 实现 `electionVisual.js`。变浅用 `d3-interpolate` 的 `interpolateRgb('#FAF8F4', color)(0.42 + 0.58 * clamp((leadPct - 50) / 12))`；摆动 `interpolateRgb('#FAF8F4', '#C8302E')(clamp(-laborDelta / 36))`；一国党 `(primary.onenation / 40)`。
- [ ] **Step 6:** Run `npx vitest run tests/electionVisual.test.js` — Expected: PASS。
- [ ] **Step 7:** Commit `feat(elections): add per-seat view data and shading for the visual layout`。

### Task 2: 网址状态 `layout` 与 `shade`

**Files:**
- Modify: `src/lib/electionState.js`
- Test: `tests/electionState.test.js`

**Interfaces:**
- Produces: 状态对象多两个字段 `layout: 'v2'|null`、`shade: 'result'|'labor'|'onenation'`（默认 `'result'`）；`withShade(state, shade)`。`withEvent(eventId, officeId, raceId, { view, area, layout, shade })`。`withOffice`、`withRace`、`withGeography` 都保留 `layout`；`withOffice` 把 `shade` 复位为 `'result'`。`serializeState` 仅在 `layout === 'v2'` 时写 `layout=v2`，仅在 `shade !== 'result'` 且 `layout === 'v2'` 时写 `shade=`。

- [ ] **Step 1: 写失败的测试**

```js
it('layout 和 shade 往返', () => {
  const s = parseState('?event=vic-2026&office=assembly&layout=v2&shade=labor');
  expect(s).toMatchObject({ layout: 'v2', shade: 'labor' });
  expect(serializeState(s)).toBe('?event=vic-2026&office=assembly&layout=v2&shade=labor');
});
it('未知值被丢弃，默认网址不变', () => {
  expect(parseState('?event=vic-2026&layout=v9&shade=rainbow')).toMatchObject({ layout: null, shade: 'result' });
  expect(serializeState(parseState('?event=vic-2026&office=assembly'))).toBe('?event=vic-2026&office=assembly');
});
it('换议院保留 layout、复位 shade；选席位两者都保留', () => {
  const s = parseState('?event=vic-2026&office=assembly&layout=v2&shade=onenation');
  expect(withOffice(s, 'council')).toMatchObject({ layout: 'v2', shade: 'result' });
  expect(withRace(s, 'albert-park')).toMatchObject({ layout: 'v2', shade: 'onenation', raceId: 'albert-park' });
});
```

- [ ] **Step 2:** Run `npx vitest run tests/electionState.test.js` — Expected: 新用例 FAIL。
- [ ] **Step 3:** 实现。
- [ ] **Step 4:** Run `npx vitest run tests/electionState.test.js` — Expected: 全部 PASS（含原有用例）。
- [ ] **Step 5:** Commit `feat(elections): carry layout and shade in the page URL`。

### Task 3: 半圆议席图与席位带

**Files:**
- Create: `src/lib/electionCharts/hemicycle.js`, `src/lib/electionCharts/seatStrip.js`
- Test: `tests/electionCharts.test.js`

**Interfaces:**
- Consumes: `Row`、`shadeFill`、`visualTally`（Task 1）。
- Produces:
  - `hemicycleSvg(rows, { parties, majority, lang }): string` — `<svg class="el-v2-hemi" viewBox="0 0 720 358">`；每席一个 `<g class="el-v2-mark" data-seat tabindex="-1">`（圆 + 政党字母 `tag[lang]`，已宣布的再加一个实心小点），第一席 `tabindex="0"`；从左到右的政党顺序固定为 `greens, labor, teal, other, (none), onenation, coalition`，党内按 `leadPct` 排，使最胶着的靠近对手一侧；中央 `<text class="el-v2-hemi-n">` 是席位最多的政党的席位数，其下一行「过半需 {majority} 席 / {majority} for a majority」。5 行，内半径 156，外半径 330，圆半径 14。
  - `seatStripSvg(rows, { parties, lang }): string` — `<svg class="el-v2-strip" viewBox="0 0 1200 210">`；按 `leadPct` 升序，`status:'none'` 的排最左、柱高 2；每席一根 `<rect class="el-v2-mark" data-seat>`（填充为领先方的政党全色）和其下一个 9px 高的 `<rect class="el-v2-prior" data-seat>`（2022 当选方色，未知为灰）；纵轴刻度 50 / 55 / 60 / 70；左右两端各一行文字标注最胶着和最稳的选区名与百分比。

- [ ] **Step 1: 写失败的测试**

```js
const parse = (svg) => new DOMParser().parseFromString(svg, 'image/svg+xml'); // vitest 环境用 jsdom，文件顶部加 // @vitest-environment jsdom
it('半圆图 88 个标记，中央数字是最大党的席位数', () => {
  const doc = parse(hemicycleSvg(rows88, { parties: PARTIES.au, majority: 45, lang: 'en' }));
  expect(doc.querySelectorAll('.el-v2-mark')).toHaveLength(88);
  expect(doc.querySelector('.el-v2-hemi-n').textContent).toBe('59');
  expect(doc.querySelectorAll('.el-v2-mark[tabindex="0"]')).toHaveLength(1);
  expect(doc.documentElement.getAttribute('aria-label')).toContain('59');
});
it('半圆图最左是绿党、最右是联盟党', () => {
  const marks = [...parse(svg).querySelectorAll('.el-v2-mark')].sort((a, b) => +a.dataset.x - +b.dataset.x);
  expect(byId[marks[0].dataset.seat].party).toBe('greens');
  expect(byId[marks.at(-1).dataset.seat].party).toBe('coalition');
});
it('全无领先者时不报错、无 NaN，中央数字为 0', () => {
  const svg = hemicycleSvg(rows88.map((r) => ({ ...r, status: 'none', party: null, leadPct: null })), opts);
  expect(svg).not.toContain('NaN');
  expect(parse(svg).querySelector('.el-v2-hemi-n').textContent).toBe('0');
});
it('席位带按幅度升序，无领先者在最左且最矮', () => {
  const bars = [...parse(seatStripSvg(mixedRows, opts)).querySelectorAll('rect.el-v2-mark')];
  expect(bars[0].dataset.seat).toBe(noneRow.seatId);
  expect(bars[0].getAttribute('height')).toBe('2');
  expect(bars.map((b) => b.dataset.seat).slice(1)).toEqual(sortedLeadIds);
});
```

（`data-x` 是标记圆心的横坐标，写在 `<g>` 上，供测试和方向键移动使用。）

- [ ] **Step 2:** Run `npx vitest run tests/electionCharts.test.js` — Expected: FAIL。
- [ ] **Step 3:** 实现两个模块。半圆布局：各行半径等距，每行席数按半径比例取整、差额补到最外行；所有点按角度从左到右排序后依次分配。
- [ ] **Step 4:** Run 同上 — Expected: PASS。
- [ ] **Step 5:** Commit `feat(elections): draw the hemicycle and the seat strip`。

### Task 4: 席位去向、哑铃图、散点图

**Files:**
- Create: `src/lib/electionCharts/seatFlow.js`, `dumbbell.js`, `scatter.js`
- Test: `tests/electionCharts.test.js`

**Interfaces:**
- Produces:
  - `seatFlowSvg(rows, { parties, lang }): string` — `<svg class="el-v2-flow">`；左列 2022 当选方、右列当前领先方，`d3-sankey`（`nodeWidth 14`、`nodePadding 16`、不重排节点顺序）；每条带 `<path class="el-v2-flow-link" data-from data-to data-count>`；节点标签「政党名 席数」；`prior.winner` 为空的归入节点 `na`（「无 2022 对比 / No 2022 baseline」），`party` 为空的归入 `none`。
  - `dumbbellSvg(partyRows, { parties, lang }): string` — 入参是 `snapshot.comparison.offices[officeId].parties`；按 `currentPct` 降序每党一行；空心圆 = `priorPct`，实心圆 = `currentPct`；横轴 0–40%；行尾文字 `currentPct` 一位小数加 `%`、`deltaPp` 带正负号一位小数（负号用 `−`）。
  - `scatterSvg(rows, { parties, lang }): string` — 横轴 `laborDelta`、纵轴 `primary.onenation`；每席一个 `<circle class="el-v2-mark" data-seat>`，填充为领先方政党色（无领先者为灰）；`laborDelta === null` 的席位不画。

- [ ] **Step 1: 写失败的测试**

```js
it('流向图的带子席数之和等于总席数，未知 2022 归入 na', () => {
  const links = [...parse(seatFlowSvg(rows88, opts)).querySelectorAll('.el-v2-flow-link')];
  expect(links.reduce((n, l) => n + +l.dataset.count, 0)).toBe(88);
  expect(links.filter((l) => l.dataset.from === 'na').reduce((n, l) => n + +l.dataset.count, 0)).toBe(5);
  expect(links.find((l) => l.dataset.from === 'labor' && l.dataset.to === 'coalition').dataset.count).toBe('32');
});
it('哑铃图每党一行，数字格式固定', () => {
  const text = parse(dumbbellSvg(statewide, opts)).documentElement.textContent;
  expect(text).toContain('35.5%'); expect(text).toContain('+1.0'); expect(text).toContain('−18.9');
});
it('散点图跳过没有工党对比的选区', () => {
  expect(parse(scatterSvg([...rows88.slice(0, 10), noLabor], opts)).querySelectorAll('circle.el-v2-mark')).toHaveLength(10);
});
```

（`rows88` 与 `statewide` 取自 `prototypes/elections-visual-2026-11-29/data.js` 里同一份快照，整理成夹具 `tests/helpers/vicVisualFixture.js`；其中 32、5、35.5 等数字是该快照的真实值。）

- [ ] **Step 2:** Run — Expected: FAIL。
- [ ] **Step 3:** 实现。
- [ ] **Step 4:** Run — Expected: PASS。
- [ ] **Step 5:** Commit `feat(elections): draw seat flow, vote dumbbell and swing scatter`。

### Task 5: 地图与等大席位图

**Files:**
- Create: `src/lib/electionCharts/atlas.js`, `equalSeats.js`
- Test: `tests/electionCharts.test.js`

**Interfaces:**
- Consumes: 地图 JSON（`features[].{id,d,b,c}`）；`bindFeatures`（`electionGeography.js`）把要素对应到席位；`shadeFill`。
- Produces:
  - `atlasSvg(map, rows, { shade, parties, lang, box, label }): string` — `<svg class="el-v2-atlas" viewBox="{box}">`，`overflow` 由 CSS 设为 hidden；每席一个 `<path class="el-v2-mark" data-seat>`；`ring` 为真时加 `class="is-declared"`。
  - `atlasBoxes(map, rows): { state:[x,y,w,h], metro:[x,y,w,h] }` — `state` 是全部要素外框加 30 的边距；`metro` 是 `areaId` 含 `metropolitan` 的要素外框加 30 的边距。
  - `equalSeatLayout(map, rows, { width, height, r }): Array<{ seatId, x, y }>` — 目标位置 = 一半线性地理位置 + 一半按坐标排序的名次位置；`d3-force`（`forceX`/`forceY` 强度 0.1、`forceCollide(r + 1.5)` 迭代 4）跑 400 步，每步把坐标夹在画布内。结果确定（同输入同输出）。
  - `equalSeatsSvg(layout, rows, { shade, parties, lang, r }): string` — 每席一个 `<circle class="el-v2-mark" data-seat>`。

- [ ] **Step 1: 写失败的测试**

```js
it('地图每席一条路径，着色跟随 shade', () => {
  const a = parse(atlasSvg(map, rows88, { ...opts, shade: 'result', box: atlasBoxes(map, rows88).state }));
  expect(a.querySelectorAll('path.el-v2-mark')).toHaveLength(88);
  const b = parse(atlasSvg(map, rows88, { ...opts, shade: 'onenation', box: atlasBoxes(map, rows88).state }));
  expect(b.querySelector('[data-seat="brunswick"]').getAttribute('fill')).not.toBe(a.querySelector('[data-seat="brunswick"]').getAttribute('fill'));
});
it('墨尔本外框落在全州外框之内', () => {
  const { state, metro } = atlasBoxes(map, rows88);
  expect(metro[2]).toBeLessThan(state[2]); expect(metro[0]).toBeGreaterThan(state[0]);
});
it('等大席位图不重叠、不出界、可重复', () => {
  const l = equalSeatLayout(map, rows88, { width: 560, height: 380, r: 13.5 });
  expect(l).toEqual(equalSeatLayout(map, rows88, { width: 560, height: 380, r: 13.5 }));
  for (const p of l) { expect(p.x).toBeGreaterThanOrEqual(13.5); expect(p.x).toBeLessThanOrEqual(546.5); }
  const close = l.flatMap((p, i) => l.slice(i + 1).map((q) => Math.hypot(p.x - q.x, p.y - q.y))).filter((d) => d < 24);
  expect(close).toHaveLength(0);
});
```

- [ ] **Step 2:** Run — Expected: FAIL。 **Step 3:** 实现。 **Step 4:** Run — Expected: PASS。
- [ ] **Step 5:** Commit `feat(elections): draw the shaded atlas and the equal-size seat map`。

### Task 6: 时间轴汇总文件与时间轴图

**Files:**
- Create: `scripts/elections/timeline.mjs`, `scripts/elections/backfill-timeline.mjs`, `src/lib/electionCharts/timelineChart.js`
- Modify: `scripts/elections/publish.mjs`, `scripts/elections/vec-public-store.mjs`（`validPublicDocument` 接受 `timeline.json`）
- Test: `tests/electionTimeline.test.js`, `tests/electionCharts.test.js`

**Interfaces:**
- Produces:
  - `timelineEntry(snapshot, officeId, seats): { snapshotId, publishedAt, formal:number, seats:Record<partyId|'none',number>, lead:number[] }` — `lead[i]` 是 `seats[i]` 的领先方在 `PARTIES.au` 里的下标，无领先者为 `-1`；领先方由 `seatStates(snapshot)` 给出。
  - `timelineDocument(entries): { schemaVersion:1, eventId:'vic-2026', office:'assembly', entries }`；`validTimeline(doc): boolean`（`entries` 按 `publishedAt` 升序、每条 `lead.length === 88`、`seats` 各值之和为 88）。
  - `publishVecLatest` 在指针推进成功之后，读线上 `timeline.json`（没有则空），追加 `next.history` 里尚未出现的快照的条目并写回 `${VEC_EVENT}/timeline.json`。这一步失败只记日志，返回值仍是 `'published'`，不影响指针。
  - `node scripts/elections/backfill-timeline.mjs <store-dir> [--write]`：从本地存储目录读 `latest.json` 的全部历史，生成完整 `timeline.json`；不带 `--write` 只打印条数和字节数，带 `--write` 才写线上（需要与发布器相同的凭据）。
  - `timelineSvg(doc, { parties, lang, majority, index }): string` — `<svg class="el-v2-timeline">`；各党领先席位数的堆叠阶梯面积（`d3-shape` 的 `stack` + `area().curve(curveStepAfter)`），堆叠顺序自下而上 `coalition, onenation, teal, greens, labor, none`；`majority` 处一条横线并标数字；`index` 处一条竖线 `<line class="el-v2-timeline-now">`；横轴按墨尔本时间 `HH:mm`。

- [ ] **Step 1: 写失败的测试**

```js
it('条目的席数之和为总席数，领先方与页面一致', () => {
  const e = timelineEntry(snapshot, 'assembly', seats);
  expect(Object.values(e.seats).reduce((a, b) => a + b, 0)).toBe(seats.length);
  expect(e.lead).toHaveLength(seats.length);
  const states = seatStates(snapshot);
  seats.forEach((s, i) => expect(e.lead[i]).toBe(states[s.seatId]?.party ? PARTIES.au.findIndex((p) => p.id === states[s.seatId].party) : -1));
});
it('校验拒绝乱序和长度不对的文件', () => {
  expect(validTimeline(timelineDocument([a, b]))).toBe(true);
  expect(validTimeline(timelineDocument([b, a]))).toBe(false);
  expect(validTimeline({ ...timelineDocument([a]), entries: [{ ...a, lead: [0] }] })).toBe(false);
});
it('发布器在已有文件上只追加新快照；时间轴写入失败不影响发布结果', async () => {
  expect(await publishVecLatest(store, { env, fetchImpl: failingTimelinePut })).toBe('published');
});
it('时间轴图有过半线和当前位置线', () => {
  const doc = parse(timelineSvg(timelineDocument(entries51), { parties: PARTIES.au, lang: 'en', majority: 45, index: 10 }));
  expect(doc.querySelector('.el-v2-timeline-now')).not.toBeNull();
  expect(doc.documentElement.textContent).toContain('45');
});
```

（发布器的测试沿用 `tests/electionCollector.test.js` 里假存储的写法。）

- [ ] **Step 2:** Run `npx vitest run tests/electionTimeline.test.js tests/electionCharts.test.js` — Expected: FAIL。
- [ ] **Step 3:** 实现。实现前先读 `api/election-feed.js` 和 `vercel.json` 里 `/elections-feed/` 的转发规则，确认 `/elections-feed/vic-2026/timeline.json` 会被原样转到公共存储；若规则按文件名白名单放行，把 `timeline.json` 加进去并为它补一条测试。
- [ ] **Step 4:** Run — Expected: PASS。
- [ ] **Step 5:** 用 `scripts/elections/serve-local.mjs` 的本地存储跑一次不带 `--write` 的回填，确认打印的条数等于历史长度、字节数小于 30 KB。**不要带 `--write` 运行**：线上回填由站主执行（写进交付说明）。
- [ ] **Step 6:** Commit `feat(elections): publish a compact count timeline and chart it`。

### Task 7: 版面、选区卡与联动

**Files:**
- Create: `src/pages/electionsVisual.js`
- Modify: `src/pages/elections.js`（`renderConsole`、`refreshResults`、`applyState`、`syncSelection`、重播部分），`public/styles/elections.css`
- Test: 本任务以 Task 8 的 e2e 为验收；先在这里写 e2e 的前三条让它们失败。

**Interfaces:**
- Consumes: Task 1–6 的全部产出；`elections.js` 里现有的 `renderRaces`、`renderVicPrimary`、`renderDrawer`、`selectSeat`、`go`、`withShade`、`stepReplay`、`feed`。
- Produces（`electionsVisual.js`）:
  - `renderVisual(ctx): string` — 返回 `#el-v2` 的 HTML。`ctx = { event, office, seats, rows, snapshot, map, state, lang, parties, timeline, replayIndex }`。
  - `refreshVisual(ctx): void` — 快照变化或着色变化时原地重画各图，保留焦点和滚动位置。
  - `bindVisual(root, { onSelect(seatId), onShade(shade), onReplay(index), onPlay() }): () => void` — 绑定事件，返回解绑函数。
  - `focusVisualSeat(seatId|null): void` — 联动高亮。

- [ ] **Step 1:** 在 `e2e/elections-visual.spec.js` 写 Task 8 的前三条用例（版面出现 / 旧版面不变 / 回退），Run `npx playwright test e2e/elections-visual.spec.js` — Expected: FAIL。
- [ ] **Step 2: 版面。** `renderConsole` 在 `visualEnabled(state, shown?.snapshot)` 为真时，把命令栏、滚动条、来源面板之后的主体换成 `renderVisual`；为假时走原代码。HTML 结构与顺序：

```
#el-v2
  .el-v2-head      半圆图（含政党计数行，图标 + 名称 + 数字） | 席位去向
  .el-v2-shades    三个按钮 [data-shade]，aria-pressed；右侧色带图例
  .el-v2-atlas-row 全州地图 + 大墨尔本地图（保留现有「找选区」搜索和大区筛选） | 选区卡 #el-v2-card
  .el-v2-compare   等大席位图 | 散点图
  .el-v2-votes     哑铃图 + <details>「以表格查看」→ 现有 renderVicPrimary 的表格
  .el-v2-strip-row 席位带 + <details>「以表格查看」→ 现有 renderRaces 的完整表格
  .el-v2-replay    时间轴 + 播放按钮 + 拖动条（仅当 timeline 有效且条目 ≥ 2）
```

  每个区块上方只有一行小号等宽大写说明（文案照样稿），不加段落文字。<900 px 单列，用 CSS `order` 排成：head → shades → atlas → strip → votes → compare → replay。
- [ ] **Step 3: 选区卡。** `#el-v2-card` 显示 `state.raceId` 对应的席位；没有选中时显示 `leadPct` 最小的席位。内容：选区名、大区、`已报 x/y 投票站`、`2022 {当选方|—} → {领先方}`、两党对比条（两段，段内写百分比，下方两位候选人姓名）、各党首选票两条细条（灰 = 2022，政党色 = 2026）和变化值；下半部分嵌入现有 `renderDrawer` 的判定依据与来源时间。<900 px 时不渲染卡片，点击席位打开现有底部抽屉。
- [ ] **Step 4: 联动与选中。** `#el-v2` 上委托 `pointerover` / `pointerout` / `focusin`：给所有 `[data-seat="{id}"]` 加 `is-linked`，卡片临时显示该席；离开后回到选中席位。点击或 Enter 调 `onSelect` → 现有 `selectSeat`（写 `race=`）。每张图内方向键按标记的几何位置移到最近的邻席（半圆图和席位带按顺序左右移动），Esc 清除选中并把焦点留在原标记。大区筛选：不属于该大区的标记加 `is-dim`，计数不变。
- [ ] **Step 5: 着色。** 点击 `[data-shade]` → `go(withShade(state, shade), { push: false })` → `refreshVisual`；两张地图和等大席位图换色，图例换成对应色带。
- [ ] **Step 6: 快照刷新与重播。** `refreshResults` 在新版面下改调 `refreshVisual`（滚动条、来源、页脚的刷新保持原样）。`syncFeed` 成功后用 `fetchFeedJson(`${base}/${event.id}/timeline.json`)` 读一次时间轴，`validTimeline` 不通过或 404 时 `timeline = null`，此时 `.el-v2-replay` 不渲染、改为渲染现有的 `renderReplay()` 重播条。拖动条和播放按钮调用现有 `stepReplay(index)` / `toggleReplayPlay()`；重播中页面顶部的政党计数和所有图跟随 `shown` 快照。
- [ ] **Step 7: 样式。** `public/styles/elections.css` 追加 `.el-v2-*`：沿用 `--el-*` 变量；`.el-v2-mark.is-linked{stroke:var(--el-ink);stroke-width:2.6}`、`.is-declared{stroke:var(--el-ink);stroke-width:1.2}`、`.is-dim{opacity:.25}`、`.is-stale` 用现有降饱和滤镜；`.el-v2-atlas{overflow:hidden}`；`@media (prefers-reduced-motion: reduce)` 关闭过渡。
- [ ] **Step 8:** Run `npx playwright test e2e/elections-visual.spec.js` — Expected: 前三条 PASS。Run `npx playwright test e2e/elections.spec.js` — Expected: 全部 PASS（旧版面未变）。
- [ ] **Step 9:** Commit `feat(elections): assemble the linked visual layout behind layout=v2`。

### Task 8: 端到端验收与性能基线

**Files:**
- Create/Modify: `e2e/elections-visual.spec.js`
- Modify: `lighthouse-baseline.json`（及 `scripts/run-lighthouse.mjs` 里的路由表，如路由在那里登记）

**Interfaces:**
- Consumes: `e2e/elections.spec.js` 第 790–830 行附近现有的维州假数据源写法（`window.__ELECTION_FEED_BASE__` + `page.route('**/elections-feed/vic-2026/**')`）。把那段搭建代码提成 `e2e/helpers/vicFeed.js` 的 `serveVicFeed(page, { stage, timeline })` 供两个 spec 共用；`timeline` 为 `null` 时该路径返回 404。

- [ ] **Step 1: 写用例**（`const V2 = '/en/elections.html?event=vic-2026&office=assembly&layout=v2'`）

```js
test('新版面出现，政党计数与快照一致', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto(V2);
  await expect(page.locator('#el-v2')).toBeVisible();
  await expect(page.locator('.el-v2-hemi .el-v2-mark')).toHaveCount(88);
  await expect(page.locator('.el-v2-hemi-n')).toHaveText(String(expectedTop));
});
test('不带 layout=v2 时页面是旧版面', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline });
  await page.goto('/en/elections.html?event=vic-2026&office=assembly');
  await expect(page.locator('#el-v2')).toHaveCount(0);
  await expect(page.locator('#el-tally')).toBeVisible();
});
test('切到上院回到旧版面，layout 留在网址里', async ({ page }) => {
  await page.goto(V2); await page.getByRole('button', { name: 'Council' }).click();
  await expect(page.locator('#el-v2')).toHaveCount(0);
  expect(page.url()).toContain('layout=v2');
});
test('指到一个选区，所有图里同一选区高亮，卡片显示它', async ({ page, isMobile }) => {
  test.skip(isMobile);
  await page.goto(V2); await page.locator('.el-v2-strip [data-seat="brunswick"]').first().hover();
  await expect(page.locator('[data-seat="brunswick"].is-linked')).toHaveCount(await page.locator('[data-seat="brunswick"]').count());
  await expect(page.locator('#el-v2-card h2')).toHaveText('Brunswick');
});
test('点击选中写入网址，刷新后仍选中', async ({ page }) => { /* race=brunswick；reload；#el-v2-card h2 仍是 Brunswick */ });
test('着色开关写入网址并改变地图颜色', async ({ page }) => { /* 点「One Nation vote」→ url 含 shade=onenation；某选区 fill 改变；reload 后按钮仍 aria-pressed=true */ });
test('拖动时间轴，政党计数变成那一刻的数字', async ({ page }) => { /* 把 range 设为 0 → .el-v2-hemi-n 等于 timeline.entries[0] 的最大党席数 */ });
test('没有 timeline.json 时用旧的重播条', async ({ page }) => {
  await serveVicFeed(page, { stage: 'counting', timeline: null });
  await page.goto(V2);
  await expect(page.locator('.el-v2-replay')).toHaveCount(0);
  await expect(page.locator('#el-replay')).toBeAttached();
});
test('开票早期大多数选区无领先者，页面不报错', async ({ page }) => { /* stage: 'early'；无 pageerror；.el-v2-hemi-n 可见；innerHTML 不含 NaN */ });
test('键盘：Tab 进半圆图，方向键移动，Enter 选中，Esc 取消', async ({ page, isMobile }) => { test.skip(isMobile); /* … */ });
test('中文页 390 px 不横向滚动，文案为中文', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(V2.replace('/en/', '/zh/') + '&race=narre-warren-north');
  await noOverflow(page);
  await expect(page.locator('.el-v2-hemi')).toContainText('过半需 45 席');
});
test('无障碍扫描无严重问题', async ({ page }) => { /* AxeBuilder，与现有 spec 相同的规则集 */ });
test('日历页不下载 D3', async ({ page }) => {
  const scripts = []; page.on('response', (r) => r.url().endsWith('.js') && scripts.push(r.url()));
  await page.goto('/en/elections.html');
  for (const url of scripts) expect(await (await page.request.get(url)).text()).not.toContain('forceCollide');
});
```

- [ ] **Step 2:** Run `npm run test:e2e -- e2e/elections-visual.spec.js e2e/elections.spec.js` — Expected: 全部 PASS。失败的修到通过（端口 4173 若被别的 worktree 占用，先核对失败截图的页头，见仓库备忘）。
- [ ] **Step 3: 性能基线。** 在本分支的构建上，对 `/en/elections.html?event=vic-2026&office=assembly` 跑三次 Lighthouse 记下中位数作为「旧版面基线」；再对带 `&layout=v2` 的网址跑三次。把两条路由按现有格式登记进 `lighthouse-baseline.json`。验收：v2 的 LCP、TBT、CLS 不超过 `releaseBudgets`（2500 / 200 / 0.1），性能分不低于旧版面基线超过 `regressionAllowance`（0.05）。不达标时先查 D3 是否被整包引入（只应有六个子模块）。
- [ ] **Step 4:** Run `npm test && npm run lint:i18n && npm run css:check && npm run typecheck && npm run build` — Expected: 全部通过。
- [ ] **Step 5:** Commit `test(elections): cover the visual layout end to end and record its performance baseline`。

---

## 交付说明（完成后告诉站主）

- 验收网址：`/en/elections.html?event=vic-2026&office=assembly&layout=v2` 与 `/zh/…` 同参数。
- 时间轴要等站主运行 `node scripts/elections/backfill-timeline.mjs <store-dir> --write` 回填后才会在线上出现；在那之前新版面显示旧的重播条。
- 把新版面设为默认、并据此改写旧 e2e，是验收之后的另一项工作，不在本计划内。
