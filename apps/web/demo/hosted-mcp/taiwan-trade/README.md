# taiwan-trade（平台代管 MCP）

台灣進出口關務資料：海關進口稅則、稅則預先審核案例、貨品輸出入規定、戰略性高科技貨品出口實體管理名單。進出口與關務顧問用它查號列、稅率與規定代號；法規條文與判決用 `taiwan-law`。

| 工具 | 做什麼 | 資料 |
|---|---|---|
| `search_tariff(query, limit=20)` | 用中英文貨名關鍵字或號列前幾碼找候選號列（不含稅率） | 打包 |
| `get_tariff(code, import_date="")` | 11 碼號列在某個進口日期的三欄稅率、第二欄各協定國稅率、統計單位、稽徵規定與輸入／輸出規定代號；套用修正表，`upcoming` 列之後才生效的分年稅率；早於稅則檔日期的進口日期不查（請到 GC411） | 打包＋修正表 |
| `search_rulings(keyword="", code_prefix="", limit=10)` | 稅則預先審核案例全文搜尋，標出號列現在是否還存在 | 打包 |
| `get_trade_rules(code, on_date="")` | 號列在某日的輸入／輸出規定代號，附說明、主管機關、實施日期 | 即時 |
| `explain_trade_codes(codes, direction)` | 規定代號的說明與主管機關（`import`／`export`） | 即時 |
| `screen_export_entity(name, limit=20)` | 比對出口實體管理名單的名稱與別名（整個字詞相符才算） | 即時 |

稅則類的回傳都有 `data_version`（稅則檔日期＋已套用的修正）與 `verify_url`（關港貿單一窗口 GC411）；即時類的回傳有 `data_as_of`、`queried_at`、`source_url`，每份下載最多等 20 秒（runtime 呼叫工具的上限是 120 秒）；表頭、欄數或日期格式和預期不同時當作下載失敗。更新失敗沿用舊資料時寫在 `warnings`，10 分鐘內不再重試。`get_trade_rules` 的代號說明與主管機關是現行版本，說明的生效日晚於查詢日時寫在 `warnings`。

## 資料來源

全部是政府機關的官方開放資料，2026-12-29 實測。

| 資料 | 網址 | 取得方式 |
|---|---|---|
| 海關進口稅則（關務署，data.gov.tw 80871） | `https://opendata.customs.gov.tw/data/80871/csv.csv` | **打包**（`data/tariff.csv`）。12,680 個號列，檔案日期 2025-04-24 |
| 稅則預先審核案例（關務署，6713） | `https://opendata.customs.gov.tw/data/6713/csv.csv` | **打包**（`data/rulings.csv`）。13,470 筆，檔案日期 2020-04-23（案例到 2018 年左右） |
| 貨品輸出入規定（國際貿易署，6338） | `https://fbfh.trade.gov.tw/fh/ap/downLoadListf_exportFile.jsp?d_type=AllGoodsRule` | 即時，快取 24 小時。含歷史（實施日期、截止日期，民國年） |
| 輸入／輸出規定代號說明（16519 系列） | 同上網址 `d_type=IReg`、`d_type=EReg` | 即時，快取 24 小時 |
| 規定與主管機關（30171） | 同上網址 `d_type=RegAdmin` | 即時，快取 24 小時 |
| 戰略性高科技貨品出口實體管理名單（102368） | `https://www.trade.gov.tw/OpenData/getOpenData.aspx?oid=0F2CD336A579151B` | 即時，快取 24 小時（國際貿易署每日產製） |

**為什麼稅則要打包**：`opendata.customs.gov.tw` 與 `portal.sw.nat.gov.tw` 在 E2B（美國 IP）上 TLS 握手就被切斷（2026-12-29 實測兩次），代管機器抓不到，只能在台灣的電腦上下載後放進套件。國際貿易署在 E2B 上正常。

**User-Agent**：一律用 `AgentHub/1.0`（`common.py`）。國際貿易署會擋 Python 預設的 `Python-urllib`，不偽裝成瀏覽器。

**不接的**：關港貿單一窗口 GC411 的即時稅率明細回「本網頁僅支援瀏覽器使用」，頁尾寫未經允許不得轉載，不程式抓取，只附網址請使用者核對。報關匯率（GC331）同網域、E2B 連不到，不接。

**資料格式備註**：
- 第二欄稅率寫成「`0% (PA,GT,NI,SV,HN,NZ,SG) 7% (SZ)`」，括號內是適用的協定國代碼（對照在 `tariff.py` 的 `COUNTRIES`）；空字串表示沒有協定稅率。稅則檔用 `0%` 表示免稅、`NT$9.8/KGM` 表示從量。
- 貨品輸出入規定用 `123` 表示免證（准許），代號說明表把它寫成「(空白)」。
- 出口實體名單的名稱欄可能是「`英文名稱; 簡體中文：中文名稱`」，兩個都拿來比對；護照號碼欄不回傳。

