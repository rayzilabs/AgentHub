# taiwan-company（平台代管 MCP）

用統一編號查經濟部商業發展署的商工登記公示資料。會計稅務顧問用它在開發票、付款扣繳前核對對方的統編與抬頭，確認對方是公司還是商業（行號、獨資或合夥），以及有沒有停業、解散。

| 工具 | 做什麼 |
|---|---|
| `lookup_ubn` | 驗檢查碼 → 判斷公司／分公司／商業 → 回傳名稱、登記狀態、代表人、地址、設立日期、資本額、營業項目（商業另標獨資或合夥） |
| `search_companies` | 用公司名稱關鍵字找營業中的公司（最多 20 筆） |

## 資料來源

即時查詢 [經濟部商業發展署商工登記公示資料 API](https://data.gcis.nat.gov.tw/resources/swagger/swagger.json)（免金鑰，政府資料開放授權），不存副本。使用者可到 [商工登記公示資料查詢服務](https://findbiz.nat.gov.tw/) 自行核對。

2026-12-02 在 E2B 代管機器（美國 IP、Python 3.11）實測連得到，沒有擋海外 IP。

用到的 API（代號見 `gcis.py`）：統編查是否為公司、分公司及商業；公司登記基本資料應用一、應用三；商業登記基本資料應用三；公司名稱關鍵字查詢。

**限定 IP 的 API 不用**（2026-12-02 實測回「非授權介接之IP」）：商業名稱關鍵字搜尋、用分公司統編查分公司。所以分公司只回類型，行號不能用名稱找。

## 出處

改寫自 [asgard-ai-platform/mcp-tw-company](https://github.com/asgard-ai-platform/mcp-tw-company)（commit `1c4b171`，2026-04-14，MIT 授權，全文見 `LICENSE`）：

- 沿用它整理的 API 代號、查詢條件，以及放寬 Python 3.13 起嚴格 X.509 檢查的做法（經濟部憑證鏈過不了，CA 驗證照做）。
- 上游有 9 個工具、英文說明、要 Python 3.14、不相容 `mcp` 2.x；這裡合併成 2 個工具，說明改成繁體中文並寫明使用時機，加上統編檢查碼、民國日期轉西元、停業警示與查不到時的可能原因。
- `server.py` 的平台通行證驗證照 `docs/creator/examples/hosted-python`。

## 測試

**改了這個套件就要跑**（這些測試不在 `pnpm test` 裡，不連網）。在這個目錄、裝好 `requirements.txt` 的虛擬環境裡執行：

```bash
python -m venv ~/.venvs/taiwan-company      # 第一次；放在套件外，避免被打包上傳
~/.venvs/taiwan-company/bin/pip install -r requirements.txt   # Windows：Scripts\pip
~/.venvs/taiwan-company/bin/python -m unittest discover -s tests
```

## 維護

沒有要定期更新的資料。經濟部改 API 代號或欄位時，`lookup_ubn` 會回空結果或錯誤：先用 swagger 文件核對代號，再改 `gcis.py` 與測試裡的固定回應，重新上架。
