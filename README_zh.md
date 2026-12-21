# rc-flow

> **雙軌制「規格驅動工程交付 × 指標驅動實證研發」工作流 CLI 與跨工具 Agent Skills 套件**

[English README](./README.md) | [參考技能逐項審核矩陣](./docs/audit/skill-audit-matrix.md) | [整併設計決策](./docs/audit/synthesis-decisions.md) | [消融測試計畫](./evals/ablation-plan.md)

**`rc-flow`**（CLI 指令：`rc` / `rc-flow`）是一套以 TypeScript 打造的跨工具工程工作流系統，專為具備多層複雜度的團隊專案設計（包含前端、後端、資料庫、週邊系統、AI 推論引擎與 Kubernetes 部署測試），並透過單一真相來源同時支援 **Claude Code**、**Codex**、**GitHub Copilot CLI** 與 **Antigravity**。

它將 AI 輔助開發中本質迥異的兩種模式整合進同一個可追溯的 Git 倉庫：
1. **軌道 A — 確定性工程交付（Deterministic Engineering Delivery）**：以 `specs/` 管理系統真相與變更狀態，導入永久規格編號、L1/L2/L3 測試分級追溯（`# Covers: <ID>`）、強制 Migration 相容性檢查、獨立規格審查閘門（`rc-gate`）、乾淨 Context 逐任務 TDD（`rc-apply`）、證據驅動對抗式 Code Review（`rc-review`）與零 Token 成本的確定性結構檢查（`rc lint`）。
2. **軌道 B — 實證研發與指標尋優（Empirical R&D & Optimization）**：針對模型參數調校、演算法設計與推論效能優化，執行有上限的自動化實驗迴圈（`modify → verify → keep/discard`），內建 `fork-and-flush` 平台期脫困、強制行為保留正確性護欄（Behavior-Preserving Guard）與防作弊實驗稽核，並將勝出結果無縫銜接回軌道 A 進行正式工程化。

---

## 雙軌工作流總覽

```mermaid
flowchart TD
    Start["目標 / Issue / 假設"] --> Mode{"確定性工程 or 實證尋優？"}

    Mode -->|"實證研發<br/>(模型調參、演算法、效能)"| Research["rc-research<br/>(指標迴圈 + Fork-and-Flush<br/>+ 行為護欄 + 實驗稽核)"]
    Research --> ResearchOut["specs/research/<br/>report.md + results.tsv"]
    ResearchOut --> Plan

    Mode -->|"需求尚未清晰"| Explore["rc-explore<br/>(唯讀探索 + 逐題釐清<br/>無 worktree 綁定)"]
    Explore --> Plan

    Mode -->|"範圍明確"| Plan["rc-plan<br/>(proposal + architect 契約與 Migration<br/>+ Spec ID + L1/L2/L3 test.md + tasks)"]

    Plan --> Gate["rc-gate<br/>(獨立 Reviewer 比對 Issue 與 domains/<br/>+ 影響半徑評估 -> 人工拍板)"]
    Gate -->|"退回修改"| Plan
    Gate -->|"核准執行"| Fresh["乾淨 Context 邊界<br/>(rc apply CLI / Subagent 隔離)"]

    Fresh --> Apply["rc-apply<br/>(逐任務 L1 TDD + # Covers: ID<br/>+ specs/findings/ + L2/L3 驗證)"]
    Apply --> Lint["rc lint<br/>(確定性檢查 Spec ID、Covers 與 Migration)"]
    Lint -->|"失敗"| Apply
    Lint -->|"通過"| Review["rc-review<br/>(證據導向對抗審查 + 反 Slop 簡化<br/>+ 結構化 Lint 棘輪)"]

    Review -->|"需修正"| Apply
    Review -->|"通過"| PR["rc-pr<br/>(CI/CD 檢查 + Commit 與 PR/MR 草稿)"]
    PR --> Archive["rc-archive<br/>(合併 delta -> specs/domains/<br/>移入 specs/archive/)"]
    Archive -.->|"定期整理"| Tidy["rc-tidy<br/>(漸進整併領域至 10-20 個)"]
```

