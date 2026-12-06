# 交易足跡與成本線：Phase A 驗收紀錄

日期：2026-12-06。分支：`feat/chart-overlays`，基底：`f328669`（上游 main `3ef4de0` 加設計文件）。

追蹤：[平台 #1](https://github.com/AdemKao/shioaji-pro-app/issues/1)、[Phase A #2](https://github.com/AdemKao/shioaji-pro-app/issues/2)。

## 已實作

- SDK v0 JSON output、輸出驗證及由 host 管理的 overlay renderer；支援標記、唯讀價格線與時間序列。
- 內建永豐 provider 沿用共用成交／持倉 store，不新增交易連線或帳務輪詢。
- K 線工具列「成交」「成本」獨立 opt-in，設定隨版面保存，popout 繼承初始開關。
- 實際部分成交逐筆保留及去重；取消剩餘委託不移除已成交。未知／衝突資料不冒充精確成交。
- 平均成本按帳戶、商品、信用條件、方向與原持倉列分開；平倉後移除，保留估算／待對帳標示。
- 隱私模式或遮金額時隱藏整個交易 overlay，含敏感提示文字；交易資料不經儲存的版面設定傳遞。
- 主視窗與 popout 使用 source environment metadata，避免跨視窗本機版本計數造成有效資料被誤擋；未知模式時按需合併讀取 `/info`。

## 自動化驗證

- `node node_modules/typescript/bin/tsc -b` 通過。
- `node node_modules/vite/bin/vite.js build` 通過（既有 BigInt target、dynamic import 與 plugin timing 警告保留）。
- focused：`src/lib/extensions`、`candle-chart-overlay.test.tsx`、`trading-state.test.ts`、`workspace.test.ts`，6 個檔案、197 個測試通過。
- 最終完整 suite（允許 loopback、`--maxWorkers=2`）：**412 個檔案通過、2 檔略過；6307 個測試通過、22 個略過，沒有失敗**。
- 較早的預設並行 suite 曾在允許 loopback 的環境得到 410 passed / 1 failed / 2 skipped files；6301 passed / 3 failed / 22 skipped tests。失敗集中於既有 `search-request-http.test.ts`。
- 未修改的 `f328669` 獨立 worktree、同一依賴重跑該檔，亦有 2 failed / 1 passed；不同 run 失敗數有差異，不能宣稱每次失敗完全相同。另見 [既有測試問題 #3](https://github.com/AdemKao/shioaji-pro-app/issues/3)。
- 不把沙箱禁止 `listen(127.0.0.1)` 的 EPERM 當產品失敗；該限制已透過允許 loopback 的重跑另行區分。

## Review 與 QA

AI review 確認並修正：本機 generation 不可跨視窗比較；Web popout 缺少 `/info`。修正後 reviewer 複查沒有新的 CONFIRMED finding。QA agent 獨立執行 tsc -b 與 6 檔／197 個 focused tests，皆通過；確認文件、圖片連結與 diff 格式，未發現目前 Phase A 程式 blocker。QA agent 未執行瀏覽器或原生操作。

Safari 已操作真正的 CandleChart 與 lightweight-charts renderer，使用全部合成資料：

1. 開啟成交與成本：可見買／賣標記、各筆實際價格文字，以及 818 的平均成本線。
2. 開啟隱私模式：標記、成本線與敏感提示消失，顯示「交易疊加已隱藏」。
3. 關閉隱私並模擬平倉：成交仍保留，成本計數變為 0 線。
4. 恢復持倉並切換 15m：成交與成本線持續顯示、OHLC 隨週期更新。

![合成成交與成本線](../images/trading-overlay-preview.png)
![隱私模式移除交易疊加](../images/trading-overlay-privacy.png)

## 可重現的隔離預覽

在此 worktree 執行（依專案規範，shell 命令加 `rtk proxy`）：

```sh
rtk proxy env VITE_DEV_SERVER_PORT=21323 VITE_API_TARGET=http://127.0.0.1:21323 VITE_STREAM_BASE=http://127.0.0.1:5174 node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5174 --strictPort
```

開啟 `http://127.0.0.1:5174/scripts/dev/trading-overlay.html`。這個專用頁面在載入 Chart 前攔截 fetch 並替換 EventSource，沒有券商連線；未開放操作回固定錯誤。範例不包含於正式 Vite build 入口，且僅允許 development。正常 App 的 API/SSE proxy 鎖定隔離 dev 21323；未啟動 sidecar 就會無法連線，不應改指正式服務。

## 限制與尚未驗收

- 這台只有正式 Shioaji Pro 與正式 sidecar，未找到相容的原生 dev shell／私有 overlay；未啟動、停止或改設定到正式服務。因此本次沒有完成 docs/DEV.md 要求的原生 dev App、SSE LIVE／新 heartbeat 驗收。
- 尚未以使用者真實登入、成交或持倉對照畫面；所有畫面與新增數值測試使用合成 fixture。不宣稱已驗證真實成交串流或乾淨機器安裝。
- 當前 Trade deals 不等於完整跨日歷史；本階段不新增歷史成交 API、不從損益彙總捏造盤中時間。
- 成本為來源持倉平均成本，並非含費稅損益兩平價、歷史成本曲線或會計帳本。
- 台灣股票／權證／期貨／選擇權先行；美股複委託尚未接入。
- 第三方 manifest、安裝管理、隔離 runtime、外部 API connector 與社群目錄（B–E）仍待後續階段。
- 完整本機測試已通過；仍須完成原生 QA 與 PR CI，才符合合併／發佈條件。本次未合併或打 tag。
