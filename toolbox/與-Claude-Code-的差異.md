# 官方工具箱與 Claude Code 原版 skill 的差異

這四個 skill（`docx`、`pdf`、`pptx`、`xlsx`）是從 Anthropic 的同名 skill 改來的，給 AgentHub 顧問的沙盒用。這份文件記錄改了什麼、為什麼改，以後要對照上游新版時從這裡開始。這份文件本身不打包進 skill zip。

## 來源與授權

- 來源：本機 Claude Code 同步下來的 skill，路徑
  `C:/Users/User/.claude/skills/synced/868891b4-bc5d-4eda-912a-e7b3fe956862_37d992e7-b452-4a6f-b5b5-2cb429460953/{docx,pdf,pptx,xlsx}`。
- 上游版本（manifest 的 `updatedAt`）：docx、pptx、xlsx 為 2026-12-05；pdf 為 2026-12-01。
- 授權：四個資料夾附的 `LICENSE.txt` 都是 Apache 2.0（2026-12-15 逐一確認），保留在每個資料夾。依 Apache 2.0 第 4(b) 條，改過的檔案開頭有「本檔由 AgentHub 修改，原始版本來自 Anthropic」的註記。
- `toolbox.json` 與本文件是我們自己寫的。

## 四個 skill 共通的改動

| 改動 | 原因 |
|---|---|
| 刪掉 Claude 專屬段落（SKILL.md 開頭「這個 session 有 Claude 自己的 Docs／slide-deck artifact 時改用它」，以及 description 裡對應的句子） | AgentHub 沒有 Docs connector、artifact。留著會讓顧問以為可以改用不存在的東西 |
| 新增「交付（AgentHub）」段：成品寫在工作目錄，用 `deliver_file` 交付，說明 `folder` 用法 | 原版沒有交付這一步；不交付，使用者就看不到下載按鈕 |
| 新增「中文字型（AgentHub）」段：檔案裡的字型用 `Microsoft JhengHei` | 使用者用 Windows／Mac 的 Office 打開要看到微軟正黑體；沙盒以 fontconfig 把它對應到 Noto Sans CJK TC，轉檔檢查才不會變方塊（我決定） |
| description 加中文觸發詞（Word 檔、PDF、簡報、試算表等） | 中文提問才會觸發 |
| 預裝說明對齊沙盒（apt／pip／npm 的清單見設計文件 §7） | 原版寫「已預裝」，我們會真的預裝；沒有的東西（`pdftk`、OCR）明確寫沒有 |
| 每個改過的檔案開頭加修改註記 | Apache 2.0 第 4(b) 條 |
| 保留不改：API 的坑、驗證流程、版面原則等英文原文 | 設計決定：不翻譯 |

## 逐個 skill

### docx（`docx/SKILL.md`、`docx/scripts/comment.py`）

- 刪除開頭「If you are about to make a new document and this session offers Claude's own docs…」整段；description 刪掉「However, if they ask for a document… Claude's own dedicated document or page skill or connector, use that instead…」。
- 新增「把已有的回覆轉成檔案」段（我決定）：照原文、不增刪或改寫數字、已交付的圖要放進去、不留【】等模板符號、做完用 `deliver_file`。這段放在工具箱裡，既有專案不用重新加顧問就會拿到。
- 「交付」段新增「一律不用【】」（2026-12-17 正式站驗收發現）：只寫在「轉成檔案」段時，Gemini 仍會在新做的文件或轉檔時加上「【重要聲明】」「【付款方式與說明】」這類標籤，所以改成所有 Word 檔都適用，並附 `grep` 檢查指令。
- 字型：docx-js 設 `font: { ascii: "Arial", eastAsia: "Microsoft JhengHei" }`。
- 「artifact of that view」改成「quirk of that view」（單純的英文用字，避免誤觸「artifact」字樣檢查）。
- `scripts/comment.py`：註解作者預設值由 `Claude` 改為 `AgentHub`，縮寫由 `C` 改為 `A`。

### pdf（`pdf/SKILL.md`、`pdf/REFERENCE.md`）

