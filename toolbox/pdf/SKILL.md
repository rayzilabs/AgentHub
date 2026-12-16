---
name: pdf
description: "Use this skill whenever the user wants to do anything with PDF files. This includes reading or extracting text/tables from PDFs, combining or merging multiple PDFs into one, splitting PDFs apart, rotating pages, adding watermarks, creating new PDFs, filling PDF forms, encrypting/decrypting PDFs, extracting images, and reading scanned PDFs (no OCR in this sandbox). If the user mentions a .pdf file or asks to produce one, use this skill. 中文觸發詞：PDF、PDF 檔、合併 PDF、拆分 PDF、轉成 PDF、擷取 PDF 文字或表格、填 PDF 表單、浮水印。"
license: Complete terms in LICENSE.txt
---

> 本檔由 AgentHub 修改，原始版本來自 Anthropic（授權見 LICENSE.txt）。改了哪些地方見 repo 的 `toolbox/與-Claude-Code-的差異.md`。

# PDF Processing Guide

## Overview

This guide covers essential PDF processing operations using Python libraries and command-line tools. For advanced features, JavaScript libraries, and detailed examples, see REFERENCE.md. If you need to fill out a PDF form, read FORMS.md and follow its instructions.

`pypdf`, `pdfplumber`, `pypdfium2`, `reportlab`, `pdf2image`, `qpdf`, and poppler (`pdftotext`, `pdftoppm`, `pdfimages`) are preinstalled — do not run `pip install` first. Not available: `pdftk`, OCR (tesseract).

## Quick Start

```python
from pypdf import PdfReader, PdfWriter

# Read a PDF
reader = PdfReader("document.pdf")
print(f"Pages: {len(reader.pages)}")

# Extract text
text = ""
for page in reader.pages:
    text += page.extract_text()
```

## 交付（AgentHub）

- 成品寫在你自己的工作目錄（不是這個 skill 的資料夾，那裡是唯讀的）。暫存檔、轉檔輸出放工作目錄或 `/tmp`，每位顧問的 `/tmp` 是私人的。
- 做完一定要用 `deliver_file` 交付（`.pdf`），使用者才會在回覆裡看到下載按鈕；只寫進工作目錄使用者拿不到。
- `deliver_file` 的 `folder` 參數指定雲端資料夾（例如專案或日期資料夾）；沒有特別指定就用系統提示或 skill 要求的資料夾，同一批成品放同一個資料夾。
- 交付前先照本檔的驗證流程檢查過，不要交付沒檢查過的檔案。

## 中文字型（AgentHub）

reportlab 內建字型沒有中文，直接寫中文會變方塊。產中文 PDF 的第一選擇是走 docx 轉檔：

1. 用 `python-docx`（或 `docx` skill）產 `.docx`，中文字型寫 `Microsoft JhengHei`。
2. 轉成 PDF，輸出放工作目錄：`python ${CLAUDE_SKILL_DIR}/scripts/office/soffice.py --headless --convert-to pdf --outdir <工作目錄> file.docx`（不要直接呼叫 `soffice`，在沙盒裡會卡住）。LibreOffice 會用 fontconfig 把微軟正黑體對應到 Noto Sans CJK TC 並嵌進 PDF。
3. 用 `pdffonts output.pdf` 確認中文字型已嵌入（`emb` 欄是 yes）。

只有 docx 路徑不適合時（例如要精確座標繪製）才用 reportlab。沙盒的 Noto Sans CJK 是 CFF 輪廓，reportlab 的 `TTFont` 讀不了，所以改註冊 TrueType 的 AR PL UMing（套件 `fonts-arphic-uming`）：

```python
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

# uming.ttc 的子字型：0 簡體字形（CN）、1 香港（HK）、2 台灣（TW）；一律用 2
pdfmetrics.registerFont(TTFont("UMing", "/usr/share/fonts/truetype/arphic/uming.ttc", subfontIndex=2))
# Paragraph 樣式的 fontName 設 "UMing"；canvas 用 c.setFont("UMing", 12)
```

