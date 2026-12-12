# 生活羅盤 · 42 天實驗
純 HTML/CSS/JS PWA，不需安裝 npm 或後端服務。資料在瀏覽器 localStorage，請定期匯出 JSON 備份。CSV 用於分析，JSON 用於還原。網站原始碼不包含個人紀錄。

## GitHub Pages
1. 建立 repository `life-compass`（使用免費帳號時，可使用 public repo）。
2. 將此資料夾中的全部檔案上傳到 repository 根目錄（不要再套一層資料夾）。
3. Settings → Pages → Build and deployment → Deploy from a branch → main / (root) → Save。
4. 網址為 `https://YOUR_USERNAME.github.io/life-compass/`（以 GitHub Pages 實際顯示為準）。
5. iPhone Safari 開啟網站，分享 → 加入主畫面 → 開啟為網頁 App → 加入。

## 本機測試
在此目錄執行 `python3 -m http.server 8000`，電腦開啟 `http://localhost:8000`。也可直接開啟 index.html 預覽，惟 file:// 的本機儲存行為依瀏覽器而異，且不支援 Service Worker。正式安裝請使用 HTTPS。

## 注意
預設起始日為首次開啟日期，可在設定修改。分析規則為探索性提示（兩階段至少各五天有效評分、一分差距），不代表因果或醫療診斷。缺漏評分不補零。匯入 JSON 會取代原紀錄。首次連線且離線快取完成後才能離線使用。

## 發布內頁更新
每次發布內頁變更時，將 index.html 的 app-release 與 sw.js 的 RELEASE 同步改為新的版本值，並在同一筆提交發布。Service Worker 下載完整版本並確認版本值一致後才會等待啟用。App 開啟或切回前景時會檢查，等紀錄、回顧與起始日輸入儲存後才重新載入。下載失敗時仍使用目前已安裝的版本。

iPhone 主畫面圖示在加入時設定。若要更換已安裝的圖示，先從原 App 匯出 JSON 備份，再從 Safari 重新加入。若新加入的 App 沒有原紀錄，可匯入備份。
