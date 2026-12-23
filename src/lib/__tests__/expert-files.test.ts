import { describe, it, expect, vi, beforeEach } from 'vitest'
import { Readable } from 'node:stream'
import JSZip from 'jszip'

const drive = vi.hoisted(() => ({ content: '' as string, fail: false, calls: 0 }))
vi.mock('@/lib/drive-storage', () => ({
  downloadFile: async () => {
    drive.calls++
    if (drive.fail) throw new Error('Drive weg')
    return Readable.from([Buffer.from(drive.content)])
  },
}))

import { extractText, isReadable, storeFileText, MAX_CHARS_PER_FILE, MAX_READ_BYTES } from '@/lib/file-text'
import { fileLinker, filesPrompt, loadExpertFiles, type ExpertFile } from '@/lib/expert-files'

const file = (id: string, extra: Partial<ExpertFile> = {}): ExpertFile => ({
  id, client_id: 'k', filename: `${id}.txt`, description: null, file_type: 'txt', file_size: 10, folder_id: null,
  created_at: '2026-01-01', storage_provider: 'drive', drive_file_id: 'd', storage_path: null, ...extra,
})

function fakeAdmin(tables: Record<string, unknown[]>, broken: string[] = []) {
  const saved: Record<string, unknown>[] = []
  const from = (table: string) => {
    const result = { data: broken.includes(table) ? null : tables[table] ?? [], error: broken.includes(table) ? { message: 'x' } : null }
    const q: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'is', 'in', 'order', 'range']) q[m] = () => q
    q.upsert = async (row: Record<string, unknown>) => { saved.push(row); return { error: null } }
    q.then = (resolve: (v: unknown) => void) => resolve(result)
    return q
  }
  return { admin: { from } as never, saved }
}

beforeEach(() => {
  Object.assign(drive, { content: 'Hallo', fail: false, calls: 0 })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('tekst uit bestanden', () => {
  it('leest documenten, geen beeld en niets dat te groot is', () => {
    expect(isReadable({ file_type: 'PDF', file_size: 5 })).toBe(true)
    expect(isReadable({ file_type: 'png', file_size: 5 })).toBe(false)
    expect(isReadable({ file_type: 'pdf', file_size: MAX_READ_BYTES + 1 })).toBe(false)
  })
  it('haalt tekst uit Word, verwijdert nultekens en kort in', async () => {
    const zip = new JSZip()
    zip.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
    zip.file('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Merkregels voor sociale media</w:t></w:r></w:p></w:body></w:document>')
    expect(await extractText(await zip.generateAsync({ type: 'nodebuffer' }), 'docx')).toContain('Merkregels voor sociale media')
    expect(await extractText(Buffer.from('a\u0000b'), 'txt')).toBe('ab')
    expect((await extractText(Buffer.from('x'.repeat(MAX_CHARS_PER_FILE + 5)), 'txt'))).toContain('ingekort')
  })
  it('bewaart gelezen, leeg en onleesbaar, maar niet een Drive-fout', async () => {
    const { admin, saved } = fakeAdmin({})
    expect(await storeFileText(admin, file('a'))).toBe('read')
    drive.content = '  '
    expect(await storeFileText(admin, file('a'))).toBe('empty')
    expect(await storeFileText(admin, file('a', { file_type: 'pdf' }))).toBe('failed')
    expect(saved.map(s => s.status)).toEqual(['read', 'empty', 'failed'])
    drive.fail = true
    expect(await storeFileText(admin, file('a'))).toBeNull()
    expect(saved).toHaveLength(3)
  })
})

describe('loadExpertFiles', () => {
  it('leest enkel in wat nog ontbreekt', async () => {
    const { admin, saved } = fakeAdmin({
      files: [file('oud'), file('nieuw', { created_at: '2026-02-01' }), file('foto', { file_type: 'png' }), file('scan')],
      file_texts: [{ file_id: 'oud', status: 'read' }, { file_id: 'scan', status: 'empty' }],
    })
    const result = await loadExpertFiles(admin, 'k')
    expect(result.files[0].id).toBe('nieuw')
    expect([...result.readIds].sort()).toEqual(['nieuw', 'oud'])
    expect(saved.map(s => s.file_id)).toEqual(['nieuw'])
  })
  it('werkt met enkel namen zolang de tabel er niet is', async () => {
    const { admin } = fakeAdmin({ files: [file('a')] }, ['file_texts'])
    const result = await loadExpertFiles(admin, 'k')
    expect(result.files).toHaveLength(1)
    expect(result.readIds.size).toBe(0)
    expect(drive.calls).toBe(0)
  })
})

it('filesPrompt toont elk bestand met zijn map, en de inhoud enkel van wat gelezen is', () => {
  const folders = [{ id: 'm1', name: 'Huisstijl', parent_id: null }, { id: 'm2', name: '2026', parent_id: 'm1' }]
  const files = [file('gids', { folder_id: 'm2' }), file('logo', { filename: 'logo.png', description: 'wit' })]
  const prompt = filesPrompt({ files, folders, readIds: new Set(['gids']) }, new Map([['gids', 'Gebruik groen']]))
  expect(prompt).toContain('Map: Huisstijl / 2026\n- 1: gids.txt [inhoud hieronder]')
  expect(prompt).toContain('Map: Hoofdmap\n- 2: logo.png — wit')
  expect(prompt).toContain('Gebruik groen')
})

describe('fileLinker', () => {
  const files = [{ id: 'f1', folder_id: 'm1' }, { id: 'f2', folder_id: null }]
  const text = 'Zie [gids](bestand:1), [logo](bestand:2), [x](bestand:99) en [site](https://a.be) [los]'
  const want = 'Zie [gids](/clients/k/files?folder=m1&file=f1), [logo](/clients/k/files?file=f2), [x](/clients/k/files) en [site](https://a.be) [los]'

  it.each([1, 3, 7, 1000])('maakt links, ook in stukken van %i tekens', size => {
    const linker = fileLinker('k', files)
    let out = ''
    for (let i = 0; i < text.length; i += size) out += linker.push(text.slice(i, i + size))
    expect(out + linker.flush()).toBe(want)
  })
})