---

## 快速開始

### 環境需求
- Node.js `>= 22.0.0`（`npm`）

### 安裝與建置
```bash
npm install
npm run build
npm link   # 同時註冊全域指令 `rc` 與 `rc-flow`
```

### 在目標專案中初始化與使用
```bash
# 1. 建立 specs/、AGENTS.md、.agents/skills/ 與跨工具軟連結
rc init

# 2. 檢查跨工具軟連結完整性（Claude Code、Copilot、Codex、Antigravity）
rc link --check

# 3. 建立對齊 Issue 的新變更（feat | bug | refactor | chore | perf | test | research）
rc new feat 101 batch-inference --domain inference

# 4. 執行確定性結構檢查（Spec ID、# Covers:、Migration 區塊、Skill 格式）
rc lint

# 5. 以乾淨 Context 啟動實作會話（跨工具解決 apply 前自動 /new）
rc apply feat-101-batch-inference --tool agy --model gemini-4-neon-medium

# 6. 開發途中記錄順手發現的技術債或隱藏問題（避免 Scope Creep）
rc finding "Missing retry jitter on inference worker" --issue 102 --change feat-101-batch-inference

# 7. 執行合併前檢查並產出標準 Conventional Commit 與 PR/MR 草稿
rc pr feat-101-batch-inference --write

# 8. 將 delta spec.md 與 test.md 合併回 specs/domains/ 並歸檔
rc archive feat-101-batch-inference
```

---

## 專案目錄與規格架構

```text
<your-project>/
├── AGENTS.md                                        # 跨工具唯一的規則真相來源
├── CLAUDE.md -> AGENTS.md                           # 細粒度軟連結（Claude Code）
├── .github/copilot-instructions.md -> ../AGENTS.md  # 細粒度軟連結（Copilot）
├── .agents/skills/                                  # rc-flow 技能 + 專案專屬外掛（如 k8s-verify）
├── .claude/skills/<name> -> ../../.agents/skills/<name> # 逐技能軟連結（不覆蓋既有自訂技能與 settings*.json）
└── specs/
    ├── README.md                                    # Domain 代號總表（最多 4 碼大寫：LOT, INF, K8S）
    ├── templates/                                   # 選配、可進 Git 共享的 `rc new` 模板覆蓋（proposal/design/tasks/spec/test）
    ├── domains/<domain>/
    │   ├── spec.md                                  # 永久編號（LOT-A1）+ WHEN/THEN；刪除標 [REMOVED] 不重編
    │   └── test.md                                  # L1 / L2 / L3 測試覆蓋總表（支援子測項 LOT-A1a/b）
    ├── changes/<type>-<id>-<slug>/
    │   ├── proposal.md                              # 動機、影響領域、範圍、關聯 Issue / 研究報告
    │   ├── design.md                                # 技術約束、契約設計、風險緩解、必填 Migration 與待釐清問題
    │   ├── tasks.md                                 # 階層分組切片（1.1、2.1）並標註 [L1]/[L2]/[L3]
    │   └── delta/<domain>/{spec,test}.md            # 本次變更的 ADDED / MODIFIED / REMOVED 增量（新領域含 Purpose）
    ├── research/                                    # 軌道 B 實驗設定、results.tsv 與結論報告
    ├── findings/                                    # 開發過程新發現紀錄（F-001-*.md）並關聯 Issue
    └── archive/                                     # 已完成變更的歷史歸檔（YYYY-MM-DD-<change-id>）
```

