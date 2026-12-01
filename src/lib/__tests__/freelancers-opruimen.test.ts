import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { FREELANCER_COLUMNS, PROJECT_COLUMNS } from '@/features/freelancers/lib/columns'

// Fase 4 van docs/freelancers-overzicht.md: de opruimmigratie 0100.

const ROOT = path.resolve(__dirname, '../../..')
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8')
const code = (s: string) => s.replace(/--.*$/gm, '')

const sql = read('supabase/migrations/0100_freelancers_opruimen.sql')
const proef = read('supabase/freelancers/0100_proefdraai.sql')
const dry = read('supabase/freelancers/0100_dryrun.sql')
const dropped = [...code(sql).matchAll(/drop column if exists (\w+)/g)].map(m => m[1])

describe('migratie 0100 (opruimen)', () => {
  it('verwijdert geen enkele kolom die de app leest', () => {
    expect(dropped).toHaveLength(16)
    const used = `${FREELANCER_COLUMNS}, ${PROJECT_COLUMNS}`.split(', ')
    expect(dropped.filter(c => used.includes(c))).toEqual([])
  })

  it('verwijdert alleen de afgesproken tabellen', () => {
    const tables = [...code(sql).matchAll(/drop table if exists public\.(\w+)/g)].map(m => m[1]).sort()
    expect(tables).toEqual([
      'freelancer_assignment_events', 'freelancer_assignment_files', 'freelancer_assignments',
      'freelancer_links', 'freelancer_reviews', 'public_rate_limits',
    ])
  })

  it('gebruikt nergens cascade, en raakt picker, policies, storage en auth niet aan', () => {
    const c = code(sql)
    expect(c).not.toMatch(/\bcascade\b/i)
    expect(c).not.toMatch(/(drop|create|replace) (or replace )?function (if exists )?public\.freelancer_picker/)
    expect(c).not.toMatch(/(drop|create) policy/)
    expect(c).not.toMatch(/storage\./)
    expect(c).not.toMatch(/(update|delete from|alter table) auth\./)
  })

  it('wist alleen rijen van TEST-freelancers', () => {
    expect([...code(sql).matchAll(/delete from[^;]*;/g)].map(m => m[0])).toEqual([
      "delete from public.freelancers where name like 'TEST –%';",
    ])
  })
})

describe('proefdraai en dry-run 0100', () => {
  it('de proefdraai bevat de migratie letterlijk, en eindigt met een rollback', () => {
    expect(proef).toContain(sql)
    const c = code(proef).trim()
    expect(c.startsWith('begin;')).toBe(true)
    expect(c).toMatch(/rollback;\s*select 'Proefdraai 0100 geslaagd[^']*' as resultaat;$/)
    expect(c).not.toMatch(/\bcommit;/i)
  })

  it('de dry-run leest alleen', () => {
    expect(code(dry)).not.toMatch(/\b(insert|update|delete|drop|alter|create|truncate|grant|revoke)\b/i)
  })
})
