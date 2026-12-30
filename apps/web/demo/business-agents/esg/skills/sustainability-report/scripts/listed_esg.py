"""查上市櫃公司的 ESG 揭露資料：即時下載臺灣證券交易所與證券櫃檯買賣中心 OpenAPI「企業 ESG 資訊揭露彙總資料」。

不存副本；欄位名稱照官方原樣輸出。官方 JSON 偶有未跳脫的控制字元，用非嚴格模式解析。
依政府資料開放授權條款使用，引用時註明出處與出表日期。

用法：python3 listed_esg.py urls --topic ghg [--json]
      python3 listed_esg.py find --topic ghg --company 1101 [--company 台泥 ...] [--file 已下載的檔案 ...] [--json]
topic：ghg（溫室氣體）、energy（能源）、water（水資源）、waste（廢棄物）、climate（氣候相關議題）、supply-chain（供應鏈）
"""
import argparse
import json
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

TOPICS = {"ghg": 1, "energy": 2, "water": 3, "waste": 4, "climate": 8, "supply-chain": 13}
TWSE = "https://openapi.twse.com.tw/v1/opendata/t187ap46_L_{}"
TPEX = "https://www.tpex.org.tw/openapi/v1/t187ap46_O_{}"


def urls(topic):
    n = TOPICS[topic]
    return [TWSE.format(n), TPEX.format(n)]


def parse(text):
    data = json.loads(text, strict=False)
    if not isinstance(data, list) or not all(isinstance(r, dict) for r in data):
        raise ValueError("格式不是資料列的陣列，官方可能改版或正在維護")
    return data


def read_file(path):
    with open(path, encoding="utf-8-sig") as f:
        return f.read()


def download(url):
    with urllib.request.urlopen(url, timeout=60) as resp:
        return resp.read().decode("utf-8-sig")


def load(topic, files):
    get, targets = (read_file, files) if files else (download, urls(topic))

    def attempt(target):
        try:
            return parse(get(target)), None
        except Exception as e:  # 連線、HTTP 錯誤、格式改版都記下來，另一個來源照查
            return None, f"{type(e).__name__}: {e}"

    rows, sources, failed = [], [], []
    with ThreadPoolExecutor() as pool:  # 證交所與櫃買中心同時下載
        for target, (data, error) in zip(targets, pool.map(attempt, targets)):
            if error:
                failed.append({"source": target, "error": error})
            else:
                rows += data
                sources.append({"source": target, "rows": len(data)})
    return rows, sources, failed


def find(rows, query):
    if query.isdigit():
        matches = [r for r in rows if r.get("公司代號") == query]
    else:
        matches = [r for r in rows if (r.get("公司名稱") or "").startswith(query)]
    if not matches:
        note = "本次未查到：可能不是上市櫃公司、名稱或代號有誤，或該公司未揭露此主題；改用股票代號再查一次"
    elif len(matches) > 1:
        note = "公司名稱是簡稱，找到多家：可能同名，未確認；請用股票代號確認是哪一家"
    else:
        note = None
    return {"query": query, "matches": matches, "note": note}


def main():
    parser = argparse.ArgumentParser(description="上市櫃公司 ESG 揭露資料（證交所、櫃買中心 OpenAPI）")
    sub = parser.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("urls", help="印出官方網址")
    p.add_argument("--topic", choices=list(TOPICS), required=True)
    p.add_argument("--json", action="store_true")
    p = sub.add_parser("find", help="依股票代號或簡稱查")
    p.add_argument("--topic", choices=list(TOPICS), required=True)
    p.add_argument("--company", action="append", required=True, help="股票代號（優先）或公司簡稱，可重複")
    p.add_argument("--file", action="append", help="改讀已下載的官方 JSON 檔，不連網")
    p.add_argument("--json", action="store_true")
    a = parser.parse_args()

    if a.cmd == "urls":
        result = {"topic": a.topic, "urls": urls(a.topic)}
    else:
        rows, sources, failed = load(a.topic, a.file)
        result = {
            "topic": a.topic,
            "queried_at": datetime.now(timezone(timedelta(hours=8))).isoformat(timespec="seconds"),
            "sources": sources, "failed_sources": failed,
            "results": [find(rows, q.strip()) for q in a.company],
        }
        if failed:
            result["fallback"] = "有來源讀不到：請使用者到官方網址下載後，用 --file 讀：" + "、".join(urls(a.topic))

    print(json.dumps(result, ensure_ascii=False, indent=None if a.json else 2))


if __name__ == "__main__":
    main()