- 刪除 `pdftk` 段（沙盒沒有），改成指向 `qpdf`、`pypdf`。
- 「Extract Text from Scanned PDFs」的 `pytesseract` 範例、`REFERENCE.md` 的 OCR 備援、速查表的 OCR 列：改成「沙盒沒有 OCR」，掃描檔如實告訴使用者辨識不了；description 的「OCR on scanned PDFs to make them searchable」同步改掉。
- 新增中文字型段：第一選擇是 python-docx／docx 產 docx 再用 `soffice.py --convert-to pdf --outdir` 轉檔（LibreOffice 用 fontconfig 把微軟正黑體對應到 Noto Sans CJK TC 並嵌入）。reportlab 只在 docx 不適合時用，且改註冊 TrueType 的 AR PL UMing 台灣版子字型（`fonts-arphic-uming` 的 `uming.ttc`，`subfontIndex=2`）；原因：Debian 的 NotoSansCJK `.ttc` 是 CFF 輪廓，reportlab `TTFont` 不支援。沙盒的 fontconfig 把 UMing 隱藏（只給 reportlab 用路徑載入），並讓沒指定中文字型的文字偏向 Noto Serif CJK TC；否則 LibreOffice 會挑 UMing 的簡體字形版本（2026-12-16 範本檢查時發現）。
- 速查表與 Next Steps 不再推薦 pdf-lib（沙盒沒預裝），表單填寫只列 pypdf；`REFERENCE.md` 的 pdf-lib 區段開頭註明沒預裝、需 `npm install pdf-lib`。
- 新增預裝清單說明。
- 新增 `scripts/office/soffice.py`：從 docx 原樣複製（未修改，跟 pptx、xlsx 自帶的那份相同）。中文字型段用 `${CLAUDE_SKILL_DIR}/scripts/office/soffice.py` 轉檔，只勾 pdf 的顧問沙盒裡沒有 docx 工具箱，不能指向別的 skill 資料夾。

### pptx（`pptx/SKILL.md`）

- 刪除開頭「If this session offers a dedicated slide-deck artifact type…」整段；description 刪掉「default to using a dedicated slide-deck artifact type…」。
- 字型段：`THEME` 的 `headFontFace`／`bodyFontFace` 用 `Microsoft JhengHei`；說明 Typography 的 safe fonts 只適用純英文簡報，中文簡報預覽寬度只是近似，留約 10% 餘裕。

### xlsx（`xlsx/SKILL.md`）

- 「Professional font (Arial…)」改成純英文活頁簿用 Arial，有中文就用 `Microsoft JhengHei`。
- 新增字型段（openpyxl `Font(name="Microsoft JhengHei")`、欄寬留給中文）。

## 路徑檢查（skill 資料夾是唯讀的）

逐一檢查 `scripts/` 下會寫檔的程式，沒有任何一支寫進 skill 自己的資料夾，所以腳本本身沒改路徑：

- `office/soffice.py`：LibreOffice 設定檔與輸入暫存用 `tempfile`（`/tmp`），socket shim 的 `.c`／`.so` 寫在 `tempfile.gettempdir()`。
- `docx/scripts/accept_changes.py`：設定檔在 `/tmp/libreoffice_docx_profile`。
- `xlsx/scripts/recalc.py`：設定檔與副本在 `tempfile.TemporaryDirectory`；只把結果寫回使用者指定的檔案。
- `pdf/scripts/*`、`pptx/scripts/{add_slide,clean,thumbnail}.py`：輸出都寫到呼叫時指定的路徑或目前目錄（`thumbnail.py` 預設 `thumbnails` 寫在目前目錄）。
- `xlsx/scripts/symbol_rows.py`：只是把 skill 資料夾路徑印在訊息裡，不寫檔。

`scripts/office/soffice.py` 在顧問帳號下實際能不能跑，要等沙盒裝好套件後用 `probe-sandbox.ts` 驗收（Task 7）。

## 刪掉的檔案

沒有刪除任何檔案。四個資料夾整個複製（含 `scripts/office/schemas/` 的 XSD），只清掉複製時帶進來的 `__pycache__`。

## 以後對照上游新版

1. 看上游 manifest 的 `updatedAt`，跟上面記的日期比。
2. 把上游新版複製到暫存資料夾，與 `toolbox/<name>/` 逐檔比較，例如
   `diff -ru <上游>/<name> toolbox/<name>`。
3. 預期的差異只有上面列的那些；其他差異是上游新改的，逐項決定要不要採用。重新套用本文件的各項改動時，同步更新上面的上游日期。
4. 改完執行 `pnpm exec tsx scripts/publish-toolbox.ts`（在 `apps/web`）重新上傳。