做完同樣用 `pdffonts output.pdf` 檢查已嵌入。UMing 沒有粗體，要強調就換字級或加底色，不要用 `<b>`。Word、PowerPoint 檔案裡寫的字型名稱是 `Microsoft JhengHei`，PDF 檔裡嵌的是 Noto Sans CJK（`pdffonts` 顯示的名稱會帶 `jp`，那是 Noto 各地區版本共用的字形表名稱，字形仍是台灣版）或 UMingTW，兩者不同是正常的。UMing 沒有登記給 fontconfig，`fc-list` 看不到它是正常的，照上面的路徑載入即可。

## Python Libraries

### pypdf - Basic Operations

#### Merge PDFs
```python
from pypdf import PdfWriter, PdfReader

writer = PdfWriter()
for pdf_file in ["doc1.pdf", "doc2.pdf", "doc3.pdf"]:
    reader = PdfReader(pdf_file)
    for page in reader.pages:
        writer.add_page(page)

with open("merged.pdf", "wb") as output:
    writer.write(output)
```

#### Split PDF
```python
reader = PdfReader("input.pdf")
for i, page in enumerate(reader.pages):
    writer = PdfWriter()
    writer.add_page(page)
    with open(f"page_{i+1}.pdf", "wb") as output:
        writer.write(output)
```

#### Extract Metadata
```python
reader = PdfReader("document.pdf")
meta = reader.metadata
print(f"Title: {meta.title}")
print(f"Author: {meta.author}")
print(f"Subject: {meta.subject}")
print(f"Creator: {meta.creator}")
```

#### Rotate Pages
```python
reader = PdfReader("input.pdf")
writer = PdfWriter()

page = reader.pages[0]
page.rotate(90)  # Rotate 90 degrees clockwise
writer.add_page(page)

with open("rotated.pdf", "wb") as output:
    writer.write(output)
```

### pdfplumber - Text and Table Extraction

#### Extract Text with Layout
```python
import pdfplumber

with pdfplumber.open("document.pdf") as pdf:
    for page in pdf.pages:
        text = page.extract_text()
        print(text)
```

#### Extract Tables
```python
with pdfplumber.open("document.pdf") as pdf:
    for i, page in enumerate(pdf.pages):
        tables = page.extract_tables()
        for j, table in enumerate(tables):
            print(f"Table {j+1} on page {i+1}:")
            for row in table:
                print(row)
```

#### Advanced Table Extraction
```python
import pandas as pd

with pdfplumber.open("document.pdf") as pdf:
    all_tables = []
    for page in pdf.pages:
        tables = page.extract_tables()
        for table in tables:
            if table:  # Check if table is not empty
                df = pd.DataFrame(table[1:], columns=table[0])
                all_tables.append(df)

# Combine all tables
if all_tables:
    combined_df = pd.concat(all_tables, ignore_index=True)
    combined_df.to_excel("extracted_tables.xlsx", index=False)
```

### reportlab - Create PDFs

#### Basic PDF Creation
```python
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas

c = canvas.Canvas("hello.pdf", pagesize=letter)
width, height = letter

# Add text
c.drawString(100, height - 100, "Hello World!")
c.drawString(100, height - 120, "This is a PDF created with reportlab")

# Add a line
c.line(100, height - 140, 400, height - 140)

# Save
c.save()
```

#### Create PDF with Multiple Pages
```python
from reportlab.lib.pagesizes import letter
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, PageBreak
from reportlab.lib.styles import getSampleStyleSheet

doc = SimpleDocTemplate("report.pdf", pagesize=letter)
styles = getSampleStyleSheet()
story = []

# Add content
title = Paragraph("Report Title", styles['Title'])
story.append(title)
story.append(Spacer(1, 12))

body = Paragraph("This is the body of the report. " * 20, styles['Normal'])
story.append(body)
story.append(PageBreak())

# Page 2
story.append(Paragraph("Page 2", styles['Heading1']))
story.append(Paragraph("Content for page 2", styles['Normal']))

# Build PDF
doc.build(story)
```

#### Subscripts and Superscripts