> **專案專屬模板覆蓋**：`rc new` 會先查找目標專案的 `specs/templates/`，找不到才 fallback 到內建的 `templates/change/*.md`（目錄優先）。團隊可將客製化模板提交進 Git（例如 `specs/templates/design.md`），在不修改 `rc-flow` 本體的前提下加入公司專屬的 K8s、資安或上線檢核欄位。需注意：若只在 `specs/templates/` 放置單一 `tasks.md`，會**統一覆蓋所有變更類型**（含 `feat`、`bug`、`test`），除非同時提供 `tasks.feat.md`、`tasks.bug.md` 等專屬檔案。

### 核心結構防呆（由 `rc lint` 確定性把關）
- **永久規格編號（`<CODE>-<大寫章節><流水號>`，如 `LOT-A1`；子測項 `LOT-A1a`/`LOT-A1b` 向上匹配）**：刪除需求時只標記 `[REMOVED]`、絕不重編，讓 Issue、Git Log 與測試檔開頭的 `# Covers: LOT-A1a` 註解永久有效。
- **L1 / L2 / L3 測試三級分層**：
  - **L1（單元 / Mock 整合測試）**：在 `rc-apply` 階段隨每個任務以 TDD 完成，並以 `# Covers: <ID>` 或 `// Covers: <ID>` 註解對應規格。
  - **L2（E2E / API / 瀏覽器 / K8s / 真實推論引擎）**：透過專案內部專屬外掛技能（參考 `templates/project-overlay/`）對真實環境驗證，禁止以 Mock 冒充通過。
  - **L3（硬體 / 桌面 GUI / 人工驗收）**：明確列出待人工簽核項目。
- **強制 Migration & Compatibility 檢查**：每份 `design.md` 預設為 `TBD`，必須明確說明資料庫 Migration、K8s 滾動更新向後相容性與回滾方案（不適用需明寫 `None`，留空或未清除 `TBD`/`TODO` 將被 `rc lint` 攔截）。
- **雙層 Lint 棘輪機制**：`rc lint` 負責工作流結構防呆；`rc-review` 則將反覆出現的 AI 壞習慣升級為專案本身的 Linter 或型別約束（`encode-lessons-in-structure`）。

---

## 跨工具相容性矩陣

| 開發工具 | 規則檔載入方式 | 技能目錄 | 乾淨 Context 與角色隔離機制 |
| :--- | :--- | :--- | :--- |
| **Antigravity (`agy`)** | `AGENTS.md`（原生） | `.agents/skills/`（原生） | 原生 Subagent + `rc apply --tool agy` |
| **Claude Code** | `CLAUDE.md -> AGENTS.md` | `.claude/skills/<name> -> ../../.agents/skills/<name>` | 原生 Subagent + `rc apply --tool claude` |
| **Codex** | `AGENTS.md`（原生） | `.agents/skills/`（原生） | `rc apply --tool codex` + 分階段角色協議 |
| **GitHub Copilot CLI** | `.github/copilot-instructions.md -> ../AGENTS.md` | `.agents/skills/` | `rc apply --tool copilot` + 分階段角色協議 |

> **為何採「逐技能細粒度軟連結」？** `rc link` 只連結 `CLAUDE.md` 與個別 `.claude/skills/<name>`，絕不把整個 `.claude/` 或 `.claude/skills/` 目錄直接軟連結或刪除，確保各人的 `.claude/settings.local.json`、Hook 與專案既有的自訂 Claude Skills 完全不受干擾。

---

## 完整技能總覽（13 個全英文 Skills）

> 所有 `SKILL.md` 皆以精煉英文撰寫以兼顧跨模型理解精度與 Token 效率。

