import { describe, it, expect } from 'vitest'
import { findOrphanObjects, isLocalDatabaseUrl } from './media-cleanup'

const now = new Date('2026-12-06T12:00:00Z')
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000)
const obj = (key: string, age: number) => ({ key, lastModified: daysAgo(age), size: 10 })

describe('findOrphanObjects', () => {
  it('returns old, unreferenced objects under the app folders only', () => {
    const objects = [
      obj('locations/1/a.jpg', 30),   // orphan
      obj('locations/1/b.jpg', 30),   // referenced
      obj('pending/3/c.jpg', 2),      // too new: a form may still be open
      obj('pending/3/d.jpg', 9),      // orphan
      obj('backups/x.sql', 90),       // not ours to touch
    ]
    const orphans = findOrphanObjects(objects, new Set(['locations/1/b.jpg']), now, 7)
    expect(orphans.map(o => o.key)).toEqual(['locations/1/a.jpg', 'pending/3/d.jpg'])
  })
})

describe('isLocalDatabaseUrl', () => {
  it('flags databases on this machine', () => {
    expect(isLocalDatabaseUrl('postgresql://postgres:pw@127.0.0.1:54322/postgres')).toBe(true)
    expect(isLocalDatabaseUrl('postgres://u:p@localhost/db')).toBe(true)
    expect(isLocalDatabaseUrl('postgresql://u:p@[::1]:5432/db')).toBe(true)
  })
  it('does not flag remote, missing or malformed URLs', () => {
    expect(isLocalDatabaseUrl('postgresql://u:p@aws-1-ap-southeast-1.pooler.supabase.com:6543/postgres')).toBe(false)
    expect(isLocalDatabaseUrl(undefined)).toBe(false)
    expect(isLocalDatabaseUrl('not a url')).toBe(false)
  })
})
