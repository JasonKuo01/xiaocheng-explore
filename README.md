# 小城探索

這是一個行動優先的課程、活動與場地預訂平台，包含：
- 會員註冊與登入
- 探索值等級與折上折
- 會員上架，管理員審核
- 綠界 ECPay 金流

## 部署到 Vercel + Supabase

### 1. 建立 Supabase 資料庫
1. 到 https://supabase.com 註冊並按「New project」。
   - Region 建議選 Northeast Asia（Tokyo），離台灣最近。
   - 設定一組資料庫密碼並記下來。
2. 專案建好後，按上方的「Connect」，複製 **Transaction pooler** 的連線字串（port 6543）。
3. 把連線字串裡的 `[YOUR-PASSWORD]` 換成剛剛的資料庫密碼。

資料表不需要手動建立，網站第一次被打開時會自動建立。

### 2. 部署到 Vercel
1. 到 https://vercel.com 用 GitHub 帳號登入，按「Add New → Project」，匯入 `xiaocheng-explore`。
2. Framework Preset 選「Other」，其他建置設定維持預設（`vercel.json` 已經設定好）。
3. 在「Environment Variables」填入下表，然後按 Deploy。

| 名稱 | 值 | 說明 |
|---|---|---|
| `DATABASE_URL` | 第 1 步的連線字串 | 必填 |
| `ADMIN_EMAIL` | 你的管理員 Email | 第一次啟動時建立管理員 |
| `ADMIN_PASSWORD` | 至少 10 字元的強密碼 | 同上 |
| `PAYMENT_PROVIDER` | `mock` 或 `ecpay` | 預覽用 `mock`；要試綠界填 `ecpay` |
| `ECPAY_ENV` | `stage` | 綠界測試環境 |
| `ECPAY_MERCHANT_ID` / `ECPAY_HASH_KEY` / `ECPAY_HASH_IV` | 見 `.env.example` | 綠界公開測試帳號 |
| `SEED_DEMO` | `1` | 放入示範課程與場地；正式上線改 `0` |
| `ADMIN_PATH` | 例如 `/ops-7f3k` | 選填，自訂後台網址 |

部署完成後，Vercel 會給你一個 `https://xxx.vercel.app` 網址：
- 會員前台：`https://xxx.vercel.app/`
- 管理後台：`https://xxx.vercel.app/admin`

### 3. 正式上線前
- 把 `APP_ENV` 設為 `production`。這樣會禁止模擬付款，`PAYMENT_PROVIDER` 必須是 `ecpay`。
- 把 `SEED_DEMO` 設為 `0`，並到 Supabase 的 Table Editor 刪除示範資料。
- 換成你自己的綠界特店資料，並把 `ECPAY_ENV` 設為 `production`。
- 如果有綁自訂網域，把 `PUBLIC_BASE_URL` 設成那個網域，綠界的付款通知才會送到正確的網址。

## 本機開發

需要 Node.js 22，以及一個 Postgres 資料庫。最簡單的做法是直接用 Supabase 的連線字串；也可以用本機的 Postgres。

```bash
npm install
cp .env.example .env      # 填入 DATABASE_URL 等設定
npm start                 # http://localhost:3000
npm test                  # 綠界 CheckMacValue 官方測試向量
```

| 入口 | 網址 | 帳號 |
|---|---|---|
| 會員前台 | `/` | 自行註冊，或用示範會員 `demo@xiaocheng.test` / `demo1234` |
| 管理後台 | `/admin`（可用 `ADMIN_PATH` 改成別的路徑） | 環境變數 `ADMIN_EMAIL` / `ADMIN_PASSWORD` |

新增或重設管理員：`npm run create-admin -- 信箱 密碼 [名稱]`。這個指令會連到 `.env` 裡 `DATABASE_URL` 指定的資料庫。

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
- 登入嘗試有次數限制，紀錄存在資料庫，所以 Vercel 上多個執行個體之間也有效。
- 所有修改資料的 API 都要帶自訂標頭，防止跨站請求（CSRF）。
- 有 CSP 安全標頭，限制網頁只能把表單送往自己和綠界。

## 金流：綠界 ECPay

`PAYMENT_PROVIDER` 控制使用哪種付款方式：

- **`mock`**：開發和預覽用，不經綠界直接標記付款成功。設定 `APP_ENV=production` 時會禁止模擬付款，避免正式站被免費下單。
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
2. 部署在 Vercel 上就能直接測試，因為 Vercel 網址是 https，綠界連得到。本機開發則需要 ngrok 或 Cloudflare Tunnel，並把 `PUBLIC_BASE_URL` 設成那個網址。
3. 在綠界付款頁使用測試信用卡：`4311-9522-2222-2222`，安全碼 `222`，有效期限填任何未來日期，3D 驗證碼依頁面指示輸入。

### 正式上線前

1. 向綠界申請特店，取得自己的 MerchantID、HashKey、HashIV，填入 `.env`。
2. 設定 `ECPAY_ENV=production`、`APP_ENV=production`。
3. 預設 `ECPAY_CHOOSE_PAYMENT=Credit`（只開信用卡）。如果要開 ATM 或超商代碼（改成 `ALL`），使用者可能幾天後才付款，需要另外處理名額保留。

## 資料庫存在哪裡

所有資料都存在 **Supabase 的 PostgreSQL 資料庫**，包括會員、管理員、登入狀態、商品、訂單、探索值紀錄和登入次數限制。Vercel 只負責執行程式，本身不保存任何資料。
- 在 Supabase 後台的 Table Editor 可以直接查看和修改資料。
- Supabase 的 Pro 方案有每日自動備份；免費方案請定期用 Database → Backups，或 `pg_dump` 自行備份。
- 所有資料表都開啟了 Row Level Security，而且沒有設定任何存取規則。所以外部無法透過 Supabase 的 Data API 讀取這些資料，只有本網站的伺服器能存取。
- 上傳的封面圖目前直接存在資料庫裡。圖片變多之後，建議改存 Supabase Storage。

## 專案結構

```
src/app.js           API、付款通知（Express）
src/server.js        本機啟動
api/index.js         Vercel 進入點
vercel.json          Vercel 設定
src/db.js            Supabase 連線、資料表結構與示範資料
src/auth.js          密碼雜湊、登入 session、登入次數限制
src/ecpay.js         綠界 CheckMacValue 與付款表單
src/shared/rules.js  等級／折扣規則（前後端共用）
public/              會員前台
src/views/admin.html 管理後台頁面（只從 ADMIN_PATH 提供）
scripts/             建立管理員指令
test/                綠界官方測試向量
prototype/           先前的單檔原型（僅供參考）
scripts/build.js     Vercel 建置時複製前端共用檔案
```
