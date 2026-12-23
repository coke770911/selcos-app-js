# 學校手機 App 代登（WebView 開啟選課系統）

學生已經在學校手機 App 登入，App 開啟選課系統時不用再輸入帳號、密碼和驗證碼。

## 流程

```
學生在 App 點「選課」
  │
  ▼
App 前端 ──(1) 要求代登憑證──▶ App 後端（已知道學生是誰）
                                   │ 用共用金鑰簽一張 60 秒、只能用一次的憑證
App 前端 ◀──(2) 回傳憑證─────────┘
  │
  ▼ (3) WebView 開啟  https://選課網址/app#token=憑證
選課系統前端 ──(4) POST /api/auth/app-login──▶ 選課系統後端
                                                │ 驗簽章、期限、是否用過
                                                │ 檢查在學、開放時段、選課資格（與帳密登入相同）
選課系統前端 ◀──(5) 回傳登入 token ─────────────┘
  │
  ▼ 直接進入選課畫面
```

## App 端要做的事

### 1. App 後端簽發憑證

**一定要在 App 的後端伺服器簽發，金鑰不可以放進手機 App 安裝檔**（App 安裝檔可以被拆開，金鑰外流就能替任何學號登入）。

憑證是 HS256 簽章的 JWT，欄位：

| 欄位  | 內容                                           | 範例                                   |
| ----- | ---------------------------------------------- | -------------------------------------- |
| `sub` | 學號（英數字，1–20 字）                        | `112A0001`                             |
| `iss` | 固定 `aeust-app`                               | `aeust-app`                            |
| `aud` | 固定 `selcos`                                  | `selcos`                               |
| `iat` | 簽發時間（Unix 秒）                            | `1766390400`                           |
| `exp` | 到期時間，`exp - iat` 不可超過 120 秒，建議 60 | `1766390460`                           |
| `jti` | 每張憑證不同的隨機字串（8–64 字），建議 UUID   | `4f1c2b8e-9a7d-4c3e-8b1f-2d6e5a9c0f13` |

金鑰由選課系統管理者產生後，以安全管道交給 App 後端（不要用 Email 或通訊軟體明碼傳送），兩邊設定成同一個值（選課系統是 `server/.env` 的 `APP_SSO_SECRET`）。

**Node.js**（套件 `jsonwebtoken`）

```js
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';

const token = jwt.sign({ sub: stdNo }, process.env.SELCOS_APP_SECRET, {
  algorithm: 'HS256',
  expiresIn: 60,
  issuer: 'aeust-app',
  audience: 'selcos',
  jwtid: randomUUID(),
});
```

**PHP**（套件 `firebase/php-jwt`）

```php
use Firebase\JWT\JWT;

$now = time();
$token = JWT::encode([
    'sub' => $stdNo,
    'iss' => 'aeust-app',
    'aud' => 'selcos',
    'iat' => $now,
    'exp' => $now + 60,
    'jti' => bin2hex(random_bytes(16)),
], getenv('SELCOS_APP_SECRET'), 'HS256');
```

### 2. App 前端用 WebView 開啟

```
https://選課網址/app#token=憑證
```

- 憑證放在 `#` 後面：瀏覽器不會把 `#` 之後的內容送到伺服器，不會留在伺服器記錄或 Referer。選課頁讀到後會立刻從網址列移除。
- 每次開啟都要向 App 後端拿一張新的憑證；同一張憑證第二次開啟會顯示「憑證無效或已過期」。
- WebView 需要開啟 JavaScript 與 DOM Storage（sessionStorage），登入狀態存在 sessionStorage。
- 原生 WebView 直接開網址不受 iframe 限制，選課系統不用額外設定。如果 App 是網頁型（在自己的網頁裡用 `<iframe>` 嵌入選課系統），要把那個網頁的網域加到選課系統 `server/.env` 的 `FRAME_ANCESTORS`。

## 選課系統的行為

- 只能登入學生本人，不支援管理員代登。
- 憑證通過後，與帳密登入一樣檢查在學資料、開放時段、年級與問卷，也一樣有單一登入（在別處登入會讓 App 這邊被登出）。
- 登入紀錄 `cos_std_loginoutlog.log_admin` 寫 `app`，可以和帳密登入（`user`）區分。
- 錯誤回應：

| HTTP | code                 | 原因                                     |
| ---- | -------------------- | ---------------------------------------- |
| 401  | `APP_TOKEN_INVALID`  | 簽章不符、過期、有效期限太長或已用過     |
| 404  | `APP_LOGIN_DISABLED` | 選課系統沒有設定 `APP_SSO_SECRET`        |
| 403  | `NOT_ENROLLED` 等    | 與帳密登入相同的在學、開放時段、資格檢查 |
| 429  | `TOO_MANY_REQUESTS`  | 同一 IP 一分鐘超過 60 次                 |

## 開發測試

在測試模式（`NODE_ENV=development`）、`server/.env` 已設定 `APP_SSO_SECRET` 時，可以模擬 App 後端產生網址：

```bash
npm run app-token -w server -- 112A0001
```

印出的網址 60 秒內用瀏覽器開啟一次即可登入。正式模式不能執行這個指令。
