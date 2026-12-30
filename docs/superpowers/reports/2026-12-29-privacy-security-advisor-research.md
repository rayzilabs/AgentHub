# 個資與資安合規顧問：調查報告（KAN-38 階段一）

> 調查日：2026-12-29。星數、最後更新日、授權是當天用 `gh api repos/<repo>` 查的；法規狀態是當天從全國法規資料庫「沿革」頁（法規整編資料截止日 115 年 12 月 24 日）與個資會籌備處網站抄的；MCP 是當天在本機實測的結果。條號在這份報告只做初步確認，寫進 `references/` 前，階段三會再用 taiwan-law 逐條核對。
>
> **這位顧問不上架**：做到內容完成、測試通過就停，不跑 `seed-business-agents.ts`、不在正式站驗收（見文末「尚未上架」）。

## 結論

- **法規狀態（最重要，全部 skill 都受影響）**
  - **個資法 114 年 11 月 11 日修正：仍未施行。** 全國法規資料庫標「部分或全部條文尚未生效，最後生效日期：未定」。個資會籌備處〈個人資料保護法修法問答集〉（115 年 11 月）Q1、Q2 說得很清楚：個資會要等**組織法完成立法**才能成立，新法施行日由行政院在組織法通過後另定；在那之前**一律適用現行條文**，各目的事業主管機關繼續監管。籌備處 115 年 1～3 月預告了施行細則修正與〈個人資料事故通知通報及應變辦法〉〈個人資料檔案安全維護管理辦法〉〈檢查非公務機關落實個人資料保護法情形作業辦法〉等草案，**都還是草案**。
  - **資通安全管理法 114 年 9 月 24 日全文修正：已自 114 年 12 月 1 日施行**（行政院院臺安字第 1141033966 號令）。主管機關改為數位發展部（資安署執行）。「特定非公務機關」的定義是：關鍵基礎設施提供者、公營事業、特定財團法人、受政府控制之事業團體機構（第 3 條第 6 款）。**一般中小企業不在其中**；中小企業會碰到資安法，幾乎都是因為當了政府機關或關鍵基礎設施業者的**委外廠商**——第 10 條要求委託方選任適當受託者、要求受託者建立資安管理機制或通過第三方驗證、簽書面契約。這正好就是單上「被客戶要求資安問卷的中小供應商」。
  - → 個資相關 skill 一律分「**現在就要做**」和「**修正施行後會多出來**」兩欄；資安法相關 skill 一律用修正後（現行）條文，並先判斷「你是不是特定非公務機關」。
- **沒有可以直接用的台灣個資／資安 skill。** GitHub 上台灣個資法、資安法的工具箱（`alfred-ij-tsai/tw-pdpa-gcbpr-toolkit`、`tw-cybersec-law-toolkit`）內容扎實但**沒有授權檔**，只能當「有哪些主題」的提示。做法和前幾位一樣：**流程骨架**拿 Apache-2.0／MIT 的 skill，**台灣內容**依官方出處重寫。
- **骨架（都可改作）**：
  - `anthropics/claude-for-legal` 的 `privacy-legal`（Apache-2.0）：`dsar-response`（當事人請求，含身分驗證、逐系統找資料、拒絕事由、回覆信）、`reg-gap-analysis`（法規 vs. 現況差距 → 改善計畫，正好拿來做「修法前後差距」）、`pia-generation`、`use-case-triage`、`cold-start-interview`。法務顧問的 `privacy-check` 已經用過其中三個。
  - `better-isms/grcskills`（MIT，★68）：中小企業用得到的幾個寫得很好——`customer-security-questionnaire-answers`（每個答案附證據來源與信心等級、**不把「打算做」寫成「已經做」、承諾的通報時數要對照實際能力**）、`first-gap-assessment`（依證據分五級、長前置期的項目排前面、**不得把標準原文抄進表格**）、`incident-severity-triage`（先記「知悉時間」、依影響分級、先保全證據再修復）、`incident-response-plan-drafting`。拿掉它們內建的第三方 ISMS Copilot 連線。
  - `goul4rt/lgpd-skills`（MIT，★416，巴西個資法）：`data-mapping`、`ropa`、`retention-erasure`、`incident-response`（附通知主管機關與通知當事人的範本）是很好的結構；法條全部換掉。
  - `mhfed/vn-law-check`（MIT，★553，越南網站法遵稽核）：網站稽核的流程最好——**先分級（靜態網站／輕度蒐集／電商／平台）再決定要查哪些**、每項 🔴🟡🟢⚪、罰則**只能從 references 的表格拿，表上沒有就寫「未查證」**、references 開頭標更新日、超過 3 個月要在報告開頭警告。這幾條原則直接沿用。
