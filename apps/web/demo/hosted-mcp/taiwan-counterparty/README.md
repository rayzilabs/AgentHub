# taiwan-counterparty（平台代管 MCP）

查台灣交易對象有沒有出現在政府公布的違法、裁處名單。交易對象查核顧問用它查勞動法令、環保、證券裁罰紀錄；公司登記、董監事、稅籍用 `taiwan-company`，判決用 `taiwan-law`。

| 工具 | 做什麼 |
|---|---|
| `check_labor_violations(name, representative="", limit=30)` | 用名稱查勞動部公布的 7 種違法紀錄。回 `match`（完全同名／名稱包含）、名單括號裡的負責人（`unit_representative`），傳入商工登記代表人時標 `representative_match`；`methods` 寫每份資料是部分比對還是完整名稱比對 |
| `check_environmental_penalties(ubn, limit=30)` | 用統編查環境部列管事業污染源裁處。沒設定金鑰時回 `available: false` 與官方查詢網址，不是錯誤 |
| `check_fsc_penalties(keyword)` | 用股票代號或公司名稱查金管會證期局對上市櫃公司的裁罰 |

每個工具都回 `queried_at`（查詢時間）、資料來源網址、`coverage`（涵蓋範圍）；勞動部另回 `data_as_of`（整份下載的時間，或勞動部 API 回報的資料更新時間）與 `failed_sources`（這次沒查成的資料，要和真的 0 筆分開說）。

## 資料來源

全部是政府機關的官方開放資料，2026-12-08 實測。

| 資料 | 網址 | 涵蓋 | 取得方式 |
|---|---|---|---|
| 勞動部違反勞動法令事業單位（勞基法、性別平等工作法、勞退條例、就服法、職災保險法、中高齡就業法、工會法） | `https://apiservice.mol.gov.tw/OdService/download/<代號>`（代號見 `mol.py`） | 勞基法 80,448 筆（約民國 100 年 11 月起，17 MB）、勞退條例 510,455 筆（約 108 年 10 月起，108 MB）、職災保險法 27,396 筆、性平法 1,422 筆、就服法 99 筆、工會法 40 筆、中高齡就業法極少。勞動部自 114 年 10 月 23 日起公布的資訊持續公布、沒有期限 | 免金鑰。勞退條例用 datastore API 完整名稱比對；其他 6 份整份下載後部分比對，每天更新一次（見「快取」） |
| 環境部列管事業污染源裁處（資料集 34101） | `https://data.moenv.gov.tw/api/v2/ems_p_46` | 列管事業（工廠、場所）的裁處，用統編比對 | 要免費金鑰（見下節），即時查詢 |
| 金管會證期局裁罰（公開資訊觀測站 t187ap22） | `https://mopsfin.twse.com.tw/opendata/t187ap22_L.csv`（上市）、`_O.csv`（上櫃） | 上市櫃公司近期的裁罰 | 免金鑰，每次查詢即時下載（兩份都很小） |