**IMPORTANT**: Never use Unicode subscript/superscript characters (₀₁₂₃₄₅₆₇₈₉, ⁰¹²³⁴⁵⁶⁷⁸⁹) in ReportLab PDFs. The built-in fonts do not include these glyphs, causing them to render as solid black boxes.

Instead, use ReportLab's XML markup tags in Paragraph objects:
```python
from reportlab.platypus import Paragraph
from reportlab.lib.styles import getSampleStyleSheet

styles = getSampleStyleSheet()

# Subscripts: use <sub> tag
chemical = Paragraph("H<sub>2</sub>O", styles['Normal'])

# Superscripts: use <super> tag
squared = Paragraph("x<super>2</super> + y<super>2</super>", styles['Normal'])
```

For canvas-drawn text (not Paragraph objects), manually adjust font the size and position rather than using Unicode subscripts/superscripts.

## Command-Line Tools

### pdftotext (poppler-utils)
```bash
# Extract text
pdftotext input.pdf output.txt

# Extract text preserving layout
pdftotext -layout input.pdf output.txt

# Extract specific pages
pdftotext -f 1 -l 5 input.pdf output.txt  # Pages 1-5
```

### qpdf
```bash
# Merge PDFs
qpdf --empty --pages file1.pdf file2.pdf -- merged.pdf

# Split pages
qpdf input.pdf --pages . 1-5 -- pages1-5.pdf
qpdf input.pdf --pages . 6-10 -- pages6-10.pdf

# Rotate pages
qpdf input.pdf output.pdf --rotate=+90:1  # Rotate page 1 by 90 degrees

# Remove password
qpdf --password=mypassword --decrypt encrypted.pdf decrypted.pdf
```

沙盒沒有 `pdftk`，合併、拆分、旋轉用上面的 `qpdf` 或 `pypdf`。

## Common Tasks

### Scanned PDFs (no OCR here)

沙盒沒有 OCR（沒裝 tesseract），掃描檔（每頁只是一張圖、抓不到文字）無法轉成文字。先用 `pdfplumber` 或 `pdftotext` 試著抽文字；抽不到就直接告訴使用者「這是掃描檔，這邊沒辦法辨識文字」，需要的話請他提供可複製文字的版本。不要硬編內容。

### Add Watermark
```python
from pypdf import PdfReader, PdfWriter

# Create watermark (or load existing)
watermark = PdfReader("watermark.pdf").pages[0]

# Apply to all pages
reader = PdfReader("document.pdf")
writer = PdfWriter()

for page in reader.pages:
    page.merge_page(watermark)
    writer.add_page(page)

with open("watermarked.pdf", "wb") as output:
    writer.write(output)
```

### Extract Images
```bash
# Using pdfimages (poppler-utils)
pdfimages -j input.pdf output_prefix

# This extracts all images as output_prefix-000.jpg, output_prefix-001.jpg, etc.
```

### Password Protection
```python
from pypdf import PdfReader, PdfWriter

reader = PdfReader("input.pdf")
writer = PdfWriter()

for page in reader.pages:
    writer.add_page(page)

# Add password
writer.encrypt("userpassword", "ownerpassword")

with open("encrypted.pdf", "wb") as output:
    writer.write(output)
```

## Quick Reference

| Task | Best Tool | Command/Code |
|------|-----------|--------------|
| Merge PDFs | pypdf | `writer.add_page(page)` |
| Split PDFs | pypdf | One page per file |
| Extract text | pdfplumber | `page.extract_text()` |
| Extract tables | pdfplumber | `page.extract_tables()` |
| Create PDFs | reportlab | Canvas or Platypus |
| Command line merge | qpdf | `qpdf --empty --pages ...` |
| OCR scanned PDFs | (not available) | No OCR in this sandbox |
| Fill PDF forms | pypdf (see FORMS.md) | See FORMS.md |

## Next Steps

- For advanced pypdfium2 usage, see REFERENCE.md
- For JavaScript libraries (pdf-lib; not preinstalled), see REFERENCE.md
- If you need to fill out a PDF form, follow the instructions in FORMS.md
- For troubleshooting guides, see REFERENCE.md