- **官方資料（台灣內容的主要出處）**：資安署〈**中小企業基本資安防護指引**〉（115 年 3 月，附 **16 項自檢表**，帳號管理／設備和資料管理／資安意識三面向）、個資會籌備處〈中小企業對客戶的個人資料保護手冊〉與〈修法問答集〉、全國法規資料庫的 **71 部行業別個資安全維護辦法**（taiwan-law 一次就列得出來）、TWCERT/CC 與資安署中小企業專線 0800-280-280、證交所〈上市上櫃公司資通安全管控指引〉（供應商被上市櫃客戶要求時的依據）。
- **MCP**：只需要沿用代管的 `taiwan-law`（本機實測：個資法、資安法條文、71 部安全維護辦法清單、個資外洩損害賠償判決都查得到）。`taiwan-holidays` 可選（當事人請求的 15／30 日期限末日遇假日）。**不需要新的代管 MCP**。
- **要你決定的最大一件事**：法務顧問的 `privacy-check` 和這位顧問重疊很多（告知聲明、委外、跨境、事故、安全維護辦法），而且它寫「員工個資請改問人資顧問」，和這張單的界線相反。見「四、要你決定的事」第 1 點。

## 一、候選比較

### Skill／agent 來源

| 來源 | ★ | 最後更新 | 授權 | 內容深度 | 台灣適用性 | 怎麼用 |
|---|---|---|---|---|---|---|
| [anthropics/claude-for-legal](https://github.com/anthropics/claude-for-legal) `privacy-legal/skills/`：dsar-response（288 行）、reg-gap-analysis（184）、pia-generation（282）、use-case-triage（295）、dpa-review（245）、policy-monitor（358）、cold-start-interview（498） | 10,360 | 2026-12-28 | Apache-2.0 | **深**：流程、升級條件、回覆信範本、「不替使用者寄出」、引用分級（settled／verify／verify-pinpoint） | 低：GDPR、CCPA、美國州法；matter workspace、連接器 | 留流程與輸出格式：DSAR 的「分類請求 → 驗證身分 → 逐系統找 → 拒絕事由 → 草擬回覆」、差距分析的「是否適用 → 拆成義務 → 逐項比對 → 改善計畫」。法條全換台灣；設定改讀專案記憶 |
| [anthropics/knowledge-work-plugins](https://github.com/anthropics/knowledge-work-plugins) `engineering/incident-response`（158 行）、`operations/vendor-review`（104）、`risk-assessment`、`compliance-tracking`、`legal/compliance-check` | 38,760 | 2026-12-18 | Apache-2.0 | 中 | 中：事件應變流程通用；合規追蹤偏大公司 | 事件應變的時間軸與事後檢討格式；委外審查的問題清單 |
| [better-isms/grcskills](https://github.com/better-isms/grcskills)（69 個 SKILL.md，作者 tristan-roth）：customer-security-questionnaire-answers、first-gap-assessment、incident-severity-triage、incident-response-plan-drafting、data-subject-request-procedure、dpia-screening | 68 | 2026-12-02 | MIT | **中到深**，每個 70～90 行，規則明確（MUST／NEVER）、有「沒查到的」段落 | 中：框架是 ISO 27001／SOC 2／GDPR／NIS2；**內含第三方 ISMS Copilot 連線**（帳號制） | 問卷、差距評估、事件分級、應變計畫四個的流程與原則直接沿用；拿掉 ISMS Copilot；SEV 分級改成中小企業版；通報時鐘改成台灣（行業辦法 72 小時、資安法、個資法第 12 條） |
| [goul4rt/lgpd-skills](https://github.com/goul4rt/lgpd-skills) 23 個 skill：data-mapping、ropa、retention-erasure、incident-response（附 ANPD／當事人通知範本）、privacy-policy、vendor-audit、dsar | 416 | 2026-12-28 | MIT | 中到深 | 低：巴西 LGPD、ANPD | 個資盤點表欄位、保存期限與刪除流程、事故通知信的段落結構；法條全換 |
| [mhfed/vn-law-check](https://github.com/mhfed/vn-law-check)：SKILL.md＋12 份 references（triage、個資、電商、資安、罰則表、隱私權政策產生）＋`sources/verification-2026-11-21.md` | 553 | 2026-12-25 | MIT | **深**：稽核分級、證據為本、罰則只能查表 | 低：越南法 | 網站／電商隱私稽核的流程與原則（見「結論」）；報告格式；「references 標日期、過期警告」 |
| [Sushegaad/Claude-Skills-Governance-Risk-and-Compliance](https://github.com/Sushegaad/Claude-Skills-Governance-Risk-and-Compliance) `ISO 27001 - Claude Skill/iso27001.skill` 等 37 個框架 | 1,236 | 2026-12-22 | MIT | 中：每個框架一包 | 低：框架通用，但是大公司視角 | ISO 27001 的條文架構（第 4～10 章、附錄 A 四大類 93 項）只參考編排；**標準原文不抄**（ISO 有著作權） |
| [BagelHole/DevOps-Security-Agent-Skills](https://github.com/BagelHole/DevOps-Security-Agent-Skills) `compliance/frameworks/iso27001-compliance`、`governance/asset-inventory`、`access-review`、`continuity/incident-management` | 1,324 | 2026-05-22 | MIT | 中：偏工程（雲端稽核紀錄、IaC） | 低 | 資產盤點與權限檢視的欄位；工程部分不用 |
| [kgelster/ecom-cookie-audit](https://github.com/kgelster/ecom-cookie-audit) `cookie-audit` | 3 | 2026-10-18 | MIT | 中：拒絕後還在送的追蹤碼 | 低：GDPR 同意制 | 只參考「列出網站上的追蹤碼（GA、Meta Pixel、LINE Tag）」的檢查清單；**台灣沒有 cookie 專法**，判斷依個資法 |
| [waldo-van-der-code/deutsches-recht-mit-claude](https://github.com/waldo-van-der-code/deutsches-recht-mit-claude) `shop-check`、`gdpr-dsgvo`（data-flow） | 47 | 2026-11-10 | MIT | 中 | 低：德國法 | 網店檢查的資料流盤點表參考 |
| [google/vsaq](https://github.com/google/vsaq) 供應商資安問卷題庫 | 854 | 2021-01-11 | Apache-2.0 | 中：題目分類完整 | 中：題目通用 | 只參考題目分類（存取控制、加密、事件、實體、人員、委外），寫進問卷 skill 的「常見題型」 |
| [danyuchn/pii-guard](https://github.com/danyuchn/pii-guard) `pii-safe-documents` | 274 | 2026-12-22 | MIT | 深 | **高**：繁中、台灣身分證、電話、地址規則 | **不採用為工具**：要本機 Ollama＋Presidio＋CKIP，沙盒跑不動。只借「主 agent 不讀原始個資檔」的原則，寫進 system prompt 的「不要蒐集真實個資」 |

### MCP（實測）

實測方法：本機啟動，送 `initialize`、`tools/list`，再實際呼叫工具。

| MCP | ★／授權 | 執行方式 | 實測結果 | 建議 |
|---|---|---|---|---|
| `taiwan-law`（我們代管，KAN-14 套件） | — | 代管 | 用套件內的 `server.js` 在本機起（略過平台通行證），14 個工具。`search_taiwan_laws` 個資法 → pcode I0050021，條文是**修正後版本**（第 1-1 條「主管機關為個人資料保護委員會」已顯示）——所以 skill 要提醒「資料庫顯示的是尚未施行的新條文」；資安法 → A0030297，第 3 條為 114 年修正後定義。`search_taiwan_regulations`（參數是 `keyword`）「個人資料檔案安全維護」→ **71 部**行業辦法（人力仲介、工程技術顧問、中藥批發零售、交友服務業…）；「資通安全」→ 各部會所管特定非公務機關資通安全管理作業辦法。`search_taiwan_judgments`（參數是 `query`）「個人資料保護法 外洩 損害賠償」→ 10 筆，含最高法院 115 年度台上字第 928 號民事裁定。`get_taiwan_law_versions`（參數 `law`）可用。**注意**：「資通安全事件通報及應變辦法」名稱查 0 筆（資料快照 2026-10-30），階段三要再確認修法後的子法名稱 | **沿用**（必要） |
| `taiwan-holidays`（我們代管，KAN-15 套件） | — | 代管 | 4 個工具（`count_workdays`、`add_workdays`、`next_makeup_workday`、`optimize_leave`），有 2027 年資料。本機用 tsx 載入時 90 秒沒有輸出（這台電腦可用記憶體約 2 GB），**這次沒有重測成功**；它已在人資、會計、補助三位顧問的正式站驗收過 | **可選**：當事人請求 15／30 日期限的末日遇假日順延（民法第 122 條）。72 小時通報是連續時數，不看假日 |
| [Sushegaad/MCP-Server-for-ISO27001](https://github.com/Sushegaad/MCP-Server-for-ISO27001)（`iso27001-mcp` 2.0.0） | 41／MIT | stdio（npx） | 要先設 `DB_ENCRYPTION_KEY`、`HMAC_SECRET` 才能啟動（用本機隨機值測），會在工作目錄建 SQLite 資料庫並灌入 93 項 2022 版控制、114 項 2013 版控制；`tools/list` 56 個工具；呼叫 `list_controls` 回 `AUTH_MISSING`，**工具還要另一把 `MCP_API_KEY`** | **不採用**：它是「每家公司一份」的有狀態 ISMS 資料庫，代管時同一版本的機器由所有租用者共用，各公司的風險登錄會混在一起；還要管三把金鑰。中小企業也用不到 93 項的完整 ISMS |
| ISMS Copilot MCP（grcskills 內建） | 商業服務 | 遠端，帳號制 | 未測 | **不採用**：第三方服務、要帳號，違反資料來源原則 |

### 官方網站（`references/` 的出處）

法令與公文依著作權法第 9 條不受著作權保護；政府網站的其他內容依《政府資料開放授權條款》使用，要註明出處。ISO/IEC 27001 是有著作權的標準，**只引用條號與自己寫的說明，不抄原文**。

| 主題 | 出處 | 重點（階段三逐條再核對） |
|---|---|---|
| 個資法現行與修正條文 | 全國法規資料庫 [I0050021](https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=I0050021)、[沿革](https://law.moj.gov.tw/LawClass/LawHistory.aspx?pcode=I0050021)、現行版（112/5/31）[舊法規](https://law.moj.gov.tw/LawClass/LawOldVer.aspx?pcode=I0050021&lnndate=20230531&lser=001) | 114/11/11 修正第 1-1、12、18、21、22～26、41、47～49、52、53、55 條，增訂第 1-2、20-1、21-1～21-5、51-1、53-1 條，刪除第 27 條；**施行日由行政院定，截至 115/12/24 未定** |
| 修法進度與子法草案 | 個資會籌備處 [pdpc.gov.tw](https://www.pdpc.gov.tw/) 最新消息；〈個人資料保護法修法問答集〉（115 年 11 月）；〈部分條文修正對照表〉 | 個資會組織法未完成立法；過渡期 6 年內部分行業仍由原主管機關監管（第 51-1 條）；原有各業安全維護辦法繼續有效（問答 Q17）；違反「通知」先限期改正、違反「通報／應變／紀錄」直接處 2～20 萬元（問答 Q5）；非公務機關**不強制**設個資長（問答 Q6）；115/1/22 預告〈個人資料事故通知通報及應變辦法〉〈個人資料檔案安全維護管理辦法〉草案 |
| 中小企業個資實務 | 個資會籌備處〈中小企業對客戶的個人資料保護手冊〉（114/1/9，[PDF](https://ws.pdpc.gov.tw/FS01/FilePath/3/relfile/30/878/29d3dec0-382a-4232-a528-6e9e76d035c1.pdf)，60 MB 掃描檔、抽不出文字，階段三人工讀） | 客戶資料的日常做法 |
| 行業別安全維護辦法 | 全國法規資料庫（taiwan-law `search_taiwan_regulations` 關鍵字「個人資料檔案安全維護」71 部）；法務顧問已整理的〈數位經濟相關產業〉（K0010162）、〈零售業〉（J0080062） | 很多辦法有**知悉或發現後 72 小時內通報**主管機關（現在就有效）；零售業辦法適用資本額 1,000 萬元以上，且有招募會員或可取得交易對象個資者（或經濟部指定者） |
| 特定目的與個資類別 | 法務部〈個人資料保護法之特定目的及個人資料之類別〉 | 盤點表的特定目的代號（例如 040 行銷、069 契約、090 消費者客戶管理、002 人事管理） |
| 資安法 | 全國法規資料庫 [A0030297](https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=A0030297) 與授權子法 | 114/12/1 施行；特定非公務機關定義（第 3 條第 6～10 款）；委外（第 10 條）；特定非公務機關的維護計畫（關鍵基礎設施提供者第 20 條、其他第 21 條）、資安長、通報（第 23、24 條）；施行細則 115/1/5 全文修正（[ICSDA 整理](https://icsda.org.tw/)，階段三以全國法規為準） |
| 中小企業資安基本盤 | 資安署〈中小企業基本資安防護指引〉（115 年 3 月，[PDF](https://www-api.moda.gov.tw/File/Get/acs/zh-tw/1rpP5Mb1iyZwZUF)，11 頁） | 三面向：帳號管理（密碼至少 15 碼、2FA、最小權限、一人一帳號、離職當天停用）、設備和資料管理（自動更新、防毒、**3-2-1 備份且至少 1 份離線**、IoT 改預設密碼、報廢前重置、資產盤點）、資安意識（釣魚、詐騙、通報觀念）；附件一 16 項自檢表、附件二資源區；中小企業資安專線 0800-280-280 |
| 資安事件求助 | [TWCERT/CC](https://www.twcert.org.tw/)、資安署 [moda.gov.tw/ACS](https://moda.gov.tw/ACS/)、165 反詐騙、刑事警察局 | 一般企業不是資安法通報義務人，但可以向 TWCERT/CC 通報與求助；勒索、詐騙要報案 |
| 供應商資安要求 | 證交所〈[上市上櫃公司資通安全管控指引](https://dsp.twse.com.tw/public/static/downloads/listedCompany/上市上櫃公司資通安全管控指引_20241105151007.docx)〉（2026 年再修，強化軟體供應鏈與委外） | 上市櫃客戶會依此要求供應商；階段三下載最新版核對 |
| 個資驗證 | [TPIPAS](https://www.tpipas.org.tw/) 臺灣個人資料保護與管理制度（dp.mark）、APEC CBPR | 什麼情況值得做驗證；不推銷特定顧問公司 |

## 二、排除名單

| 來源 | 原因 |
|---|---|
| alfred-ij-tsai/tw-pdpa-gcbpr-toolkit（★6）、alfred-ij-tsai/tw-cybersec-law-toolkit（53 KB 的資安法 skill，對照 ISO 27001:2022） | 沒有授權檔。內容很貼近，但只能當「有哪些主題」的提示，不能引用 |
| powerkaifu/multi-agent-pdpa-screener（台灣隱私告知篩檢） | 沒有授權檔 |
| lyrasoft/privacy-policy-template（★265，中英文隱私權政策範本） | 沒有授權檔 |
| cmcmsec/dpia（★87） | 沒有授權檔；內容是中國個資法 |
| eapdb/pim（記帳士個資盤點資料庫） | GPL-3.0 |
| Agile-V/agile_v_skills、ericiussecurity/Vendor_Security | CC BY-SA 4.0，要用相同授權釋出，不收 |
| drbarnard/skills（隱私權政策產生） | Unlicense，不在可收的授權清單裡；內容是美國消費者 |
| youdianzhineng-ailaw/privacy-policy-self-service-generator-mvp、FuzulsFriend/compliance-auditor | 授權標「other」，非標準授權 |
| Sushegaad/MCP-Server-for-ISO27001 | 實測可跑，但有狀態、要三把金鑰、租用者資料會混在一起（見上表） |
| ISMS Copilot MCP | 第三方帳號制服務 |
| alokemajumder/Wazuh-MCP-Server | 要自建 SIEM，不是中小企業顧問的場景 |
| danyuchn/pii-guard、dean9703111/data-deidentification、lawchat-oss/taiwan-legal-deid | MIT 但都是本機去識別化工具，要 Ollama 或瀏覽器，不適合放進沙盒；只借原則 |
| knowledge-work-plugins `operations/compliance-tracking`、grcskills 的 SOC 2、NIS2、DORA、AI Act 系列 | 大公司或外國法規專屬 |

## 三、推薦清單

**共通做法**：

- 每個 skill 開頭先 `memory_read` 專案記憶 `privacy-playbook`（行業、保有哪些個資、系統與委外清單、有沒有網站電商、是不是政府或上市櫃的供應商、已有哪些驗證），沒有就先問 2～3 個關鍵問題。
- 個資相關結論分兩欄：**現在就要做**（112/5/31 現行條文＋行業辦法）／**修正施行後會多出來**（114/11/11 修正條文與個資會草案）。回答前用 taiwan-law 查個資法第 56 條沿革，確認施行日有沒有公告。
- **只做差距檢查與建議，不出具「合規」結論**；輸出一律寫「目前看到的落差」與「沒有檢查的部分」。
- **不處理真實個資**：範例一律虛構；使用者貼上含真實個資的文件（例如當事人的請求信）時，先請他遮蔽姓名、電話、身分證字號，回覆範本用「○○○」占位。
- 罰則、期限、門檻**只能從 `references/` 的表格拿**（附條號、出處、資料截至），表上沒有就說「未查證，請用 taiwan-law 查」。
- 轉介：一般合約條款、勞動與薪資 → 法務、人資；查交易對象 → 交易對象查核顧問（同一套「公開資料才可用、不對自然人做身家調查」的原則）。

### Skill（建議 8 個，另 1 個可選）

| # | skill | 什麼情況用 | 合併哪些來源 | 台灣化要做什麼 |
|---|---|---|---|---|
| 1 | `privacy-setup` 公司個資與資安設定訪談 | 第一次使用，或行業、系統、委外、網站有變 | privacy-legal `cold-start-interview`；grcmana `company-context` 的欄位；人資 `hr-setup`、會計 `accounting-setup` 的寫法 | 只問中小企業答得出來的：行業（決定適用哪一部安全維護辦法）、資本額與有沒有會員（零售業辦法 1,000 萬門檻）、保有哪些個資（客戶、會員、員工、求職者、病歷或健康等特種個資、未成年人）、用哪些系統與雲端（POS、電商平台、LINE 官方帳號、Google 表單、會計軟體）、委外給誰（物流、客服、行銷、記帳、IT 維護）、有沒有網站與 App、**是不是政府機關、關鍵基礎設施或上市櫃公司的供應商**、已有 ISO 27001／TPIPAS 嗎、誰負責個資與資安。寫進 project 記憶 `privacy-playbook` |
| 2 | `data-inventory` 個資盤點、保存期限與刪除 | 「我們到底有哪些個資」「要不要建個資清冊」「這份資料可以留多久、什麼時候要刪」「員工、求職者、客戶的資料要怎麼管」 | privacy-legal `pia-generation`（精簡）；lgpd `data-mapping`、`ropa`、`retention-erasure`；grcskills `dpia-screening` | 盤點表欄位：個資類別、**特定目的代號**（法務部公告）、蒐集依據（第 19 條第 1 項各款）、來源、存放位置、誰能存取、委外對象、國際傳輸、保存期限與依據、刪除方式。特種個資（第 6 條）優先標紅；目的消失或期限屆滿應主動刪除（第 11 條第 3 項）；保存期限要對照其他法律（商業會計法、勞基法第 7 條工資清冊、稅捐稽徵法）。**員工與求職者**：招募只收必要的、未錄取者資料處理、監視器與電子郵件監看要事先告知（薪資計算仍歸人資）。用 `deliver_file` 交付盤點表（CSV／Excel） |
| 3 | `security-plan` 個資安全維護計畫與行業辦法 | 「我們這行有沒有個資安全維護辦法」「主管機關要來檢查」「要寫安全維護計畫」「新法施行後要準備什麼」 | privacy-legal `reg-gap-analysis`；grcskills `first-gap-assessment`；法務 `privacy-check/references/security-rules.md` 的整理（本顧問自己寫一份更完整的） | 用 `taiwan_law__search_taiwan_regulations` 找所屬行業辦法（71 部）並讀全文；對照施行細則第 12 條的 11 項措施產出差距表；計畫草稿逐項寫「誰、做什麼、多久一次、留什麼紀錄」；**修正後第 20-1 條與個資會〈個人資料檔案安全維護管理辦法〉草案**列在「修正施行後」欄。委外監督（第 4 條、施行細則第 8 條六事項）與國際傳輸（第 21 條）的檢查表放這裡的 `references/` |
| 4 | `website-privacy` 網站、電商與 App 的隱私權政策、蒐集告知與 cookie | 要寫或檢查隱私權政策、會員註冊或結帳頁的告知與同意、網站裝了 GA／Meta Pixel／LINE Tag、電商平台開店 | vn-law-check 的分級稽核流程與報告格式；ecom-cookie-audit 的追蹤碼清單；lgpd `privacy-policy` 範本結構；waldo `shop-check` 的資料流 | 先分級：純介紹網站／有表單／電商／會員平台，再決定查哪些。依第 8 條六項告知事項、第 19、20 條（行銷要能拒絕、首次行銷提供拒絕方式）檢查；**台灣沒有 cookie 專法**，追蹤碼能識別個人時依個資法告知，不照抄歐盟的 cookie 橫幅；兒少個資提醒。可以用 bash 的 curl 讀使用者給的**公開頁面** HTML 找表單與追蹤碼，讀不到就請使用者貼原始碼。產出可貼上的隱私權政策（範本放 `references/`） |
| 5 | `data-subject-requests` 當事人請求查詢、更正、刪除、停止行銷 | 客戶或前員工來信要看自己的資料、要求刪除、要求停止寄廣告 | privacy-legal `dsar-response`；grcskills `data-subject-request-procedure`；lgpd `dsar` | 第 3 條五項權利不得預先拋棄；第 10、11 條與拒絕事由；**第 13 條期限**（查詢閱覽複製 15 日、更正刪除停止 30 日，各得延長一次並書面通知，階段三核對）；第 14 條可酌收必要成本費用；身分驗證依風險調整；第 20 條第 2 項拒絕行銷要立即停止。產出受理通知、延長通知、准駁回覆信範本（用 ○○○ 占位）。期限末日遇假日可用 `taiwan_holidays__`（若掛） |
| 6 | `incident-response` 個資外洩與資安事件第一步 | 「客戶資料外洩了」「中勒索病毒」「員工把名單寄錯人」「被駭了要通報誰」；也用來**事先**寫一頁應變計畫 | grcskills `incident-severity-triage`、`incident-response-plan-drafting`；knowledge-work `engineering/incident-response`；lgpd `incident-response` 的通知範本 | **先記知悉時間**、依影響分級、先保全證據（不要急著重灌）；通報時鐘逐項列：行業辦法 72 小時（現行有效）、個資法第 12 條通知當事人（現行）／通報主管機關（修正後）、資安法第 24 條（只適用特定非公務機關）、合約約定的通知期限、保險；求助管道（TWCERT/CC、0800-280-280、165、報案）；通知當事人信與通報內容範本；外洩人數多或已有客訴 → 建議找律師（第 29 條賠償、第 34 條團體訴訟） |
| 7 | `security-baseline` 資安基本盤點與 ISO 27001 初評 | 「公司資安要從哪裡開始」「幫我做資安健檢」「要不要做 ISO 27001」 | 資安署〈中小企業基本資安防護指引〉16 項自檢表（主骨架）；grcskills `first-gap-assessment` 的證據分級；Sushegaad／BagelHole 的 ISO 27001 編排與資產盤點欄位 | 先跑 16 項自檢、依證據標「有紀錄／有做沒紀錄／部分／沒做」，排出 30 天與 90 天改善清單（先做 2FA、離職停權、離線備份這類成本低的）；ISO 27001 只做「距離驗證有多遠」的初評：條號＋自己寫的白話說明，**不抄標準原文**；誰需要驗證（客戶要求、標案、上市櫃供應鏈）與 TPIPAS 的差別。資安署專線、中小企業網路大學校等免費資源 |
| 8 | `security-questionnaire` 客戶資安問卷與資安法適用判斷 | 客戶寄來供應商資安問卷或稽核表、「我們要不要適用資安法」「政府或上市櫃客戶要求我們簽資安條款」 | grcskills `customer-security-questionnaire-answers`；google/vsaq 的題目分類；knowledge-work `operations/vendor-review` | 先判斷：自己是不是特定非公務機關（多半不是）→ 是哪一類客戶的委外廠商（政府機關、關鍵基礎設施、上市櫃）→ 客戶依什麼要求你（資安法第 10 條、各部會作業辦法、證交所管控指引）。每個答案附公司自己的證據與信心等級，**沒證據就留白給負責人**、不把「打算做」寫成「已經做」；通報時數、滲透測試頻率、資料不出境這類承諾要對照實際做得到的；不揭露內部主機名稱、IP、版本。產出答案表與待確認清單 |
| 9 | `employee-privacy` 員工與求職者個資（可選） | 招募表單要收什麼、能不能做背景調查、裝監視器、看員工信箱或電腦、離職員工資料留多久 | lgpd 相關段落；人資 `hiring` 的界線 | 不做的話，這些併進 `data-inventory` 的「員工與求職者」一段。做的話要和人資顧問的 `hiring` 分清楚：人資管「流程與勞動法」，本顧問管「個資怎麼蒐集、告知、保存、刪除」 |

**取捨建議**：我傾向做 8 個、不做第 9 個（內容併進 `data-inventory`）。理由：中小企業最常問的是「網站與會員資料怎麼告知」「出事了怎麼辦」「客戶寄資安問卷來了」「資安從哪開始」，前 8 個都涵蓋；員工個資的問題量不大，獨立成 skill 反而讓主管多一個容易選錯的選項。「什麼時候一定要找律師或資安公司」不做成獨立 skill，寫進 system prompt 和每個 skill 的結尾。

### MCP

| name | 做法 | 說明 |
|---|---|---|
| `taiwan-law` | `{ "name": "taiwan-law", "transport": "remote", "hosted": true }`，共用 KAN-14 套件 | **必要**。個資法（含沿革，判斷施行狀態）、施行細則、71 部行業辦法、資安法與子法、外洩賠償判決 |
| `taiwan-holidays` | `{ "name": "taiwan-holidays", "transport": "remote", "hosted": true }`，共用 KAN-15 套件 | **可選**。只有當事人請求期限用得到；不掛的話，`data-subject-requests` 寫明「末日遇假日順延到下一個上班日（民法第 122 條）」，請使用者自己看行事曆 |

**名額**：每位創作者 20 台（`docs/creator/hosted-mcp.md`）。只掛 taiwan-law → +1 台；加 holidays → +2 台。這張單不上架，**上架前不佔名額**。

### 資料來源與更新方式

依使用者定的原則：(a) 我們 repo 或我們代管的 MCP，並寫明怎麼更新；(b) 政府機關官方 API 或網站。

| 資料 | 放在哪 | 符合 | 誰更新、多久一次、從哪取得 |
|---|---|---|---|
| 個資法修法狀態、現行與修正對照、罰則表 | skill 的 `references/`（每份標「資料截至」） | (a) | 我們更新。**行政院公告施行日或個資會組織法通過時**要整份改；平常每季看一次個資會籌備處最新消息與全國法規沿革 |
| 行業別安全維護辦法 | 代管 `taiwan-law` 即時查；常見幾部的重點摘要放 `references/` | (a)＋(b) | 條文沿用 KAN-14 每月重建；摘要隨法規修正更新 |
| 資安法與子法、特定非公務機關判斷 | `references/`＋`taiwan-law` | (a)＋(b) | 子法 115 年仍陸續修正，每季核對 |
| 中小企業資安自檢表 | `security-baseline/references/`（改寫自資安署指引，註明出處與 115 年 3 月版） | (b) | 資安署改版時更新 |
| 隱私權政策、告知、當事人請求回覆信、事故通知信、應變計畫範本 | 各 skill 的 `references/`（範本不含數字，標為不需日期） | (a) | 我們維護 |
| 證交所供應商資安要求 | `security-questionnaire/references/` 摘要＋官方下載網址 | (b) | 證交所改版時更新 |

### system prompt 參考

- 角色：「在台灣做了十五年個資保護與資安顧問，協助過上百家中小企業建立個資盤點與安全維護計畫、處理個資外洩與勒索事件、回覆上市櫃與政府客戶的資安稽核；熟悉個資法、資安法、行業別安全維護辦法與 ISO 27001、TPIPAS」。
- 工作方法：讀 `privacy-playbook` → 釐清（哪種資料、誰的、在哪、發生了什麼）→ 挑 skill → 輸出（落差、要做的事、沒檢查的部分、什麼時候找律師或資安公司）。
- 原則：只做差距檢查與建議，**不說「已合規」**；現行／修正施行後分開；條號、罰則、期限附出處與資料日期，沒有就說不確定；**不處理真實個資**（請使用者遮蔽，範例用虛構資料）；資安事件先保全證據；一般合約交法務、勞動與薪資交人資、查交易對象交查核顧問。
- 聲明句和其他顧問一致：「以下為一般性分析，不構成正式法律、財務或授信意見」；`description` 結尾「（示範內容，正式版本將由執業專業人士提供）」。

### 測試（階段三）

照 `apps/web/test/business-agents.test.ts` 的寫法加一筆 `privacy-security`：skill 清單、`mcp_servers`、`toolNames`（例如 `taiwan_law__search_taiwan_laws`、`taiwan_law__search_taiwan_regulations`）、`playbook: 'privacy-playbook'`、`descriptionPattern: /時用|用：/`、NOTICE 的來源與授權；`bannedPattern` 擋外國制度殘留（例如 `ANPD|LGPD|DPO|CNIL|HIPAA|NIS ?2|DORA|SOC ?2|ICO\b`）；GDPR／CCPA 只允許出現在「不要套用外國法」的說明裡（`allowedTerms`）。

## 四、要你決定的事

1. **和法務顧問 `privacy-check` 的重疊**（最重要）。法務的 `privacy-check` 已經涵蓋告知聲明、委外、跨境、事故、行業辦法，而且寫「員工個資請改問人資顧問」，和這張單的界線（員工個資歸本顧問）相反。兩位一起租進同一個專案時，主管可能派錯人。
   - **A**：這張單不動法務；兩位的 description 寫清楚分工（法務：合約裡的個資條款、行銷活動整體法律風險；本顧問：個資與資安的制度、盤點、網站、事故、問卷），重疊先留著。
   - **B**：這張單一併把法務的 `privacy-check` 縮成「合約與行銷活動中的個資條款＋轉介個資顧問」、改掉員工個資那句。但法務已上架，改了不重新上架就不會生效，而這張單規定不上架。
   - **C**：這張單不動法務；在你另開的「上架個資顧問」那張單裡，**同時**調整法務的 `privacy-check`（兩位要一起出現在市集時才需要分工）。
   - 我建議 **C**：這張單範圍乾淨（只新增一位顧問），而且分工要等兩位同時上市集才有意義，到時一起改、一起驗收路由。
2. **Skill 清單**：8 個核心＋1 個可選（`employee-privacy`）。我建議做 8 個，員工個資併進 `data-inventory`。
3. **MCP**：只掛 `taiwan-law`，或再加 `taiwan-holidays`。我建議**只掛 taiwan-law**（省一台，期限末日規則寫進 references）。
4. **網站檢查要不要讓顧問自己抓網頁**：`website-privacy` 用 bash 的 curl 讀使用者提供的**公開網址** HTML 找表單和追蹤碼（只讀、不登入、不爬整站）。這不是拿來當資料來源，是看使用者自己的網站。抓不到（例如 JavaScript 動態載入）就請使用者貼原始碼。我建議**可以**；如果你偏好保守，改成一律請使用者貼原始碼或截圖。

## 五、使用者決定（2026-12-29，由主工作區協調者轉達）

1. 與法務 `privacy-check` 的重疊選 **C**：這張單不動法務；上架個資顧問時一併調整（要改的地方見下）。
2. 做 **8 個** skill；`employee-privacy` 不做，員工與求職者併進 `data-inventory`。
3. MCP **只掛 taiwan-law**，不掛 taiwan-holidays（代管名額快滿）；期限末日遇假日寫成民法第 122 條，請使用者自己看行事曆。
4. `website-privacy` **可以**用 curl 讀使用者提供的公開網址：只讀單頁（必要時加使用者指定的一兩頁）、不登入、不送表單、不爬整站；讀不到就請使用者貼原始碼。

### 上架時法務 `privacy-check` 要調整的地方

- description 最後一句「員工個資請改問人資顧問」改成「員工與求職者的個資、個資盤點、安全維護計畫、網站隱私檢查、當事人請求、事故處理請改問個資與資安合規顧問」。
- 範圍縮成「合約與行銷活動中的個資條款」（委外合約的個資條款、抽獎與行銷活動的告知），其餘轉介個資顧問；`references/amendment-2025.md` 的資料日期（2026-11-12）與本顧問的 `security-plan/references/amendment-status.md` 合併維護，避免兩份不一致。
- 上架後驗收一次「兩位一起租用時主管怎麼派工」。

## 六、實作結果（階段三）

- 顧問資料夾：`apps/web/demo/business-agents/privacy-security/`（`agent.json`、`NOTICE.md`、8 個 skill、11 份 references）。
- 法條在 2026-12-29 用 taiwan-law 逐條核對：個資法第 3、6、8、10～14、19～21、28、29、34、41、47、48、51-1、56 條；施行細則第 8、12 條；資通安全管理法第 3、10、17、21～25 條；資通安全事件通報應變及演練辦法第 2～6、11～14 條；數位經濟相關產業與零售業個資安全維護辦法的適用範圍與事故條文；商業會計法第 38 條；勞動基準法第 7、23 條；民法第 122 條；就業服務法第 5 條與施行細則第 1-1 條。特定目的代號取自個資會籌備處主管法規共用系統（101/10/1 版）。
- 階段一查不到的「資通安全事件通報及應變辦法」，修法後名稱是〈資通安全事件通報應變及演練辦法〉（A0030305），特定非公務機關知悉後 1 小時內通報（第 11 條）。
- 沒寫進內容的：資安署中小企業專線號碼只在新聞報導看到，官方指引沒有列，所以不放；證交所〈上市上櫃公司資通安全管控指引〉沒有逐條核對最新版，內容只附下載網址並請使用者核對客戶給的版本；關鍵基礎設施的領域清單沒有在官方公告核對，只寫「行政院公告的領域中經指定並核定的業者」。
- 代管機器：沿用既有的 `taiwan-law`，上架時 +1 台；這張單不上架，**目前 0 台**。

## 尚未上架

這位顧問依單上規定**不上架**：內容與測試留在工作區分支，不執行 `apps/web/scripts/seed-business-agents.ts`、不寫正式站 `agent_templates`、不在正式站建專案或帳號；push 到 `main` 前先問使用者。

日後要上架時要做的事：

1. 依「四、第 1 點」的決定，同時調整法務顧問 `privacy-check` 的範圍與 description。
2. 上架前用 taiwan-law 再查一次個資法第 56 條沿革：如果行政院已公告施行日，`references/` 的「現行／修正後」兩欄要整份改寫。
3. 跑 `seed-business-agents.ts` 上架（會部署代管 MCP，佔名額）。
4. 正式站至少 3 個情境驗收，建議：①電商會員註冊頁的隱私權政策與告知檢查（`website-privacy`）②「客戶資料外洩了」的第一步（`incident-response`，確認有分現行／修正後、有 72 小時行業辦法）③上市櫃客戶寄來資安問卷（`security-questionnaire`，確認先判斷不是特定非公務機關、沒證據的答案留白）。另外測一次和法務、人資一起租用時主管的派工。