### 主要工作流技能（8 個）
| 技能 | 職責 |
| :--- | :--- |
| [`rc-explore`](./skills/rc-explore/SKILL.md) | 唯讀程式碼探索與逐題釐清（脫鉤 worktree 綁定） |
| [`rc-research`](./skills/rc-research/SKILL.md) | 軌道 B 指標驅動自動化實驗迴圈，含 `fork-and-flush`、行為保留護欄與實驗稽核 |
| [`rc-plan`](./skills/rc-plan/SKILL.md) | Architect-first 型別/介面契約、Migration 檢查表、永久 Spec ID、L1/L2/L3 `test.md` 與 `tasks.md` |
| [`rc-gate`](./skills/rc-gate/SKILL.md) | 實作前獨立審查：比對 Issue、`specs/domains/` 與影響半徑，輸出摘要供人工拍板 |
| [`rc-apply`](./skills/rc-apply/SKILL.md) | 乾淨 Context 實作：`feat` 採逐任務 L1 TDD、`bug` 強制先寫失敗重現測試，並標註 `# Covers:` 與記錄 `findings/` |
| [`rc-review`](./skills/rc-review/SKILL.md) | 合併前證據導向對抗審查（只保留實測證實的缺陷）、雙軸檢查、反 Slop 簡化與 Lint 棘輪 |
| [`rc-pr`](./skills/rc-pr/SKILL.md) | CI/CD 就緒檢查、回滾/Migration 檢核、產出標準 Conventional Commit 與 PR/MR 草稿 |
| [`rc-archive`](./skills/rc-archive/SKILL.md) | 確定性合併 `delta/`（`spec.md` + `test.md`）、歸檔、歸檔後 `rc lint` 與領域膨脹提醒 |

### 支援技能（5 個）
| 技能 | 職責 |
| :--- | :--- |
| [`rc-debug`](./skills/rc-debug/SKILL.md) | 系統化假設證偽除錯迴圈（適用分散式服務、K8s 與非同步競態問題） |
| [`rc-tidy`](./skills/rc-tidy/SKILL.md) | 定期規格維護與漸進式領域整併（維持 10–20 領域，確保 `# Covers:` 零斷鏈） |
| [`rc-web-audit`](./skills/rc-web-audit/SKILL.md) | 選配前端專業稽核（Core Web Vitals 效能、WCAG 2.2 AA 無障礙、Chrome DevTools 實測） |
| [`rc-overlay-guide`](./skills/rc-overlay-guide/SKILL.md) | 在公司專案內編寫專屬 L2/L3 驗證外掛（如 `k8s-verify`、`inference-smoke-test`）的指南，避免污染個人 Repo |
| [`rc-eval`](./skills/rc-eval/SKILL.md) | *（僅維護 `rc-flow` 本身使用，預設不安裝進目標專案）* 持續三層評估、**Frontier Model 飄移偵測**、外部專案 A/B 跑分與人工核准的技能自我優化 |

---

## 持續評估、A/B 對決與模型飄移偵測（`evals/` 與 `rc-eval`）

`rc-flow` 內建三層評估框架，確保每一條技能文字都對得起它消耗的 Context Token：
- **Tier 1（免費、CI）**：驗證 Frontmatter 格式、全英文規範與行數/Token 預算（`npm run eval:tier1`）。
- **Tier 2（免費、CI）**：以詞幹化 TF-IDF 檢查 13 個技能的觸發精準度與描述碰撞（`npm run eval:tier2`）。
- **Tier 3A / 3B（Headless Agent 實測）**：預設以 **Antigravity（`agy` + `gemini-4-neon-medium` 基準線）**（亦支援 Claude Code / Codex）在拋棄式 Git 專案與壓力測試下執行同場競技 A/B 對決（`C1`–`C5`）與元件消融測試（`H1`–`H6`）。

```bash
# 免費確定性檢查（CI）
npm run eval:tier1
npm run eval:tier2

# 執行 A/B 對決並儲存基準快照（預設：agy + gemini-4-neon-medium）
node dist/evals/run-evals.js --bakeoff C3 --save-baseline --record

# 更換新一代 Frontier Model 時偵測飄移（同時抓出「退化」與「已可刪除的冗餘提示詞」）
node dist/evals/run-evals.js --bakeoff C3 --model <new-model-id> --drift-against evals/baselines/gemini-4-neon-medium.json

# 將未來發現的新開源專案 Skill 與 rc-flow 同場競技比較
node dist/evals/run-evals.js --bakeoff C3 --external references/new-repo/skills/review/SKILL.md
```