## 修正表（`data/amendments.json`）

開放資料的稅則檔只有「下載當時」的稅率，之後的修正、分年降稅都不在檔案裡，所以我們維護一份修正表，查詢時依進口日期套用：

- 每次修正一筆：`id`、`title`、`source_url`（財政部主管法規系統的修正附件）、`in_force`（生效日）與 `in_force_basis`（生效日的依據）。
- `items` 依 8 碼稅則號別列每個階段（`from` 開始日期、`col1`／`col2`／`col3`，寫法同稅則檔），套用到該 8 碼底下的所有 11 碼號列。
- 查詢時選「已開始的最後一個階段」；**開始日期不晚於稅則檔日期的階段不套用**（稅則檔已涵蓋，而且可能含之後的其他修正）。

目前收錄（核對到 2026-12-29）：

| 修正 | 內容 | 生效日 |
|---|---|---|
| 114.6.4（臺巴經濟合作協定第 8 號決議文） | 豬肉、小麥粉、牛雜碎、米菓、工業用酒精、塑膠瓶、內褲、襪子、褲子、瓶蓋、車用線組等 18 個號別對巴拉圭（PY）調降；天然蜜分 114、115、116 年 1 月 1 日三階段 | 2025-07-05（國際貿易署新聞稿） |
| 115.1.28 | 麥芽、霍布花（啤酒花）第一欄改免稅 | 2026-01-30（沒有另定施行日，依中央法規標準法第 13 條推定） |

**新增一次修正**：到 [財政部主管法規系統的海關進口稅則](https://law-out.mof.gov.tw/LawContent.aspx?id=FL006328)「法規沿革」看有沒有新的修正，下載修正附件，逐格抄進 `amendments.json`（附件可能分好幾個生效日欄，每欄一個階段），查生效日的依據寫進 `in_force_basis`，在 `tests/test_tariff.py` 的 `PackagedData` 加一個號列的斷言，跑測試，重新部署。行政院依關稅法公告的機動稅率不放進修正表（期限短、常調整），由 `not_included` 提醒使用者看 GC411。

## 更新資料（要在台灣的電腦上跑）

每月一次，以及每次稅則修正公布、修正表更新後：

```bash
cd apps/web/demo/hosted-mcp/taiwan-trade
~/.venvs/taiwan-trade/bin/python build_data.py     # Windows：~/.venvs/taiwan-trade/Scripts/python
~/.venvs/taiwan-trade/bin/python -m unittest discover -s tests
```

- `build_data.py` 下載兩份 CSV，檢查欄位、筆數（至少 1 萬筆）、修正表的號列都還在，全部通過才覆蓋 `data/tariff.csv`、`data/rulings.csv`，並寫 `data/sources.json`（網址、檔案日期、下載時間、筆數、sha256）。失敗時不會動到舊資料。
- 輸出「已被稅則檔涵蓋的修正階段」時，表示關務署出了新的稅則檔：確認這些號列在新檔的稅率和修正表一樣後，可以把那些階段刪掉（不刪也不會套用）。
- 關務署改欄位時腳本會停下來並印出收到的欄位：改 `build_data.py` 的 `HEADERS` 與 `tariff.py`／`rulings.py` 的欄位對應與測試。
- 更新後 commit 資料檔，重新部署代管 MCP（上架腳本或 `apps/web/scripts/hosted-mcp.ts`）。

## 出處

本專案自己寫的程式。`server.py` 的平台通行證驗證照 `docs/creator/examples/hosted-python`（同 `taiwan-company`、`taiwan-counterparty`）。工具設計參考 [thecolab-ai/.skills](https://github.com/thecolab-ai/.skills) 的 `customs-tariff-nz`（MIT）：每筆結果附資料檔日期與官方網址、查到的號列是線索不是結論；沒有使用它的程式碼與紐西蘭資料。資料依《政府資料開放授權條款－第 1 版》使用；法令依著作權法第 9 條不受著作權保護。

## 測試

**改了這個套件就要跑**（這些測試不在 `pnpm test` 裡，不連網）。在這個目錄、裝好 `requirements.txt` 的虛擬環境裡執行：

```bash
python -m venv ~/.venvs/taiwan-trade      # 第一次；放在套件外，避免被打包上傳
~/.venvs/taiwan-trade/bin/pip install -r requirements.txt   # Windows：Scripts\pip
~/.venvs/taiwan-trade/bin/python -m unittest discover -s tests
```
