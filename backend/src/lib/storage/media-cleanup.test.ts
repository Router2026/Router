import { describe, it, expect } from 'vitest'
import { findOrphanObjects } from './media-cleanup'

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
