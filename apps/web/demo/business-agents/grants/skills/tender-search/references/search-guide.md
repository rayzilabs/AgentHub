# 政府電子採購網查詢指南

資料截至 2026-12-02，依政府電子採購網（行政院公共工程委員會，https://web.pcc.gov.tw）官網頁面整理。官網改版時查詢網址的參數可能失效，那時請使用者從首頁「標案查詢」手動查。

**顧問不要自己用程式連這個網站**（官網會擋程式化存取）。下面的網址是組好給使用者點開用的。

## 一、招標查詢

查詢頁：https://web.pcc.gov.tw/prkms/tender/common/basic/indexTenderBasic

組網址（python）：

```python
from urllib.parse import urlencode
BASE = "https://web.pcc.gov.tw/prkms/tender/common/basic/readTenderBasic?"
TENDER_WAYS = {
    "全部": "TENDER_WAY_ALL_DECLARATION", "公開招標": "TENDER_WAY_1", "公開取得電子報價單": "TENDER_WAY_12",
    "公開取得報價單或企劃書": "TENDER_WAY_2", "經公開評選或公開徵求之限制性招標": "TENDER_WAY_4",
    "選擇性招標(個案)": "TENDER_WAY_3", "電子競價": "TENDER_WAY_10",
}
NOTICE_TYPES = {"招標公告": "TENDER_DECLARATION", "公開徵求": "SEARCH_APPEAL", "公開閱覽": "PUBLIC_READ", "政府採購預告": "PREDICT"}

def tender_url(keyword="", org="", way="全部", notice="招標公告", start="", end=""):
    p = {"pageSize": 50, "firstSearch": "true", "searchType": "basic", "isBinding": "N", "isLogIn": "N",
         "level_1": "on", "orgName": org, "tenderName": keyword, "tenderType": NOTICE_TYPES[notice],
         "tenderWay": TENDER_WAYS[way], "dateType": "isNow"}
    if start and end:   # 西元 YYYY/MM/DD；不給日期就是「現在還能投標」的案子
        p.update(dateType="isDate", tenderStartDate=start, tenderEndDate=end)
    return BASE + urlencode(p)

print(tender_url("網站維護"))
print(tender_url("清潔", way="公開取得報價單或企劃書"))
print(tender_url("教育訓練", notice="政府採購預告"))
```

結果列表欄位：機關名稱、標案案號、標案名稱、傳輸次數、招標方式、採購性質（工程、財物、勞務）、公告日期、截止投標、預算金額。點「檢視」進公告明細。

## 二、決標查詢（看行情與競爭對手）

查詢頁：https://web.pcc.gov.tw/prkms/tender/common/agent/indexTenderAgent

```python
def award_url(keyword="", org="", vendor="", start="", end=""):
    # 決標公告日期必填，西元 YYYY/MM/DD；未登入一次最多 186 天
    p = {"pageSize": 50, "firstSearch": "true", "isQuery": "true", "isBinding": "N", "isLogIn": "N",
         "orgName": org, "tenderName": keyword, "tenderStatus": "TENDER_STATUS_1",
         "tenderWay": "TENDER_WAY_ALL_DECLARATION", "awardAnnounceStartDate": start, "awardAnnounceEndDate": end,
         "tenderRange": "TENDER_RANGE_ALL", "gottenVendorName": vendor}
    return "https://web.pcc.gov.tw/prkms/tender/common/agent/readTenderAgent?" + urlencode(p)

print(award_url("網站維護", start="2026/06/05", end="2026/12/02"))
print(award_url(vendor="○○資訊股份有限公司", start="2026/06/05", end="2026/12/02"))   # 查某家廠商得過哪些標
```

列表欄位：機關名稱、案號、名稱、招標方式、標的分類、公告日期、決標金額。決標公告明細另有：預算金額、底價金額（公開時）、投標廠商家數、每家投標廠商名稱與是否得標、決標日期、履約起迄日期。

## 三、公告明細要請使用者提供的欄位

招標公告明細（不用登入就看得到）：
- 機關資料：機關名稱、聯絡人
- 採購資料：標案案號、名稱、標的分類、**採購金額級距**、依據法條、**預算金額**、是否後續擴充（擴充金額與期間）
- 招標資料：**招標方式**、**決標方式**、是否訂有底價、價格是否納入評選與占比、是否複數決標、是否屬統包、是否須技師簽證
- 領投開標：電子領標費用、**截止投標時間**、**開標時間與地點**、是否提供電子投標、**是否須繳押標金與額度**、是否須繳履約保證金
- 其他：**履約地點**、**履約期限**、契約是否採主管機關範本、**廠商資格摘要**、是否訂有與履約能力有關之基本資格、**附加說明**（常有疑義期限、文件有效期限、特殊規定）、疑義異議申訴受理單位

招標文件（投標須知、契約、規格、評選須知）要用工商憑證或會員電子領標下載，請使用者上傳。

## 四、其他有用的查詢

| 查詢 | 用途 | 網址 |
|---|---|---|
| 公開閱覽查詢 | 招標前公開的規格，可提出意見 | https://web.pcc.gov.tw/prkms/tpRead/common/indexTpRead |
| 招標公告地圖查詢 | 依地區找案子 | https://web.pcc.gov.tw/prkms/tender/common/map/indexTenderMap |
| 政府採購法第 101 條停權案例 | 了解哪些行為會被停權 | https://web.pcc.gov.tw/piat/dispute/oneOOne/indexSearch |
| 招標文件範本 | 投標須知、各類採購契約範本（工程會） | https://www.pcc.gov.tw/content/list?eid=9807&lang=1 |
| 系統客服 | 帳號、電子領投標問題 | 0800-080-512 |

## 五、採購金額級距（決定程序與等標期）

| 級距 | 金額 | 依據 |
|---|---|---|
| 小額採購 | 公告金額十分之一以下（15 萬元以下）：得不經公告逕洽廠商 | 中央機關未達公告金額採購招標辦法第 5 條 |
| 未達公告金額 | 150 萬元以下；逾 15 萬元得公開取得書面報價或企劃書 | 同辦法第 2 條；公告金額為工程會依採購法第 13 條訂定的 150 萬元 |
| 公告金額以上未達查核金額 | 工程、財物 150 萬～5,000 萬元；勞務 150 萬～1,000 萬元 | 查核金額為工程會依採購法第 12 條訂定（工程、財物 5,000 萬元、勞務 1,000 萬元） |
| 查核金額以上未達巨額 | — | — |
| 巨額 | 工程 2 億元、財物 1 億元、勞務 2,000 萬元以上 | 投標廠商資格與特殊或巨額採購認定標準第 8 條 |

公告金額與查核金額的數字依臺中市政府採購處 114 年 6 月講義彙整工程會規定；引用前可用 `taiwan_law__search_taiwan_regulations` 查工程會最新公告。

## 出處

- 政府電子採購網：https://web.pcc.gov.tw （查詢頁面與欄位於 2026-12-02 整理）
- 〈中央機關未達公告金額採購招標辦法〉：https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=A0030067
- 〈投標廠商資格與特殊或巨額採購認定標準〉：https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=A0030099
- 臺中市政府採購處〈工程及技術服務採購作業〉講義（114/6/26）：https://purchase.taichung.gov.tw/media/1264666/114年6月26日工程及技術服務採購作業.pdf