使用者自行核對：[違反勞動法令事業單位（雇主）查詢系統](https://announcement.mol.gov.tw/)、[環境部環境資料查詢平台](https://prtr.moenv.gov.tw/)。這兩個網站都擋程式化存取（WAF、Cloudflare Turnstile），這裡不繞過，只附網址。

**勞動部名單的格式**：「事業單位名稱或負責人」欄有三種寫法：`臺豪鋼鐵股份有限公司(Chen Hao)`、`極強股份有限公司/張坤銘`、`陳詩茹即泰子企業行`（獨資，不拆）；括號裡有「公司」「廠」等字時當成名稱的一部分。負責人可能是英文拼音，這時不和中文姓名比對（`representative_match` 回 `null`）。中高齡就業法那份是 Big5，其他是 UTF-8（看回應的 `Content-Type`）。比對時全形轉半形、去空白、「臺」當「台」。

**環境部回應格式**：沒帶金鑰回 HTTP 200 純文字「api_key 不存在。」，金鑰錯誤回「該 API KEY 不存在或已失效。」（2026-12-08 實測）。有金鑰時的 JSON 格式（`records` 陣列）與欄位名稱是依資料集 34101 的欄位說明寫的，**金鑰設定後要實測一次**；格式不同時改 `moenv.py` 的 `FIELDS` 與測試。

**不接的名單**：工程會拒絕往來廠商開放資料會擋含 `agent` 的 User-Agent，使用者決定不改 User-Agent 程式化存取，先附網址請使用者自己查；使用者會向工程會確認能否程式下載，同意後另開單接上。

## 勞動部資料的比對方式與快取

勞動部的 datastore API（`https://apiservice.mol.gov.tw/OdService/rest/datastore/<代號>?filters=...`）只能完整字串比對（`q` 全文搜尋參數會被忽略），而名單的名稱欄常寫成「公司(負責人)」，所以：

- **整份下載、部分比對**（勞基法、性平法、就服法、職災保險法、中高齡就業法、工會法）：CSV 下載到 `~/.cache/taiwan-counterparty/`，串流匯入 sqlite（每份一個 `<代號>.db`，查詢用 `instr`），CSV 匯入後刪掉。2026-12-08 在 E2B 實測：建索引記憶體峰值 33 MB，查詢 0.1 秒內（「有限公司」9 萬多筆也是）。
- **完整名稱比對**（勞退條例，以及上面 6 份還沒下載好時）：用名稱、「名稱(代表人)」兩種寫法各查一次。負責人換過、寫英文拼音、名稱寫法不同的查不到，`methods` 會寫明，請使用者到官網確認。

**勞退條例為什麼不下載**：那份 108 MB、51 萬筆。2026-12-08 從 E2B（美國）下載，勞動部伺服器只有 150～190 KB/s，連線會在隨機位置斷掉而且不報錯（110 秒收到 20 MB、47 秒收到 7 MB）；不支援 Range 接續、不支援 gzip；datastore 分頁每次回的順序不同，不能可靠地分頁抓完。

**快取規則**：

- 下載先寫 `.part`，比對收到的大小等於 `Content-Length`（伺服器中途斷線不會報錯），匯入成功才 `os.replace`；失敗保留舊的 db，查詢結果的 `failed_sources` 會寫原因與使用中資料的時間。
- 超過 24 小時的資料：先用舊資料回答，在背景重新下載。沒有資料時先用完整名稱比對，背景下載。
- 伺服器啟動時在背景先下載。機器休眠時背景工作會暫停，下載可能中斷；中斷就保留舊資料，下次查詢再試。

## 環境部金鑰設定步驟（給平台管理者）

金鑰不要貼在對話、Jira 或任何文件裡，只在正式站的金鑰欄位輸入。

1. 到 [環境部環境資料開放平臺](https://data.moenv.gov.tw/) 註冊會員並登入，依網站指示申請 API 金鑰（免費）。
2. 用 Demo 創作者帳號 `creator@demo.agenthub.app` 登入正式站 <https://agenthub-kappa-pink.vercel.app>。
3. 到「交易對象查核顧問」的範本編輯頁（`/creator/<範本 id>`），在 MCP「taiwan-counterparty」的平台代管區塊：「金鑰」的名稱填 `MOENV_API_KEY`，值貼上金鑰，按「儲存金鑰」。
4. 執行中的版本會自動重新啟動並拿到金鑰，不用重新部署或重新上架。金鑰綁在範本與 MCP 名稱上，之後重跑上架腳本、部署新版本都會沿用。
5. 驗證：在租用這位顧問的專案裡請它查某個有工廠的公司統編的環保裁處，回覆不再出現「尚未設定環境部金鑰」即可；如果出現「金鑰無效或已失效」，回第 1 步確認金鑰。

## 出處

本專案自己寫的程式。`server.py` 的平台通行證驗證照 `docs/creator/examples/hosted-python`（同 `taiwan-company`）；統編檢查碼與放寬 X.509 嚴格檢查的做法沿用 `taiwan-company`。資料依《政府資料開放授權條款》使用。

## 測試

**改了這個套件就要跑**（這些測試不在 `pnpm test` 裡，不連網）。在這個目錄、裝好 `requirements.txt` 的虛擬環境裡執行：

```bash
python -m venv ~/.venvs/taiwan-counterparty      # 第一次；放在套件外，避免被打包上傳
~/.venvs/taiwan-counterparty/bin/pip install -r requirements.txt   # Windows：Scripts\pip
~/.venvs/taiwan-counterparty/bin/python -m unittest discover -s tests
```

## 維護

- 勞動部資料每天自動更新，不用人工處理。勞動部改代號或欄位時，`methods` 會一直是完整名稱比對、日誌有「檔案格式不符」：到 [政府資料開放平臺](https://data.gov.tw/) 搜尋「違反勞動」核對代號，改 `mol.py` 的 `SOURCES` 與測試，重新上架。
- 環境部金鑰失效時工具會回「金鑰無效或已失效」，照上一節重新設定。
- 金管會改檔名時 `check_fsc_penalties` 會回連不上：到公開資訊觀測站開放資料核對網址，改 `fsc.py` 的 `MARKETS`。
