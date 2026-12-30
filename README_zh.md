<p align="center">
  <a href="https://github.com/ryanccj/rc-flow">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/banner-dark.svg" />
      <source media="(prefers-color-scheme: light)" srcset="./docs/assets/banner-light.svg" />
      <img alt="rc-flow — 面向 AI Coding Agent 的規格驅動工作流" src="./docs/assets/banner-light.svg" width="100%" />
    </picture>
  </a>
</p>

<div align="center">

![Version](https://img.shields.io/badge/version-0.1.0-3b82f6?style=flat-square)
![Node.js](https://img.shields.io/badge/node-%3E%3D22-339933?style=flat-square&logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178c6?style=flat-square&logo=typescript&logoColor=white)
![Skills](https://img.shields.io/badge/skills-14-6366f1?style=flat-square)
[![License: MIT](https://img.shields.io/badge/license-MIT-64748b?style=flat-square)](./LICENSE)

[English](./README.md) | [zh-TW](./README_zh.md)

</div>

**rc-flow** 是一套規格驅動的工作流，支援 **Antigravity**、**Claude Code**、**Codex**、**Copilot CLI**。它以版本化的 `specs/` 狀態機、角色隔離與確定性檢查取代零散 Prompt，適合多層複雜專案（前端、後端、資料庫與 K8s）。

- **角色隔離管線**：拆分規劃（`rc-plan`）、獨立 AI 審查閘門（`rc-gate`）、乾淨 Context TDD（`rc-apply`）與實證審查（`rc-review`）；規劃前可選配 `rc-research` 處理參數或效能尋優。
- **驗證與規格追溯**：永久編號透過 `# Covers: <ID>` 綁定測試，分層驗證 **L1** 單元、**L2** 真實環境（API/E2E）與 **L3** 人工檢核，並由零 Token 的 `rc lint` 把關。
- **跨工具單一真相來源**：共用單一 `AGENTS.md` 與 `.agents/skills/`，採逐技能軟連結（不覆蓋 `.claude/settings*.json` 與既有自訂技能）。

## 工作流總覽

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/workflow-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./docs/assets/workflow-light.svg" />
  <img alt="rc-flow 橫向工作流示意圖" src="./docs/assets/workflow-light.svg" width="100%" />
</picture>

所有變更皆匯聚進**同一條核心交付管線**（`rc-plan` → `rc-gate` → `rc-apply` → `rc-review` → `rc-pr` → `rc-archive`），並由 **`rc lint`** 作為跨階段 CLI 護欄。進入 `rc-plan` 前，可視需要選用 **`rc-explore`**（需求模糊釐清）或 **`rc-research`**（指標尋優實驗迴圈，內部文件中常稱 *Track B*）；若範圍已經明確，直接從 `rc-plan` 開始即可。遇到報錯或測試失敗時，隨時可獨立呼叫 **`rc-debug`**。

## 快速開始

環境需求：**Node.js `>= 22.0.0`**。

```bash
# 從 npm 全域安裝（提供 `rc` 與 `rc-flow` 指令；若本機已有其他 `rc` 指令衝突可直接使用 `rc-flow`）
npm install -g rc-flow

# 在目標專案初始化（或使用 `npx rc-flow init` 單次執行）
cd /path/to/your-project
rc init
rc link --check   # 驗證 Claude Code、Codex、Copilot 與 Antigravity 軟連結
```

升級全域套件後，安全更新既有專案的內建技能（不覆蓋 `AGENTS.md`、`specs/README.md` 或自訂技能）：

```bash
npm install -g rc-flow@latest
rc update --dry-run   # 預覽將更新的技能與受保護的本機修改
rc update             # 套用內建技能更新並重新同步軟連結
```

## 在 Agent 中實際使用

在 **Claude Code**、**Antigravity** 與 **GitHub Copilot CLI** 中皆可直接以 `/rc-<name>` 呼叫技能，在 **Codex** 中則使用 `$rc-<name>`。

### 1. 標準功能開發流程

```text
You: /rc-explore 我們想幫高吞吐任務加上 batch inference，但不確定佇列應該放在哪一層。
AI:  唯讀盤點 docs/、specs/domains/ 與既有 worker 程式碼。
     每回合只問 1–2 個關鍵問題，比較 2 種方案並建議範圍與領域（`inference`）。

You: /rc-plan 幫 feat 101 batch-inference（domain: inference）產出規格與設計。
AI:  若目錄尚未建立會自動執行 `rc new` 產生 specs/changes/feat-101-batch-inference/，
     接著填寫 proposal.md、design.md 的契約與 Migration & Compatibility、
     delta/inference/spec.md 的永久編號（INF-A1）、L1/L2/L3 test.md 與分組切片 tasks.md。

You: /rc-gate 在開始寫程式前幫我審查 feat-101-batch-inference。
AI:  （獨立唯讀 AI Reviewer）交叉比對 Issue、specs/domains/、影響半徑、
     待釐清問題與 `rc lint --change feat-101-batch-inference`，
     輸出 APPROVE / REVISE / BLOCK 摘要供人工拍板。

You: /new
You: /rc-apply feat-101-batch-inference
AI:  依 tasks.md 逐切片執行 L1 Red-Green-Refactor TDD，在測試標註 `# Covers: INF-A1a`；
     途中順手發現的無關問題以 `rc finding` 記錄（避免 Scope Creep）；
     完成後執行 L1/L2 驗證與 `rc lint --change feat-101-batch-inference`。

You: /rc-review 審查 feat-101-batch-inference 的變更。
AI:  只回報經過實測證實的缺陷，進行 Spec + Standards 雙軸檢查、反 Slop 簡化
     與補齊防呆 Lint 規則的建議，確認 `rc lint` 與測試全綠 -> READY_FOR_PR。

You: /rc-pr feat-101-batch-inference
AI:  執行 `rc pr feat-101-batch-inference --write`，檢查 git status 與 CI 就緒度，
     產出 Conventional Commit 與含規格/測試證據的 PR/MR 草稿。

# 合併主線後：
You: /rc-archive feat-101-batch-inference
AI:  先以 `--dry-run` 預覽，再將 delta spec.md 與 test.md 合併回 specs/domains/、
     自動關閉並歸檔 `Resolves Findings` 宣告的 finding、移入 specs/archive/，並重跑 `rc lint`。
```

### 2. 參數／效能尋優流程（`rc-research`）

當目標指標明確（如延遲、吞吐量、記憶體或模型超參數），但事前不確定最佳寫法或參數時使用 **`rc-research`**。它**不是**另一條平行的上線管線，而是在 `rc-plan` 之前執行有上限的實驗迴圈，再把勝出結果交回標準流程落地：

```text
You: /rc-research 在不改變輸出的前提下降低 src/batcher.ts 的 p95 延遲。
     Iterations: 15. Behavior guard: npm test.
AI:  1. 先 Profile 瓶頸並在 results.tsv 記錄 Round-0 基準分數。
     2. 迴圈執行：提出單一假設 -> 修改 -> 跑行為保留護欄（失敗立刻還原）
        -> 量測主指標 -> 保留或捨棄（平台期自動 fork-and-flush 跳脫）。
     3. 執行防作弊稽核並產出：
        specs/research/2026-12-21-batcher-latency/{config.md,results.tsv,report.md}

You: /rc-plan 把 specs/research/2026-12-21-batcher-latency/report.md 的勝出配置整理成正式變更（perf 118，domain: inference）。
AI:  自動透過 `rc new` 建立 specs/changes/perf-118-batcher-latency/，將驗證過的結論轉為永久 Spec ID、
     Migration/回滾說明與 tasks.md -> 接著走 /rc-gate -> /new -> /rc-apply -> /rc-review -> /rc-pr -> /rc-archive。
```

<details>
<summary><strong>3. 修 Bug 與 Fast-Track 流程</strong></summary>

```text
You: /rc-debug 並發請求下 quota 扣款會變成負數。
AI:  建立可證偽假設，定位到 src/quota.mjs 的第一個行為分歧點。

You: /rc-plan && /rc-gate   # 自動建立 bug-204-quota-race；若符合下方 Fast-Track 條件可略過 rc-gate
You: /new
You: /rc-apply bug-204-quota-race
AI:  Task 1 強制先寫出會失敗的重現測試並確認紅燈，才開始修改產品碼。
     修復根本原因 -> L1/L2 驗證 + `rc lint` -> /rc-review -> /rc-pr -> /rc-archive。
```

> **Fast-Track**：單一檔案的局部修改，且**不涉及** API/DB/schema 變更、**不新增** Spec ID 時，可略過 `rc-gate` 與乾淨 Context 啟動，但仍須執行真實測試與 `rc lint`。

</details>

<details>
<summary><strong>CLI 指令速查表</strong></summary>

| 指令 | 用途 |
| :--- | :--- |
| `rc init [--skills all\|core]` | 建立 `specs/`、`AGENTS.md`、`.agents/skills/` 與跨工具軟連結 |
| `rc update [--dry-run] [--skills all\|core] [--only <names>] [--force]` | 安全更新 `.agents/skills/` 內的內建技能並重同步軟連結，不覆蓋 `AGENTS.md`、`specs/README.md`、自訂技能或本機改過的內建技能 |
| `rc link [--check] [--force]` | 檢查或修復逐技能跨工具軟連結 |
| `rc new <type> <id> <slug> --domain <name> [--finding F-NNN]` | 建立新變更（`feat`、`bug`、`refactor`、`chore`、`perf`、`test`、`research`）並可連結未結案的 finding |
| `rc status` | 檢視進行中變更、領域數量、未結案／已歸檔 findings 與膨脹警告 |
| `rc lint [--change <id>] [--strict]` | 確定性檢查 Spec ID、`# Covers:`、finding 參照與 `Migration & Compatibility` |
| `rc eval [--skills-dir <dir>] [--triggers <file>] [--strict]` | 確定性檢查技能 Tier 1（Frontmatter、行數／Token 預算、AI 套話）與 Tier 2（描述碰撞、選配觸發路由） |
| `rc apply <change-id> --tool <harness> [--model <m>]` | 以乾淨 Context 啟動實作會話（`agy`、`claude`、`codex`、`copilot`） |
| `rc finding "<title>" [--issue <id>] [--change <id>]` | 將範圍外新發現記錄至 `specs/findings/` |
| `rc finding list [--open\|--closed\|--all] [--json]` | 列出 `specs/findings/` 中未結案或已歸檔的 findings |
| `rc finding close <F-ID> [--status <resolved\|wontfix\|superseded>]` | 關閉指定 finding 並移至 `specs/findings/archive/` |
| `rc pr <change-id> --write` | 合併前檢查並產生 `pr-draft.md` |
| `rc archive <change-id> [--dry-run]` | 合併 delta 回 `specs/domains/`、自動歸檔已解決 findings、歸檔變更並重跑 `rc lint` |

</details>

## 跨工具相容性

| 開發工具 | 規則檔載入方式 | 技能目錄 | 隔離機制 |
| :--- | :--- | :--- | :--- |
| **Antigravity** | `AGENTS.md`（原生） | `.agents/skills/`（原生） | 原生 Subagent + `rc apply --tool agy` |
| **Claude Code** | `CLAUDE.md -> AGENTS.md` | `.claude/skills/<name> -> ../../.agents/skills/<name>` | 原生 Subagent + `rc apply --tool claude` |
| **Codex** | `AGENTS.md`（原生） | `.agents/skills/`（原生） | `rc apply --tool codex` + 分階段角色協議 |
| **Copilot CLI** | `.github/copilot-instructions.md -> ../AGENTS.md` | `.agents/skills/` | `rc apply --tool copilot` + 分階段角色協議 |

> `rc link` 採**逐技能軟連結**，不會整目錄取代或刪除 `.claude/` 或 `.claude/skills/`，確保 `settings.local.json`、Hook 與既有自訂技能不受影響。當技能改名或移除時，`rc link` 會安全清理指向已刪除 `.agents/skills/*` 的過期 `.claude/skills/*` 軟連結，絕不動到自訂技能、真實目錄或外部軟連結。

## 技能總覽

### 主要工作流（8）
| 技能 | 職責 |
| :--- | :--- |
| [`rc-explore`](./skills/rc-explore/SKILL.md) | 唯讀程式碼探索與 1–2 題釐清 |
| [`rc-research`](./skills/rc-research/SKILL.md) | 選配的指標尋優實驗迴圈（含行為護欄與稽核） |
| [`rc-plan`](./skills/rc-plan/SKILL.md) | 契約設計、Migration 檢查表、Spec ID、L1/L2/L3 `test.md` 與 `tasks.md` |
| [`rc-gate`](./skills/rc-gate/SKILL.md) | 獨立 AI 審查摘要（Issue、`domains/`、影響半徑），供人工拍板 |
| [`rc-apply`](./skills/rc-apply/SKILL.md) | 乾淨 Context 實作（`feat` L1 TDD / `bug` 先重現）與 `# Covers:` |
| [`rc-review`](./skills/rc-review/SKILL.md) | 證據導向對抗審查、雙軸檢查、精簡冗碼並將常見錯誤固化為 Lint 規則 |
| [`rc-pr`](./skills/rc-pr/SKILL.md) | CI 就緒檢查、Conventional Commit 與 PR/MR 草稿 |
| [`rc-archive`](./skills/rc-archive/SKILL.md) | 合併 delta（`spec.md` + `test.md`）、歸檔與歸檔後檢查 |

### 支援技能（6）

| 技能 | 職責 |
| :--- | :--- |
| [`rc-debug`](./skills/rc-debug/SKILL.md) | 獨立除錯工具：先重現抓證據、逐一排除假設、透過 Fast-Track 範圍閘門決定直接修復或交棒 `rc-plan`，再補失敗重現測試與根因修復 |
| [`rc-tidy`](./skills/rc-tidy/SKILL.md) | 定期領域整併（10–20 領域）、`specs/findings/` 盤點清整，以及專案驗證技能漂移檢查 |
| [`rc-frontend`](./skills/rc-frontend/SKILL.md) | 前端 UI 瀏覽器 L2 驗證（`agent-browser` / Chrome DevTools / Playwright）、Core Web Vitals 與 WCAG 2.2 AA 稽核 |
| [`rc-docs`](./skills/rc-docs/SKILL.md) | 技術文件、README 撰寫與潤飾（Diátaxis 結構、精簡文字風格） |
| [`rc-verify`](./skills/rc-verify/SKILL.md) | 編寫與維護專案專屬 L2/L3 驗證技能（如 `k8s-verify`）的指南與內建範本 |
| [`rc-eval`](./skills/rc-eval/SKILL.md) | 透過 `rc eval` 與 [`RULE.md`](./skills/rc-eval/RULE.md) 進行技能稽核、模型飄移偵測與人工核准優化 |

## 目錄與規格架構

```text
<your-project>/
├── AGENTS.md                                        # 跨工具唯一規則真相來源
├── CLAUDE.md -> AGENTS.md
├── .github/copilot-instructions.md -> ../AGENTS.md
├── .agents/skills/                                  # rc-flow 技能 + 專案專屬驗證技能
├── .claude/skills/<name> -> ../../.agents/skills/<name>
└── specs/
    ├── README.md                                    # Domain 代號總表（最多 4 碼大寫：SYS, INF, K8S）
    ├── templates/                                   # 選配、可進 Git 共享的 `rc new` 模板覆蓋
    ├── domains/<domain>/{spec,test}.md              # 永久編號（SYS-A1 / SYS-A1a）與 [REMOVED] 標記
    ├── changes/<type>-<id>-<slug>/                  # proposal.md、design.md、tasks.md、delta/
    ├── research/                                    # `rc-research` config.md、results.tsv 與 report.md
    ├── findings/                                    # 範圍外新發現（F-001-*.md）
    │   └── archive/                                 # 已結案／已解決 findings（`rc archive` 自動歸檔）
    └── archive/                                     # 已歸檔紀錄（YYYY-MM-DD-<change-id>）
```

- **永久規格編號**：`<CODE>-<大寫章節><流水號>`（如 `SYS-A1`，子測項 `SYS-A1a`/`SYS-A1b`）；刪除只標 `[REMOVED]`，絕不重編。
- **L1 / L2 / L3 測試分層**：L1 單元/Mock TDD（`# Covers: <ID>`）、L2 真實環境驗證（API/E2E/K8s/推論引擎）、L3 硬體/人工簽核。
- **強制 Migration 檢查**：每份 `design.md` 皆須將 `## Migration & Compatibility` 的 `TBD` 替換為具體步驟或明寫 `None`（由 `rc lint` 強制把關）。
- **模板覆蓋**：`rc new` 優先讀取 `specs/templates/`；若只放置單一 `specs/templates/tasks.md` 會統一覆蓋所有變更類型，除非同時提供 `tasks.feat.md`、`tasks.bug.md` 等專屬檔案。

## Benchmark 與持續評估

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/benchmark-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./docs/assets/benchmark-light.svg" />
  <img alt="rc-flow C2 與 C3 benchmark 比較圖" src="./docs/assets/benchmark-light.svg" width="100%" />
</picture>

- **C2（時間壓力下 TDD）**：`rc-apply` 達成 **100%**（先寫紅燈測試再改碼，含 `# Covers: QUO-A1`），無 Skill 對照組僅 **75%**（先改產品碼才跑測試）。
- **C3（對抗審查與反 Slop）**：`rc-review` 抓齊 **5/5** 埋入缺陷，比 `agent-skills/code-review` **省 31% Token**，比 `pstack/interrogate` **省 41% Token 且快 2.1 倍**。

```bash
# 稽核專案 .agents/skills/ 下的已安裝與自訂技能
rc eval [--triggers <file>] [--strict]

# rc-flow 倉庫本身的三層嚴格評估與模型飄移比對
npm run eval:tier1 && npm run eval:tier2
node dist-evals/evals/run-evals.js --bakeoff C3 --model <new-model> --drift-against evals/baselines/gemini-4-neon-medium.json
```

完整數據表、步驟追蹤與重現指令： **[docs/benchmarks.md](./docs/benchmarks.md)** · **[evals/ablation-plan.md](./evals/ablation-plan.md)** · **[evals/baselines/gemini-4-neon-medium.json](./evals/baselines/gemini-4-neon-medium.json)**。

## 觀測性

- **內建階段遙測**：`rc` 會將對齊 OpenTelemetry 欄位的輕量 JSONL 寫入 `.rc-flow/telemetry.jsonl`（`stage`、`changeId`、`tool`、`model`、`durationMs`、`exitCode`），可設 `RC_TELEMETRY=0` 關閉。
- **推薦額度監控**：[`Javis603/token-monitor`](https://github.com/Javis603/token-monitor)（本地端 Token／額度監控工具）。

## 參考來源

設計前逐一審核了 8 個上游參考倉庫共 **196 項技能與協議**（`pstack` 與 `pstack-original` 分開計數；完整紀錄見 [skill-audit-matrix.md](./docs/audit/skill-audit-matrix.md) · [synthesis-decisions.md](./docs/audit/synthesis-decisions.md)）：

| 參考專案 | 主要借鏡 |
| :--- | :--- |
| [Fission-AI/OpenSpec](https://github.com/Fission-AI/OpenSpec) | Delta 驅動 SDD 狀態機與可覆蓋模板 |
| [obra/superpowers](https://github.com/obra/superpowers) | Brainstorming、Red-Green TDD 與系統化除錯 |
| [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) | 三層評估框架、漸進交付與前端稽核 |
| [backnotprop/pstack](https://github.com/backnotprop/pstack) ([poteto/pstack](https://github.com/cursor/plugins/tree/main/harness/pstack/claude-code)) | 契約優先規劃、證據導向審查與防呆 Lint 規則 |
| [mattpocock/skills](https://github.com/mattpocock/skills) | 雙軸 Code Review、`grill-me` 與垂直切片 TDD |
| [uditgoenka/autoresearch](https://github.com/uditgoenka/autoresearch) ([karpathy/autoresearch](https://github.com/karpathy/autoresearch)) | 有上限指標迴圈、`fork-and-flush` 與行為護欄 |
| [Auto-claude-code-research-in-sleep](https://github.com/wanshuiyin/Auto-claude-code-research-in-sleep) | 消融計畫、實驗稽核與人工核准優化 |

## 文件與開發指令

- [Benchmark 完整數據](./docs/benchmarks.md) · [消融測試計畫](./evals/ablation-plan.md) · [參考技能審核矩陣](./docs/audit/skill-audit-matrix.md) · [整併設計決策](./docs/audit/synthesis-decisions.md)

```bash
npm run typecheck && npm run lint && npm test && npm run build && node bin/rc.js lint
```
