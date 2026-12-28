# 小城探索

這是一個行動優先的課程、活動與場地預訂平台，包含：
- 會員註冊與登入
- 探索值等級與折上折
- 會員上架，管理員審核
- 綠界 ECPay 金流

## 快速開始

需要 Node.js 22.13 以上版本，不需要另外安裝資料庫。

```bash
npm install
cp .env.example .env      # 依需求修改設定
npm start                 # http://localhost:3000
npm test                  # 綠界 CheckMacValue 官方測試向量
```

| 入口 | 網址 | 帳號 |
|---|---|---|
| 會員前台 | `/` | 自行註冊，或用示範會員 `demo@xiaocheng.test` / `demo1234` |
| 管理後台 | `/admin`（可用 `ADMIN_PATH` 改成別的路徑） | `.env` 的 `ADMIN_EMAIL` / `ADMIN_PASSWORD` |

新增或重設管理員：`npm run create-admin -- 信箱 密碼 [名稱]`

## 角色與登入

**會員**
- 在前台用 Email 和密碼註冊、登入。
- 同一個帳號可以購買，也可以上架課程或場地。

**管理員**
- 帳號存在獨立的 `admins` 資料表，和會員帳號完全分開。
- 管理員帳號不能在網站上註冊，只能用指令或 `.env` 建立。
- 管理員只能從後台網址登入；前台沒有任何切換按鈕或連結。
- 會員的登入狀態無法呼叫後台 API（會回傳 401）。

**安全措施**
- 密碼以 scrypt 加鹽雜湊後儲存。
- 登入狀態用 httpOnly cookie 保存，資料庫只存 token 的 SHA-256。
- 登入嘗試有次數限制。
- 所有修改資料的 API 都要帶自訂標頭，防止跨站請求（CSRF）。
- 有 CSP 安全標頭，限制網頁只能把表單送往自己和綠界。

## 金流：綠界 ECPay

`PAYMENT_PROVIDER` 控制使用哪種付款方式：

- **`mock`**：開發用，不經綠界直接標記付款成功。設定 `NODE_ENV=production` 時程式會拒絕啟動，避免正式站被免費下單。
- **`ecpay`**：串接綠界全方位金流（AIO）。

付款流程：
1. 前端送出訂單。
2. 伺服器用會員目前的等級重新計算金額（不採用前端傳來的價格），建立待付款訂單，名額保留 20 分鐘。
3. 伺服器回傳已簽章的表單，瀏覽器自動送到綠界付款頁。
4. 綠界把付款結果通知 `POST /ecpay/return`。伺服器驗證 CheckMacValue、特店編號和金額後：
   - 標記訂單已付款
   - 產生核銷碼
   - 加上探索值（重複通知不會重複加點）
   - 回應 `1|OK`
5. 使用者被導回 `POST /ecpay/result`，再轉回首頁顯示票券。

### 在測試環境試付款

1. 在 `.env` 設定 `PAYMENT_PROVIDER=ecpay`、`ECPAY_ENV=stage`。`.env.example` 已經填好綠界公開的測試商店資料。
2. `PUBLIC_BASE_URL` 要填綠界連得到的網址。本機開發可以用 ngrok 或 Cloudflare Tunnel，例如 `PUBLIC_BASE_URL=https://xxxx.ngrok-free.app`。
3. 在綠界付款頁使用測試信用卡：`4311-9522-2222-2222`，安全碼 `222`，有效期限填任何未來日期，3D 驗證碼依頁面指示輸入。

### 正式上線前

1. 向綠界申請特店，取得自己的 MerchantID、HashKey、HashIV，填入 `.env`。
2. 設定 `ECPAY_ENV=production`、`NODE_ENV=production`，並使用 https 網址。
3. 預設 `ECPAY_CHOOSE_PAYMENT=Credit`（只開信用卡）。如果要開 ATM 或超商代碼（改成 `ALL`），使用者可能幾天後才付款，需要另外處理名額保留。

## 資料庫存在哪裡

預設是伺服器上的一個 SQLite 檔案：`data/xiaocheng.db`，可用 `DB_PATH` 指定其他位置。
- 使用 Node.js 內建的 `node:sqlite`，不需要另外安裝或架設資料庫伺服器。
- 會員、管理員、登入狀態、商品、訂單和探索值紀錄都在這一個檔案裡。
- 上傳的封面圖目前也直接存在資料庫裡。

部署時要注意：
- **資料庫檔案必須放在持久化磁碟上**。Render、Railway、Fly.io 等平台要掛 Volume，並把 `DB_PATH` 指到 Volume 裡；否則每次重新部署資料都會消失。
- **備份**：定期複製 `data/` 資料夾，或使用 Litestream 這類工具持續備份到雲端儲存。
- **流量變大或要多台伺服器時**：可以改用代管的 PostgreSQL（例如 Supabase、Neon、Google Cloud SQL），封面圖改存物件儲存（例如 S3 或 Cloudflare R2）。資料表結構可以直接搬過去。

## 專案結構

```
src/server.js        API、付款通知、靜態檔案
src/db.js            資料表結構與示範資料
src/auth.js          密碼雜湊、登入 session、登入次數限制
src/ecpay.js         綠界 CheckMacValue 與付款表單
src/shared/rules.js  等級／折扣規則（前後端共用）
public/              會員前台（index.html）與管理後台（admin.html）
scripts/             建立管理員指令
test/                綠界官方測試向量
prototype/           先前的單檔原型（僅供參考）
```
