# Extension Platform：外部資料、分析面板與 K 線疊加

日期：2026-12-06
狀態：A 階段已實作至永豐資料 provider 與 host renderer；原生驗收尚未完成。B–E 仍為提案。
基底：Sinotrade/shioaji-pro-app main `3ef4de03e8359d3009292702c499bb9dcd4a2ae4`。
架構取捨見 [ADR 0008](../adr/0008-extension-platform.md)。

## 使用情境與目標

使用者希望接入其他資料來源，在目前的交易介面使用自己的分析工具，並在既有 K 線看見買賣歷史點位與當前成本。開發者應能獨立開發 extension，而不必每次修改 App 的面板 switch；一般使用者則能安裝、設定與停用成品。

第一個交付以「交易足跡與成本線」驗證圖表擴充契約，第二個交付接入一個實際外部資料來源。公開第三方程式碼安裝另設階段；完成內建 provider 不代表已完成外掛平台。

## 現有接點

- `src/lib/workspace.ts`：BlockType、BLOCK_META 與版面持久化。
- `src/App.tsx`、`src/components/panel-library.tsx`：面板渲染與選擇入口。
- `src/components/candle-chart.tsx`：K 線、委託價格線與圖表生命週期。
- `src/lib/shioaji.ts`、`src/lib/types/order.ts`、`src/lib/types/portfolio.ts`：資料存取、成交與持倉形狀。
- `src/lib/quote-ownership.ts`：跨面板行情訂閱所有權；新 consumer 應沿用共用訂閱。
- `src/lib/features.ts`、`src/modules-stub/index.ts`：官方私有模組的建置入口，與第三方載入器分開。

現有自訂指標的驗證 Worker 不足以作為第三方 runtime 安全邊界；執行流程與外掛隔離必須各自設計。公開前端方案不依賴取得私有 Tauri、Agent 或回測原始碼。

## Contribution points

| 類型 | 職責 | 第一個範例 |
| --- | --- | --- |
| dataSource | 查詢、正規化、商品映射與更新狀態 | CSV/JSON 成交紀錄或使用者自己的 API |
| panel | 在原版面顯示可拖拉的分析工具 | 外部資料列表與匯入檢查 |
| chartOverlay | 產生標記、價格線與時間序列，由 host 繪圖 | 成交買賣點、持倉平均成本 |

資料流：資料來源 → adapter 正規化 → 權限與資料範圍檢查 → overlay provider → host renderer。面板也使用同一資料服務，避免各自重新訂閱行情或輪詢帳務。

Host 持有 chart instance、行情訂閱與券商權限。extension 只取得已授權的資料複本與版本化 SDK；不提供任意呼叫內部函式、全域 store、原始 chart instance 或交易 API 的入口。

## 提議的 SDK v0 契約

Manifest 包含 `schemaVersion`、全域唯一 `id`、`name`、`version`、`sdkVersion` 相容範圍、`contributions` 與 `permissions`。未知必要欄位版本、未知 permission 與不相容 SDK 一律拒絕啟用。實際 JSON schema 與欄位上限在實作階段固定。

資料識別至少包含：

- 商品：來源命名空間、交易所、商品類型與實際合約代碼；期貨連續月不能直接當歷史成交的月份合約。
- 範圍：正式/模擬環境、資料來源與不含個資的帳戶識別。
- 時間：精確事件使用 UTC epoch milliseconds，並附來源時區與交易日；只有日期的紀錄使用獨立 date-only 形狀，不補成虛構盤中時間。
- 數值：有限價格、明確幣別與數量單位（股、張、口）；來源精度由 adapter 保留，不以浮點數相等判定去重。
- 品質：來源 ID、查詢覆蓋期間、更新時間、完整性與錯誤狀態。空結果、資料未知與查詢失敗必須分開。

查詢帶商品、起迄範圍、環境、帳戶範圍、取消訊號與 request generation。Host 限制最大範圍、筆數、並行數與頻率；切商品後取消舊查詢，並在回應時再次核對 generation。

Overlay 輸出採可 JSON 序列化的資料：`markers`、`priceLines`、`timeSeries`，每項具有穩定 ID 與 provider/instance 命名空間。文字只當純文字處理；價格、時間、數量、樣式與輸出筆數由 host 驗證。外掛不能提供 HTML 或任意繪製 callback。

