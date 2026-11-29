# 给 Codex 的提示词：维州立法院 RSI AI 席位推算（后端）

日期：2026-11-29。用途：站主把下面「提示词」一节整段交给 Codex，让它写后端算法。
前端已在分支 `claude/elections-page-visualization-7024e4` 读取这份数据格式（见「数据格式」），Codex 不需要改前端。

---

## 提示词

你在 feida.au 的仓库 afflatus（Vite 多页原生 JS）里工作。任务：为 2026 维州立法院（Legislative Council）写 RSI AI 席位推算，由现有采集程序在每批 VEC 数据进来时计算，写进快照里每个立法院大区的 `race.projection`。页面会把推算出的席位画进议事厅，标为「Projected by RSI AI」。

### 背景

- 立法院 40 席，8 个大区，每区 5 席，单一可转移票制（STV），当选定额 = 有效票 ÷ 6 + 1（约 16.7%）。计票期间 VEC 只公布各大区第一优先票（按团体 `vec-group-*`，外加未分组候选人），不公布席位分配。正式结果要等 VEC 分配偏好后宣布。
- 立法议会已有类似推算：`scripts/elections/vic-projection.mjs`（`updateVicProjection`，版本号 `VIC_PROJECTION_VERSION`），由 `scripts/elections/collector.mjs` 调用（`replayVicProjections`，以及发布时对每个 race 调用 `updateVicProjection`）。请先读懂它：何时给出 projected、何时 pending、何时 withdrawn、如何在新数据进来后保持或撤回、如何从存档回放初始化。立法院推算按同样的方式接入。
- 2022 年基准：`scripts/elections/data/vic-2022-comparison.json`（含立法院各区上届得票）。2022 年各区实际当选结果可以从 VEC 官网核对。
- 团体名到党派的对应：`groupAsCandidate()`、`displayPartyId()`（`src/lib/electionRules.js`）。
- 请先核实 2026 年维州立法院是否仍使用团体投票（group voting tickets）。如果仍使用，偏好流向由团体票决定，可以从 VEC 公布的团体票（Group Voting Tickets）推出；如果已废除，偏好流向只能估计，推算必须更保守。把结论和来源写进代码注释和交付说明。

### 方法要求

1. 只推算有把握的席位，其余留作待定。一个大区可以先推算 1–2 席，之后再增加。
2. 至少做到：按完整定额（quota）计算稳妥当选的席位。例如某团体第一优先票已超过 2 个定额，且在合理的剩余票型变化下仍保持，就推算 2 席。余下的席位只有在偏好分配的各种合理情形下结果都相同时，才可以推算。
3. 剩余未计票要做压力测试：按投票方式（普通、提前、邮寄等）和大区历史投票率估计还剩多少票，并在最不利情形下检验。可参考立法议会推算的 `TYPE_STRESS` 和 `turnoutScenarios` 的做法。
4. 结果要稳定：新数据进来时，已推算的席位只在证据确实改变时才撤回（`withdrawn`），不能来回跳。
5. VEC 一旦宣布该区结果（`race.decision.status` 不再是 `uncalled`），就不再推算。

### 数据格式（必须严格遵守，前端和校验已按此实现）

每个立法院大区的 race 上：

```js
race.projection = {
  version: 'vic-council-<名称>-v1',   // 字符串，算法改动时递增
  status: 'pending' | 'projected' | 'withdrawn',
  reason: '...',                      // 可选，简短的英文原因代码
  seats: [                            // 仅 status === 'projected' 时必需
    { candidateId: 'vec-group-23207', count: 2 },  // 该区的团体（race.candidates 里的 candidateId）
    { candidateId: 'vec-group-23030', count: 1 },
  ],
  decidedAt: '2026-11-29T04:05:01.000Z', // projected / withdrawn 时必需，ISO 时间
  evidenceAt: '...',                  // 可选
};
```

校验规则见 `src/lib/electionResults.js` 的 `validCouncilProjection()`：
- 只用于 `eventId === 'vic-2026'`、`office === 'council'`、`provenance.sourceId === 'vec-2026'`；
- `projected` 时 `race.decision.status` 必须是 `uncalled`；`seats` 非空，`candidateId` 不重复且都属于该区，`count` 为正整数，合计不超过 `race.positions`（5）；
- `projected` 和 `withdrawn` 都要有合法的 `decidedAt`；`pending` 只需 `version` 和 `status`。

不合格的推算会让整个大区被拒收，所以写进快照前先用这个校验。

`seats` 的合计变化（例如从 2 席增加到 3 席）也应当在 `raceChanges()`（`src/lib/electionResults.js`）里产生一条 `projection` 变动，供页面的变动条显示。目前那里只比较 `candidateId`（立法议会用），立法院要按 `seats` 比较。这一处可以改。

### 范围和限制

- 只改后端：`scripts/elections/` 下新增或修改文件、`src/lib/electionResults.js` 的 `raceChanges()`，以及对应的测试（`tests/`）。不要改 `src/pages/`、`public/styles/`、`e2e/`。
- 不要发布、部署、写生产存储；不要用 `--write` 运行任何回填脚本。只在本地快照目录上验证。
- 测试：单元测试覆盖定额边界、压力测试、撤回、已宣布后停止、校验失败的输入；用 2026-11-29 的真实快照（本地副本）跑一遍，列出每区推算了几席、哪些团体、哪些待定。
- 跑通 `npm test && npm run lint:i18n && npm run css:check && npm run typecheck && npm run build`。
- 交付说明用中文，写清：方法、团体投票票是否仍然有效及来源、各区在当前快照下的推算结果、已知局限。
