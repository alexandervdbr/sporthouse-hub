// Eenmalig: haalt de portretten van sporthousegroup.com/about en zet ze bij
// de teamleden (contacten van de interne klanten) in de hub.
//
// Standaard een dry-run: toont wie gekoppeld wordt en schrijft niets naar
// Supabase. Bestaande foto's blijven altijd staan.
//
//   node scripts/import-team-photos.mjs                  (dry-run)
//   node scripts/import-team-photos.mjs --preview <map>  (dry-run + uitsneden)
//   node scripts/import-team-photos.mjs --write          (toepassen)

import { createClient } from '@supabase/supabase-js'
import { readFileSync, mkdirSync, writeFileSync } from 'fs'
import { randomUUID } from 'crypto'
import path from 'path'
import sharp from 'sharp'

const PAGE = 'https://www.sporthousegroup.com/about'
const CDN = 'https://cdn.prod.website-files.com/'
const BUCKET = 'contact-photos'
const SIZE = 256

const WRITE = process.argv.includes('--write')
const previewIdx = process.argv.indexOf('--preview')
const PREVIEW = previewIdx > -1 ? process.argv[previewIdx + 1] : null

const env = Object.fromEntries(
  readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
    .split('\n').filter(l => l.includes('=')).map(l => {
      const i = l.indexOf('=')
      return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, '')]
    }),
)
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
})

const unescape = s => s.replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&')
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]+/g, ' ').trim()

async function get(url) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${res.status} bij ${url}`)
  return res
}

// Waar het gezicht zit, als [x, y] van het midden en de zijde van het vierkant,
// alles als fractie van de fotobreedte. Met de hand bepaald: de mensen staan
// niet op dezelfde plek, en in een rondje van 44 px moet het gezicht groot zijn.
const FACES = {
  'alexander van den branden': [0.43, 0.47, 0.5],
  'arne smets': [0.52, 0.43, 0.55],
  'benno platteau': [0.43, 0.48, 0.52],
  'bert van wesenbeeck': [0.42, 0.45, 0.55],
  'bram kreike': [0.55, 0.49, 0.7],
  'daan van sichem': [0.45, 0.45, 0.58],
  'evert winkelmans': [0.39, 0.5, 0.65],
  'gauthier de baets': [0.51, 0.47, 0.55],
  'jarne wouters': [0.41, 0.46, 0.55],
  'jef vermeulen': [0.52, 0.49, 0.58],
  'jelle desterbecq': [0.42, 0.44, 0.55],
  'jelle vleminckx': [0.48, 0.47, 0.58],
  'jente de kinderen': [0.5, 0.48, 0.58],
  'jorn pandelaers': [0.4, 0.53, 0.65],
  'kenneth staelens': [0.38, 0.5, 0.6],
  'leroy deltour': [0.46, 0.53, 0.55],
  'lies alencon': [0.58, 0.45, 0.55],
  'luther rommens': [0.38, 0.45, 0.58],
  'michiel christiaens': [0.45, 0.46, 0.55],
  'nick van honste': [0.48, 0.52, 0.75],
  'rane spruyt': [0.34, 0.47, 0.55],
  'robin verrecas': [0.49, 0.43, 0.55],
  'rune stiers': [0.46, 0.44, 0.55],
  'sam kerkhofs': [0.52, 0.48, 0.52],
  'sarah rootsaert': [0.57, 0.5, 0.58],
  'thijs goeman': [0.5, 0.46, 0.55],
  'thijs muesen': [0.4, 0.48, 0.58],
  'tim moldenaers': [0.4, 0.45, 0.62],
  'torken de coninck': [0.54, 0.47, 0.55],
  'yaro broothaers': [0.34, 0.48, 0.55],
  'zias de wolf': [0.44, 0.52, 0.75],
}

// Op de site staat bij hen nog een "PHOTO INCOMING"-plaatje.
const PLACEHOLDERS = new Set(['tomas van den spiegel'])

async function crop(url, [fx, fy, fs]) {
  const input = Buffer.from(await (await get(url)).arrayBuffer())
  const { width, height } = await sharp(input).metadata()
  const side = Math.round(Math.min(width, height) * fs)
  const clamp = (v, max) => Math.max(0, Math.min(max, Math.round(v)))
  return sharp(input)
    .extract({
      left: clamp(width * fx - side / 2, width - side),
      top: clamp(width * fy - side / 2, height - side),
      width: side, height: side,
    })
    .resize(SIZE, SIZE).webp({ quality: 82 }).toBuffer()
}

const html = await (await get(PAGE)).text()
const site = [...html.matchAll(/<img src="([^"]+)"[^>]*class="team-photo"\/><div class="team-info"><div class="team-name">([^<]+)</g)]
  .map(m => ({ url: unescape(m[1]), name: unescape(m[2]).trim() }))
  .filter(p => p.url.startsWith(CDN))
if (site.length === 0) throw new Error('Geen teamfoto\'s gevonden: is de pagina veranderd?')

const { data: clients, error: cErr } = await db.from('clients').select('id, name').eq('category', 'intern')
if (cErr) throw cErr
const { data: contacts, error } = await db.from('contacts')
  .select('id, name, photo_url, client_id').in('client_id', clients.map(c => c.id)).order('name')
if (error) throw error

console.log(`${WRITE ? 'WRITE' : 'DRY-RUN'}: ${site.length} foto's op de site, ${contacts.length} teamleden in de hub\n`)
if (PREVIEW) mkdirSync(PREVIEW, { recursive: true })

let failed = 0
for (const person of site) {
  if (PLACEHOLDERS.has(norm(person.name))) { console.log(`.  ${person.name}: nog geen echte foto op de site`); continue }
  const face = FACES[norm(person.name)]
  if (!face) { console.log(`?  ${person.name}: nieuw op de site, vul eerst FACES aan`); continue }
  const matches = contacts.filter(c => norm(c.name) === norm(person.name))
  if (matches.length === 0) { console.log(`?  ${person.name}: niet gevonden in de hub`); continue }
  const todo = matches.filter(c => !c.photo_url)
  if (todo.length === 0) { console.log(`=  ${person.name}: heeft al een foto`); continue }

  try {
    const image = WRITE || PREVIEW ? await crop(person.url, face) : null
    if (PREVIEW) writeFileSync(path.join(PREVIEW, `${norm(person.name).replace(/ /g, '-')}.webp`), image)
    if (WRITE) {
      const key = `avatars/${randomUUID()}.webp`
      const { error: upErr } = await db.storage.from(BUCKET)
        .upload(key, image, { contentType: 'image/webp', cacheControl: '31536000' })
      if (upErr) throw upErr
      const { data } = db.storage.from(BUCKET).getPublicUrl(key)
      const { error: dbErr } = await db.from('contacts')
        .update({ photo_url: data.publicUrl }).in('id', todo.map(c => c.id)).is('photo_url', null)
      if (dbErr) throw dbErr
    }
    console.log(`+  ${person.name}${todo.length > 1 ? ` (${todo.length} fiches)` : ''}`)
  } catch (err) {
    failed++
    console.log(`!  ${person.name}: ${err.message}`)
  }
}

const names = new Set(site.map(p => norm(p.name)))
console.log('\nIn de hub, niet op de site:')
for (const c of contacts.filter(c => !names.has(norm(c.name)))) console.log(`-  ${c.name}${c.photo_url ? ' (heeft al een foto)' : ''}`)
if (failed) process.exitCode = 1
