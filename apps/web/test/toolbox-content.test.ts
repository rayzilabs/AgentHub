import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { packToolboxSkill, TOOLBOX_ROOT } from '@/lib/toolbox'

const TOOLBOX = path.resolve(__dirname, '../../../toolbox')
const read = (...p: string[]) => readFileSync(path.join(TOOLBOX, ...p), 'utf8')

type Entry = { name: string; title: string; summary: string }
const manifest = JSON.parse(read('toolbox.json')) as Entry[]

const TRIGGER: Record<string, string> = { docx: 'Word', pdf: 'PDF', pptx: '簡報', xlsx: '試算表' }

describe('toolbox.json', () => {
  it('正好四個，順序與標題固定', () => {
    expect(manifest.map((m) => m.name)).toEqual(['docx', 'pdf', 'pptx', 'xlsx'])
    expect(manifest.map((m) => m.title)).toEqual(['Word 文件', 'PDF', 'PowerPoint 簡報', 'Excel 試算表'])
    for (const m of manifest) expect(m.summary.length).toBeGreaterThan(0)
  })
})

describe.each(['docx', 'pdf', 'pptx', 'xlsx'])('toolbox/%s', (name) => {
  const skill = () => read(name, 'SKILL.md')

  it('有 LICENSE.txt（Apache）與 SKILL.md，frontmatter name 等於資料夾名', () => {
    expect(existsSync(path.join(TOOLBOX, name))).toBe(true)
    expect(read(name, 'LICENSE.txt')).toContain('Apache License')
    const fm = skill().match(/^---\r?\n([\s\S]*?)\r?\n---/)
    expect(fm).not.toBeNull()
    expect(fm![1]).toMatch(new RegExp(`^name:\\s*${name}\\s*$`, 'm'))
  })

  it('沒有 Claude 專屬字樣', () => {
    for (const bad of ["Claude's own docs", 'artifact', 'Docs connector', 'claude.ai']) {
      expect(skill()).not.toContain(bad)
    }
  })

  it('有交付、字型說明與修改註記', () => {
    const s = skill()
    expect(s).toContain('deliver_file')
    expect(s).toContain('Microsoft JhengHei')
    const lines = s.split(/\r?\n/)
    const afterFm = lines.slice(lines.indexOf('---', 1) + 1).join('\n')
    expect(afterFm).toContain('本檔由 AgentHub 修改，原始版本來自 Anthropic')
  })

  it('能打包成剛好一個同名 skill', async () => {
    const { skills } = await packToolboxSkill(TOOLBOX_ROOT, name)
    expect(skills.map((s) => s.name)).toEqual([name])
  })

  it('description 有中文觸發詞', () => {
    const desc = skill().match(/^description:\s*([\s\S]*?)\r?\n(?=\S+:|---)/m)![1]
    expect(desc).toContain(TRIGGER[name])
  })

  // 顧問只拿得到自己勾的工具箱項目，不能指向別的 skill 資料夾或寫死 runtime 的同步位置
  it('Markdown 不寫死 /workspace/toolbox/；提到 scripts/office/soffice.py 就自帶這支', () => {
    const mds = (readdirSync(path.join(TOOLBOX, name), { recursive: true }) as string[]).filter((f) => f.endsWith('.md'))
    expect(mds).toContain('SKILL.md')
    for (const f of mds) {
      const s = read(name, f)
      expect(s, f).not.toContain('/workspace/toolbox/')
      if (s.includes('scripts/office/soffice.py')) expect(existsSync(path.join(TOOLBOX, name, 'scripts/office/soffice.py')), f).toBe(true)
    }
  })
})

describe('docx 把已有的回覆轉成檔案', () => {
  it('含通用規則關鍵字', () => {
    const s = read('docx', 'SKILL.md')
    expect(s).toContain('把已有的回覆轉成檔案')
    expect(s).toContain('照原文')
    expect(s).toContain('【】')
  })
})
