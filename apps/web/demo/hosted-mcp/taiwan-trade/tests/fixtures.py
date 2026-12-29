"""測試用的小型資料夾：欄位與寫法照 2026-12-29 下載的關務署開放資料（80871 稅則、6713 預審案例）。"""
import json
import os
import tempfile

TARIFF_HEADER = '﻿"貨品分類號列","中文貨名","英文貨名","第一欄稅率","第二欄稅率","第三欄稅率","統計數量單位","統計重量單位","稽徵規定","輸入規定","輸出規定"\n'
TARIFF_ROWS = [
    '"04090000007","天然蜜","Natural honey","35%","0% (PA,GT,NI,SV,HN,NZ,SG,BZ) 7% (SZ)","45%","","KGM",,"F01 MW0 ",""\n',
    '"85171300005","智慧型手機","Smartphones","0%","0% (PA,GT,NI,SV,HN,NZ,SG,MH)","10%","PCE","KGM",,"602 ","S01 "\n',
    '"96170010009","保溫瓶及其他真空容器","Vacuum flasks and other vacuum vessels","5%","0% (PA,GT,NI,SV,HN,NZ,SG)","10%","PCE","KGM",,"C02 ",""\n',
    '"22030000107","啤酒，麥芽釀造","Beer made from malt","0%","","0%","LTR","KGM","T*","F01 463 ",""\n',
]
RULING_HEADER = '﻿"稅則分類理由","稅則","稅則號別","統計號別","檢查碼","申報貨品名稱","材質成分","功能及用途","發文文號","發文日期","中文稅則名稱","英文稅則名稱","備註"\n'
RULING_ROWS = [
    '"本案貨品為不銹鋼製真空保溫瓶，宜歸列第9617.00.10.00-9號。","96170010009","96170010","00","9","不銹鋼保溫瓶 500ml","不銹鋼304","飲料保溫","107CA0001","2018/03/01","保溫瓶及其他真空容器","Vacuum flasks",""\n',
    '"本案貨品為塑膠製水壺，非真空容器，宜歸列第3924.10.00.00-1號。","39241000001","39241000","00","1","塑膠隨行杯","PP 塑膠","盛裝飲料","106CA0002","2017/05/02","塑膠製餐具及廚房用具","Tableware of plastics",""\n',
]
AMENDMENTS = {
    "checked_through": "2026-12-29",
    "amendments": [{
        "id": "114.6.4",
        "title": "海關進口稅則修正部分稅則（中華民國 114 年 6 月 4 日華總一經字第11400055111號令）",
        "source_url": "https://law-out.mof.gov.tw/Download.ashx?FileID=52676&id=FL006328&type=LAW",
        "in_force": "2025-07-05",
        "items": [{
            "code8": "04090000", "name": "天然蜜",
            "phases": [
                {"from": "2025-07-05", "col1": "35%", "col2": "0% (PA,GT,NI,SV,HN,NZ,SG,BZ) 7% (SZ) 25% (PY)", "col3": "45%"},
                {"from": "2026-01-01", "col1": "35%", "col2": "0% (PA,GT,NI,SV,HN,NZ,SG,BZ) 3.5% (SZ) 20% (PY)", "col3": "45%"},
                {"from": "2027-01-01", "col1": "35%", "col2": "0% (PA,GT,NI,SV,HN,NZ,SG,SZ,BZ) 20% (PY)", "col3": "45%"},
            ],
        }],
    }],
}
SOURCES = {
    "tariff": {"url": "https://opendata.customs.gov.tw/data/80871/csv.csv", "last_modified": "2025-04-24",
               "downloaded_at": "2026-12-29T20:22:00+08:00", "rows": 4, "sha256": "x"},
    "rulings": {"url": "https://opendata.customs.gov.tw/data/6713/csv.csv", "last_modified": "2020-04-23",
                "downloaded_at": "2026-12-29T20:25:00+08:00", "rows": 2, "sha256": "y"},
}


def make_data_dir(test, tariff_rows=TARIFF_ROWS, amendments=AMENDMENTS, sources=SOURCES):
    tmp = tempfile.TemporaryDirectory()
    test.addCleanup(tmp.cleanup)
    files = {
        "tariff.csv": TARIFF_HEADER + "".join(tariff_rows),
        "rulings.csv": RULING_HEADER + "".join(RULING_ROWS),
        "amendments.json": json.dumps(amendments, ensure_ascii=False),
        "sources.json": json.dumps(sources, ensure_ascii=False),
    }
    for name, text in files.items():
        with open(os.path.join(tmp.name, name), "w", encoding="utf-8", newline="") as f:
            f.write(text)
    return tmp.name
