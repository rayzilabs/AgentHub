"""重建打包的稅則與預審案例資料（data/tariff.csv、data/rulings.csv、data/sources.json）。

關務署開放資料擋海外 IP（E2B 連不到），所以要在台灣的電腦上跑：
    python build_data.py
跑完看輸出的「已被稅則檔涵蓋的修正階段」，照 README.md「更新資料」處理，再重新部署。"""
import csv
import hashlib
import io
import json
import os
import sys
from email.utils import parsedate_to_datetime

import common

SOURCES = {
    "tariff": "https://opendata.customs.gov.tw/data/80871/csv.csv",
    "rulings": "https://opendata.customs.gov.tw/data/6713/csv.csv",
}
HEADERS = {
    "tariff": ["貨品分類號列", "中文貨名", "英文貨名", "第一欄稅率", "第二欄稅率", "第三欄稅率",
               "統計數量單位", "統計重量單位", "稽徵規定", "輸入規定", "輸出規定"],
    "rulings": ["稅則分類理由", "稅則", "稅則號別", "統計號別", "檢查碼", "申報貨品名稱", "材質成分",
                "功能及用途", "發文文號", "發文日期", "中文稅則名稱", "英文稅則名稱", "備註"],
}
MIN_ROWS = 10000  # 2026-12-29：稅則 12,680 筆、預審案例 13,470 筆


class BuildError(Exception):
    pass


def _parse(name, body, min_rows):
    try:
        rows = list(csv.reader(io.StringIO(body.decode("utf-8-sig"))))
    except UnicodeDecodeError as e:
        raise BuildError(f"{name}：不是 UTF-8（{e}）") from e
    if not rows or rows[0] != HEADERS[name]:
        raise BuildError(f"{name}：欄位和預期不同，關務署可能改了格式。收到：{rows[0] if rows else '空檔'}")
    data = [r for r in rows[1:] if any(v.strip() for v in r)]
    if len(data) < min_rows:
        raise BuildError(f"{name}：筆數只有 {len(data)}（至少要 {min_rows}），可能下載不完整")
    return data


def build(data_dir, fetch=common.fetch, min_rows=MIN_ROWS) -> dict:
    downloaded, sources = {}, {}
    for name, url in SOURCES.items():
        body, headers = fetch(url)
        data = _parse(name, body, min_rows)
        modified = headers.get("Last-Modified")
        downloaded[name] = (body, data)
        sources[name] = {
            "url": url,
            "last_modified": parsedate_to_datetime(modified).date().isoformat() if modified else None,
            "downloaded_at": common.now_taipei().isoformat(timespec="seconds"),
            "rows": len(data),
            "sha256": hashlib.sha256(body).hexdigest(),
        }
    if not sources["tariff"]["last_modified"]:
        raise BuildError("tariff：回應沒有 Last-Modified，無法判斷稅則檔是哪一天的版本")

    with open(os.path.join(data_dir, "amendments.json"), encoding="utf-8") as f:
        amendments = json.load(f)["amendments"]
    prefixes = {r[0][:8] for r in downloaded["tariff"][1]}
    missing = [f'{a["id"]} {i["code8"]}' for a in amendments for i in a["items"] if i["code8"] not in prefixes]
    if missing:
        raise BuildError(f"修正表的號列在新的稅則檔裡找不到（可能已改號列）：{', '.join(missing)}。先改 amendments.json")
    base = sources["tariff"]["last_modified"]
    obsolete = [f'{a["id"]} {i["code8"]} {p["from"]}' for a in amendments for i in a["items"]
                for p in i["phases"] if p["from"] <= base]

    for name, (body, _) in downloaded.items():
        _write(os.path.join(data_dir, f"{name}.csv"), body)
    _write(os.path.join(data_dir, "sources.json"), (json.dumps(sources, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))
    return {"sources": sources, "obsolete_phases": obsolete}


def _write(path, body):
    tmp = path + ".part"
    with open(tmp, "wb") as f:
        f.write(body)
    os.replace(tmp, path)


if __name__ == "__main__":
    here = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data")
    try:
        result = build(here)
    except (BuildError, common.SourceError) as e:
        sys.exit(f"失敗，資料沒有更新：{e}")
    for name, s in result["sources"].items():
        print(f"{name}：{s['rows']:,} 筆，檔案日期 {s['last_modified']}")
    if result["obsolete_phases"]:
        print("已被稅則檔涵蓋的修正階段（查詢時不會再套用；確認稅則檔的稅率和修正表相同後可以刪掉）：")
        for p in result["obsolete_phases"]:
            print("  " + p)
