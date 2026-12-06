# ADR 0008：以資料契約擴充分析面板與 K 線

日期：2026-12-06
狀態：部分採納；Phase A 已實作資料契約與受信任 provider。第三方 runtime 尚未採納。

## 背景

使用者需要接入其他資料來源，並在既有 K 線顯示買賣歷史與當前成本。只新增獨立面板不足以滿足圖表整合；直接載入第三方 React 模組則會把主程式資料與交易權限一起暴露。

## 提議決策

1. 明確區分 dataSource、panel、chartOverlay 三種 contribution，提供版本化、可序列化的資料契約。
2. chartOverlay 回傳標記、價格線與時間序列，由 host 驗證及繪製，不暴露原始 chart instance 或券商交易 API。
3. 先做內建交易足跡與目前平均成本 provider，再接一個外部來源；受信任 provider 的交付不等同開放任意第三方程式碼。
4. 官方私有 `@modules` 與第三方 extension loader 分開。公開 Web 版基礎能力不依賴私有桌面模組。
5. 第三方 runtime 的隔離與權限拒絕必須在各平台驗證後才能啟用；iframe 為候選方案，尚未決定採用。

## 替代方案

- 每個需求直接加進 App：短期最少抽象，但外部開發者必須持續維護 fork，無法達成獨立安裝。
- 同一執行環境直接 import 第三方模組：整合容易，無法建立資料與交易權限邊界；僅適用隨 App 審查建置的受信任實作。
- 只開放新面板：可支援工具，但無法在原 K 線顯示交易點與成本。
- 第一版就建 marketplace：在 SDK、資料品質與執行隔離尚未驗證前，增加不必要的發佈治理範圍。

## 後果

Host 需要 registry、繪圖生命週期與資料正規化；外掛作者得到穩定契約，不能任意修改內部狀態。後續必須處理歷史成交完整性、商品與時間映射、帳戶/環境隔離、設定遷移與權限變更。

Phase A 的 output schema 與 host renderer 已實作；manifest、第三方 runtime、安全界線與授權政策仍待後續確認。分階段驗收與待決事項見 [設計文件](../design/extension-platform.md)。