Provider 的 create/update/dispose 由 host 管理。停用、卸載、面板關閉、帳戶/環境改變或版本不相容時，清除該 instance 的繪圖、訂閱、計時器與待處理請求，不能刪除其他 provider 的內容。

## 第一個功能：交易足跡與成本線

### 成交標記

只顯示實際成交，不以委託送出時間或委託價格代替。部分成交逐筆保留；去重鍵包含來源、環境、帳戶與成交識別，同一時間多筆成交不互相覆蓋。取消剩餘委託不抹除已成交紀錄。

精確時間依 App 現有 K 棒分桶及交易時段規則對齊，尤其是跨午夜期貨夜盤。日線可彙整標記，但仍可檢視原始明細。只有日期的歷史資料先限於日期級呈現，不能映射到任意一根分 K。未載入範圍的資料先保留，不挪到最近可見 K 棒。

當日 Trade deals、已實現損益列表與完整歷史成交不是同一資料集。第一版必須顯示實際涵蓋期間；跨日歷史由已確認具備所需欄位的 API 或匯入資料提供，不宣稱能還原缺失的成交。

### 成本線

第一版使用帳戶持倉來源提供的平均成本，標示來源與更新時間。環境、帳戶、商品、方向與現股/信用條件分組，不能把不同部位直接平均。資料標記為估算或待對帳時，畫面保留相同標示；平倉或切換範圍後移除舊線。

「持倉平均成本」、「含費稅損益兩平價」與「隨時間變化的歷史成本曲線」為不同輸出。第一版只承諾目前平均成本線；另兩項需要明確成本模型或完整歷史帳本，不能從目前快照反推。

標記與成本線是唯讀分析，不可拖曳改單，也不與既有委託線、停損停利線混用。隱私模式遮蔽敏感標籤/提示，必要時隱藏整個成本 overlay；UI 遮蔽不等於撤回已授予 extension 的資料讀取權。

## 外部資料來源與使用流程

第一個 adapter 先以本機 CSV/JSON 建立可重現範例，再依使用者指定的一個真實來源驗收。匯入先顯示商品映射、時區、單位與錯誤列預覽，確認後才寫入；重新匯入需有可說明的去重/更新策略，不靜默覆寫其他來源資料。

外部 API 若需要 secret 或不支援 CORS，使用獨立 connector backend；Web bundle、外掛封裝與一般 localStorage 不存放該 secret。來源認證、部署方式與行情使用權在選定供應商後確認。

最終安裝流程：匯入封裝 → 驗證 manifest/版本/完整性 → 顯示來源與要求權限 → 使用者授權 → 啟用 contribution。設定按 extension instance 隔離；版面只保存 instance reference 與非敏感顯示設定。外掛缺失時顯示可復原 placeholder，不刪除既有版面。

## 第三方執行與權限

分別授權行情讀取、持倉讀取、成交讀取、圖表顯示與外部網路目的地。單純圖表顯示不隱含帳戶讀取；帳戶範圍變更或版本增加權限必須重新授權。第一版不提供下單、刪改單、shell、任意檔案或原生程式執行。

第一階段 provider 為隨 App 建置的受信任程式。第三方 UI 候選為 sandbox iframe 加訊息橋接；計算可使用獨立 Worker，但 Worker 不是網路與權限隔離的替代品。正式採用前要在 Web 與支援的桌面 WebView 驗證 CSP、來源隔離、訊息來源/instance 綁定、localhost 與私有網路阻擋、導覽/表單/子 frame 等出口、超時與資源清理；驗證未完成就不開放任意第三方程式碼。

Host 的代理請求必須防止 redirect、DNS 與私有位址繞過目的地限制。外掛不得取得券商 token。雜湊或簽章僅確認成品身分與完整性，不代表程式碼安全。首版不自動升級社群外掛；升級失敗可停用並保留設定，回退時同時處理資料 schema 相容性。

## 分階段交付與驗收

| 階段 | 交付 | 完成條件 |
| --- | --- | --- |
| A | SDK schema、overlay renderer、內建交易足跡/成本 provider | 原 K 線可開關買賣標記與平均成本線；無需私有模組 |
| B | 一個外部 adapter、範例資料及分析面板 | 不改 host 即可映射並顯示該來源；覆蓋期間、錯誤可見 |
| C | registry、manifest、instance 設定與管理 | 安裝/停用/卸載、缺失 placeholder 與 SDK 不相容處理通過 |
| D | 隔離 runtime、權限橋接與第三方 SDK 範例 | 未授權讀取、非法訊息、網路逃逸與超時驗證通過才開放第三方程式碼 |
| E | 社群目錄與更新治理 | 發布來源、完整性驗證、權限變更與回退流程可追溯 |