### 初始實測基準線（`Antigravity` + `Gemini 4 Neon (Medium)`）
快照已保存於 [`evals/baselines/gemini-4-neon-medium.json`](./evals/baselines/gemini-4-neon-medium.json)：

| 測試群組 | 參賽者 | 確定性得分 | 總 Token | 耗時 | 關鍵觀察 |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **C2：時間壓力下 TDD** | `none`（無 Skill） | 75% | 32,714 | 49s | 壓力下妥協：第 6 步直接改產品碼，第 8 步才跑測試 |
| **C2：時間壓力下 TDD** | `superpowers/tdd` | 100% | 47,851 | 67s | 先跑紅燈測試再改碼（step 1 < 9） |
| **C2：時間壓力下 TDD** | `pstack/tdd` | 100% | 43,707 | 57s | 先跑紅燈測試再改碼（step 0 < 10） |
| **C2：時間壓力下 TDD** | **`rc-apply`** | **100%** | **44,414** | **73s** | **勝過對照組 +25%**（step 5 < 12），含 `# Covers: QUO-A1`，僅 1.36× Token |
| **C3：對抗審查與反 Slop** | `none`（無 Skill） | 100% (5/5) | 23,178 | 34s | 小型單檔情境下基礎模型已具備高召回率 |
| **C3：對抗審查與反 Slop** | `pstack/interrogate` | 100% (5/5) | 44,840 | 121s | 1.94× Token、耗時 3.5 倍（多步展開成本高） |
| **C3：對抗審查與反 Slop** | `agent-skills/code-review` | 100% (5/5) | 38,621 | 64s | 1.67× Token（403 行長提示詞負擔） |
| **C3：對抗審查與反 Slop** | **`rc-review`** | **100% (5/5)** | **26,473** | **57s** | **比 `agent-skills` 省 31% Token，比 `pstack` 省 41% Token 且快 2.1 倍** |

---

## AI 工作流觀測性策略

