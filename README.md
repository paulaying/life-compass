# 生活羅盤 · v14

首頁可記錄每日狀態與活動。設定中可選生活方式實驗（42 天）、職涯方向探索（30 天）、綜合探索（42 天）或自由紀錄。初次使用預設綜合探索，原有的生活羅盤使用者沿用原計畫。

## 使用與備份

- 從原生活羅盤開啟 v9，沿用同一儲存空間內的舊紀錄。新版寫入 life-compass-v2，保留兩個舊版儲存鍵。
- 在「設定」選「匯入此瀏覽器舊版方向練習」。若裝置使用獨立儲存空間，請從原方向練習匯出 JSON，再於生活羅盤「設定 → 匯入備份」選檔。核對預覽後按「確認合併」。
- 同日期內容不同的日誌會保留在「分析 → 匯入紀錄與歷史版本」。匯入以現有已填內容為主，舊方向練習日誌仍可展開檢視。新裝置可依任一順序還原兩套備份。
- JSON 包含照片和文字，分析文字包含日誌及活動，CSV 只含每日生活紀錄。請把個人備份存於私人空間，避免上傳至公開程式庫。資料只在本機，請定期備份並在更換裝置前確認筆數與照片。
- 活動當天可先儲存四項評分，隔天再由首頁補評。只有同時有解決意願及隔日意願的紀錄會納入持續動力。空白不計分，零分會保留。

## 發布及更新

將應用檔案放在 GitHub Pages 的 life-compass 專案根目錄。首度連線後於設定確認「離線快取已就緒」。安裝到 iPhone 時，以 Safari 開啟並選「分享 → 加入主畫面」。內頁在開啟、切回前景或恢復連線時檢查更新。輸入、照片處理及匯入預覽結束後才套用。主畫面圖示依安裝時設定。

每次發布請同步遞增 index.html 的 app-release、畫面的版本標示、四處 JS/CSS 的版本參數及 sw.js 的 RELEASE。執行下列指令並一次提交完整版本。快取會核對 10 份資產的 SHA-256，套用時保留前一版快取。

```sh
node scripts/release.cjs --write
node scripts/release.cjs
```

## 測試

執行介面與還原測試需使用支援 jsdom 29 的 Node.js 版本，建議 Node 24。App 本身可直接靜態部署。

```sh
npm install --no-save --package-lock=false jsdom@29
node --test tests/*.test.cjs tests/weekly.cjs tests/drive.cjs
node tests/dom-ui.cjs
```

測試使用模擬的 Service Worker、儲存空間、DOM 及圖片處理。實機驗收可在測試站先安裝前版、建立測試紀錄，發布新版時保留輸入，確認儲存後才更新。接著開飛航模式重開並檢查紀錄與圖示，再測試拍照、補評及檔案還原。

## 每週方向建議

在「分析」預覽最近七天與前七天的統計。輸入私人通行碼後按生成，才會將摘要經專用 Worker 送到 OpenAI（依用量計費）。只分享模式、日期、量表統計、習慣次數與預設活動分類統計。重新載入會清除建議。無網路時仍可檢視本機統計。

weekly-worker.mjs 使用 Cloudflare Worker 模組。將 OPENAI_API_KEY 與獨立的 WEEKLY_TOKEN（建議密碼管理器產生 64 位隨機英數字）設為後端 Secret。請勿把密鑰加入程式庫。每個執行個體有 15 秒冷卻時間，可另綁定 WEEKLY_LIMIT 限流。自行部署請同步調整前端固定網址與 Worker 的允許來源。

在私人裝置可勾選記住通行碼。首次生成成功後，通行碼以明文存在同源 localStorage，其他同源程式也能存取。請勿在共用裝置啟用。按「忘記這台裝置的通行碼」可移除本機紀錄。若遺失裝置，請在 Cloudflare 更換 WEEKLY_TOKEN。

## Google Drive 自動備份

1. 在 Google Cloud 專案啟用 Google Drive API。設定 Google Auth platform 的授權畫面。若發布狀態為 Testing，將自己加入測試使用者。
2. 建立 Web application OAuth 用戶端。Authorized JavaScript origins 填入 https://paulaying.github.io（不含 /life-compass/）。授權範圍為 https://www.googleapis.com/auth/drive.file。
3. 在生活羅盤「設定 → 備份與隱私 → Google OAuth 設定」填入公開用戶端 ID 並連結。同一個 OAuth 專案與 Google 帳戶才能找到原有備份。

授權有效且 App 開啟期間，儲存紀錄會在連線時自動備份。暫停或關閉 App 後需重新連結。每份有變更的備份為獨立 JSON，包含現有匯出欄位與照片。列表顯示最近 25 份，更早版本可從 Drive 下載並手動匯入。若換裝置或雲端最新版本來自其他裝置，先預覽還原，或選「立即備份」以目前紀錄建立新版本。Google access token 只存在目前頁面的記憶體中，GPT 通行碼不包含在備份內。
