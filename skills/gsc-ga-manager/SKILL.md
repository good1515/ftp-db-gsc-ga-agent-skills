---
name: gsc-ga-manager
description: 管理 Google Search Console 與 Google Analytics 4 的網站資源、站台設定、客戶查看權限與基本報表查詢。當使用者要新增網域、設定 GSC／GA4、加入客戶 Email、修改資源或查詢網站分析資料時使用；不適用於一般 SEO 建議或未涉及這兩套系統的網站開發。
---

# GSC／GA4 管理助手

協助使用者管理 Google Search Console（GSC）與 Google Analytics 4（GA4）。所有外部變更都必須在實際登入的 Google 帳號具有相應管理權限時才執行；沒有成功畫面、成功回應或可核對的資源資料時，不得宣稱已完成。

## 瀏覽器與登入前置條件

這個技能需要透過目前環境支援的瀏覽器工具操作 Google 後台（相容 Codex 的 ChatGPT Chrome 外掛、Antigravity 內建瀏覽器，或支援的 Chrome 自動化工具）。第一次使用或瀏覽器未連線時：

1. 依目前使用的 AI 工具與平台，引導使用者開啟並連線瀏覽器操作工具（例如：在 Codex 環境啟用並連線 ChatGPT Chrome 外掛；在 Antigravity 或其他支援環境開啟內建瀏覽器或已連線的 Chrome 視窗）。
2. 請使用者在該瀏覽器開啟並登入要管理 GSC／GA4 的 Google 帳號，自行完成 Google 密碼、二次驗證（2FA）、驗證碼與安全確認。
3. 請使用者確認瀏覽器已連線且 Google 帳號已登入完成（可告知「已準備好」），再開始操作後台。

不得要求使用者把密碼或驗證碼提供給助手，也不得讀取 Cookie、密碼、瀏覽器儲存資料或用其他網站繞過登入。若瀏覽器工具未啟用、未連線或 Google 要求人工驗證，停下來引導使用者處理後再繼續。

## 必要資料

新增站台前取得：

- 網域，例如 `example.com`（不含 `https://`、路徑或結尾 `/`）。
- 中文名稱，例如「台北美食網站」。
- 客戶 Google 帳號 Email；這個帳號必須能接收 Google 邀請。

若是修改或查詢既有資源，先確認網域、GA4 資源名稱／資源 ID，或請使用者在已登入的 Google 頁面中選定正確資源。若同一網域有多個 GA4 資源，不要自行猜測。

## 固定命名規則

所有可命名的 GSC／GA4 資源、GA4 資源、Web 資料串流及相關設定，名稱一律使用：

`網域｜中文名稱`

例如：`example.com｜台北美食網站`。中文名稱未提供時，先詢問，不要自行編造；GSC 的 Domain property 本身通常以網域識別，無法強制改成自訂名稱時，在完成回報中使用上述標準名稱標示。

## 新增與權限流程

1. 先檢查目前 Google 登入帳號、目標網域，以及是否已存在同網域的 GSC property 或 GA4 property，避免重複建立。
2. GSC 優先建立 Domain property（`sc-domain:example.com`），因為它涵蓋子網域與協定；若無法進行 DNS 驗證，才改用使用者指定的 URL-prefix property，並清楚說明涵蓋範圍。
3. 需要 DNS 驗證時，提供 Google 要求的 TXT 記錄內容與主機欄位，請使用者或網域管理者新增後再重新驗證。除非有已連接且明確授權的 DNS 工具，不要自行修改 DNS。
4. GA4 若不存在，建立 Property，命名為 `網域｜中文名稱`，時區使用使用者指定的時區；若未指定，依使用者所在地預設為 Asia/Taipei。建立 Web data stream 時使用網站正式 URL，並以 `網域｜中文名稱` 命名。
5. 將客戶加入查看權限：GSC 使用 Restricted（僅查看），GA4 使用 Viewer（僅查看）。不要給 Owner、Full、Editor 或 Administrator，除非使用者明確要求更高權限。
6. 每個變更完成後核對資源名稱、Email、權限層級及狀態；邀請尚未接受時，回報為「已送出邀請」，不可寫成「客戶已可查看」。

## 查詢與修改原則

- 查詢前先鎖定正確的 property／stream，回報資料期間、時區與使用的資源。
- 修改追蹤代碼、資料保留、內部流量、轉換事件或分享設定前，先確認使用者明確指定目標與新值；修改完成後再次核對。
- GSC 的搜尋分析資料與 GA4 的事件／使用者資料定義不同，不要直接把兩者數字當成同一指標。
- 若頁面要求重新登入、二次驗證、管理員批准或 DNS 操作，停在該步驟並用簡短文字告知使用者需要做什麼。

## 完成回報格式

完成或部分完成後，固定回報：

- GSC：資源類型、驗證狀態、客戶 Email 與權限狀態。
- GA4：Property 名稱／ID、Web stream 名稱／ID、客戶 Email 與權限狀態。
- 任何未完成原因及下一步。
- 可複製連結：
  - GSC Domain property：`https://search.google.com/search-console?resource_id=sc-domain%3A{domain}`
  - GA4：若已取得 Property ID，使用 `https://analytics.google.com/analytics/web/#/p/{property-id}/reports/`；尚未取得 ID 時提供 `https://analytics.google.com/analytics/web/` 並標明需在帳戶中選取資源。

連結必須以 Markdown 連結呈現，並保留完整 URL 方便複製。只回報實際取得或驗證過的 ID，不要猜測 ID。