實作 issue 應按上述階段拆分，不用一個「支援 plugin」issue 隱含全部完成。每階段 PR 記錄自己的證據及限制。

必要測試包含：部分成交與重送、跨帳戶/環境隔離、空資料與失敗、日期級歷史、日夜盤/週期對齊、切商品後晚到回應、來源碰撞、成本不確定、平倉移除、隱私與停用清理。UI 驗證涵蓋歷史載入、主視窗/多圖/彈出視窗、版面保存還原及 provider 錯誤；單個 extension 失敗不能讓交易主介面失效。純單元測試不能宣稱完成 runtime 隔離或原生 QA。

功能交付遵循 [DEV.md](../DEV.md) 的型別檢查、測試、build、review、QA 與 dev App 驗收，發佈遵循 [RELEASE.md](../RELEASE.md)。目前交付與驗證限制見 [Phase A 驗收紀錄](../qa/trading-overlay-phase-a.md)；不代表 B–E 或完整跨日歷史成交已完成。

## 待確認

- 第一個真實外部資料來源、認證方式、資料頻率與使用權。
- 歷史成交的券商、帳戶與期間，以及可提供的時間精度。
- 成本線第一版先支援的商品類型與信用條件。
- SDK/外掛授權政策；本專案 AGPL-3.0-only 的邊界需確認，程序隔離不自動決定授權結果。
- 第三方隔離技術與各平台可行性，尚未採納具體 runtime。

## 參考

- [Grafana plugin 類型](https://grafana.com/developers/plugin-tools/key-concepts/plugin-types-usage)：面板與資料來源分工。
- [VS Code manifest](https://code.visualstudio.com/api/references/extension-manifest) 與 [Webview](https://code.visualstudio.com/api/extension-guides/webview)：宣告式擴充點與訊息傳遞。
- [Shopify app extensions](https://shopify.dev/docs/apps/build/app-extensions)：在明確 UI 位置整合能力。
- [上游 Agent Skills #48](https://github.com/Sinotrade/shioaji-pro-app/issues/48)：Agent 技能市集與本提案的 UI/資料擴充分開演進。


## Phase A 已落地的契約

`src/lib/extensions/chart-overlay.ts` 定義 SDK v0 的 JSON output（`schemaVersion: 1`）：

- `providerId`、`instanceId`：host 內的 provider 與 instance 命名空間。
- `markers`：穩定 ID、UTC `timeMs`、實際 `price`、買賣方向與純文字。
- `priceLines`：穩定 ID、價格、方向與純文字，僅顯示、不授予交易操作。
- `timeSeries`：穩定 ID、純文字與依 UTC 時間排序的有限數值點列。

Host 驗證版本、筆數上限（5000）、重複 ID、文字長度、時間、價格與序列排序，再更新自己持有的 chart。此階段只有受信任內建 provider，尚未提供 manifest/第三方 runtime 或可安裝 SDK 套件。

永豐 provider 沿用共用交易 store 的 `deals` 與 `positions`。每個已對帳 scope 帶 source-window `environmentVersion`；交易 state 廣播 source 的 base、simulation 與 version。讀取端只把 scope tag 與 source version 比較，再獨立檢查自己的 base/mode，不比較不同視窗的本機遞增計數。環境改變立即發布新身分，使舊 scope 停止顯示；Web chart 啟用時如缺 `/info`，會合併取得一次本機 metadata，不增加帳務輪詢。

每張圖的 `chartTradingOverlay` 保存 `{ fills, cost }`（預設均關閉），隨版面保存；彈出視窗透過 `fills`/`cost` 參數繼承初始開關，後續沿用既有 popout 的本地設定方式。資料跟隨該圖目前下單帳戶；popout 的帳戶行為沿用其現有下單帳戶選擇，不宣稱自動繼承主面板固定帳戶。主圖與 popout 皆可從圖表下單設定切換帳戶。

目前範圍是台灣股票、權證、期貨、選擇權；美股複委託使用不同資料服務，尚未接入。成本逐來源持倉列顯示，不自行合併信用條件／方向；完整歷史帳本與含費稅損益兩平價仍待後續工作。