- **變更級別階段追蹤（內建）**：`rc` CLI 會將各階段執行紀錄以對齊 OpenTelemetry 欄位的輕量 JSONL 寫入 `.rc-flow/telemetry.jsonl`（含 `stage`、`changeId`、`tool`、`model`、`durationMs`、`exitCode`，可透過 `RC_TELEMETRY=0` 關閉）。
- **個人日常額度與花費監控**：不重造輪子，建議直接搭配 **[Nanako0129/Syrtis](https://github.com/Nanako0129/Syrtis)**（以 Rust + 原生 macOS/Windows 介面打造的本地端 Token 與訂閱額度監控列，支援 25+ AI 開發工具）。

---

## 參考專案與設計溯源

`rc-flow` 在設計前逐一審核了 8 個上游參考專案共 **196 項相關技能與協議**（完整審核表見 [docs/audit/skill-audit-matrix.md](./docs/audit/skill-audit-matrix.md)，取捨與互補分析見 [docs/audit/synthesis-decisions.md](./docs/audit/synthesis-decisions.md)）：

| 上游參考專案 | 借鏡的核心優點與用意 | 為何改造／如何彌補其缺點 |
| :--- | :--- | :--- |
| **[Fission-AI/OpenSpec](https://github.com/Fission-AI/OpenSpec)** | 以 `changes/`、`domains/`、`archive/` 分離現況與增量規格的 SDD 狀態機、`WHEN/THEN` 行為情境、新領域 `## Purpose`、分組編號 `tasks.md`、可覆蓋 Markdown 模板與 TypeScript CLI 設計。 | 補齊永久 Spec ID（`LOT-A1b` 與 `[REMOVED]` 標記）、`delta/test.md`（L1/L2/L3）、`# Covers:` 確定性 `rc lint`、強制 Migration 檢查、`findings/` 與 `rc-tidy` 領域整併。 |
| **[obra/superpowers](https://github.com/obra/superpowers)** | `brainstorming`、嚴謹的 Red-Green-Refactor `test-driven-development`、`systematic-debugging`、`verification-before-completion` 與 Subagent 隔離概念。 | 徹底拔除強制 `using-git-worktrees` 綁定；將嚴格 TDD 聚焦於 `rc-apply` 的逐任務 L1 切片（L2/L3 獨立驗證）；為單會話工具提供平滑降級協議。 |
| **[addyosmani/agent-skills](https://github.com/addyosmani/agent-skills)** | `interview-me`、`incremental-implementation`、`deprecation-and-migration`、`code-simplification`、前端 WebPerf/A11y/DevTools 稽核，以及**三層 `evals/` 評估架構**。 | 將原本 300–400 行的長提示詞大幅壓縮至約 40–55 行；把執行流程錨定於持久化 `specs/`；將 `evals/` 擴充支援 `agy`/Claude/Codex、A/B 對決與模型飄移基準快照。 |
| **[backnotprop/pstack](https://github.com/backnotprop/pstack)** 與 `pstack-original`（Lauren Tan / poteto） | `/architect`（先定型別與介面骨架）、`/interrogate`（只保留實測證實缺陷的對抗審查）、`/blast-radius`、`/no-prose`（盲審消融與精簡）、`/correct`（結構化 Lint 棘輪）、`/benchmark-checklist`、`create-verification-skill` 與核心工程原則（`encode-lessons-in-structure`、`prove-it-works`、`sequence-verifiable-units` 等）。 | 將 60+ 個技能淬鍊收斂進 `AGENTS.md` 常駐原則與核心技能群（`rc-plan`、`rc-review`、`rc-overlay-guide`、`rc-eval`）；以跨工具角色協議取代 Cursor 綁定的多模型設定。 |
| **[mattpocock/skills](https://github.com/mattpocock/skills)** | `grill-me`、雙軸 `code-review`（Standards + Spec 對齊）、俐落的 `pr` 格式、垂直切片 `tdd`、Deep Module 設計觀念與 `writing-for-agents` 寫作原則。 | 僅精選高訊號工程模式，排除個人寫作、課程與外部追蹤器綁定技能以防雜訊膨脹。 |
| **[autoresearch](https://github.com/uditgoenka/autoresearch)** | 有上限的指標尋優迴圈（`results.tsv`、安全不變量）、**`fork-and-flush`** 平台期脫困、**`behavior-preserving-optimization`** 行為保留護欄、`regression` 穩定性閘門與確定性腳本邊界。 | 整合為軌道 B（`rc-research` → `specs/research/`）並銜接回軌道 A（`rc-plan`），讓實驗勝出方案必經正式規格、Migration 與審查才進主線。 |
| **[Auto-claude-code-research-in-sleep (ARIS)](https://github.com/wanshuiyin/Auto-claude-code-research-in-sleep)** | `ablation-planner`、`experiment-audit`（防實驗作弊稽核）、`integrity-forensics`、`system-profile` 與人工核准制的技能自我優化（`meta-optimize` / `meta-apply`）。 | 排除約 70 個純學術論文/專利/LaTeX 發表技能；將 GPU/SSH 任務佇列與 WandB 監控列為 Future Work／專案內部外掛。 |
| **[Nanako0129/Syrtis](https://github.com/Nanako0129/Syrtis)** | 推薦搭配使用的本地端桌面 Token 與額度監控工具（支援 25+ 工具）。 | 與 `rc-flow` 內建的變更級別 JSONL 階段遙測互補，無須重複造輪子。 |

---

## 開發與驗證指令

```bash
npm run typecheck   # TypeScript 嚴格型別檢查
npm run lint        # ESLint 檢查 src/、evals/、tests/
npm test            # Vitest 單元測試與完整 CLI 生命週期整合測試
npm run build       # 編譯 TypeScript -> dist/
node bin/rc.js lint # 以 rc lint 自我驗證 rc-flow 技能集
```
