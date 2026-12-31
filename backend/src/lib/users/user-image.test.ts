import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockDb = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@/lib/db/raw-client', () => ({ rawDb: mockDb }))

import { getUserImage, isUserImageLink, userImageSql } from './user-image'
import { updateProfile } from './profile-service'
import { getPublicTrips } from '@/lib/public-trips/public-trips-service'

beforeEach(() => { mockDb.query.mockReset(); vi.unstubAllEnvs() })

describe('stored profile pictures', () => {
  it('are a link in the routes feed, never the file (it made the feed 5.6 MB)', async () => {
    mockDb.query.mockResolvedValue({ rows: [] })
    await getPublicTrips()
    expect(mockDb.query.mock.calls[0][0]).toMatch(/CASE WHEN u\.avatar_url LIKE 'data:%'[\s\S]*END AS creator_avatar/)
  })

  it('link to the API host in production', () => {
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'api.example.com')
    expect(userImageSql('avatar')).toContain("'https://api.example.com/api/users/'")
  })

  it('survive saving the profile form, which sends the link back', async () => {
    mockDb.query.mockResolvedValue({ rows: [{ id: 1, username: 'dana' }] })
    const link = 'https://api.example.com/api/users/1/image?kind=avatar&v=0123456789'
    expect(isUserImageLink(link)).toBe(true)
    await updateProfile(1, { bio: 'x', avatar_url: link })
    const update = mockDb.query.mock.calls.find(([sql]) => sql.includes('UPDATE users'))!
    expect(update[0]).not.toContain('avatar_url')
    expect(update[1]).toEqual(['x', 1])
  })

  it('are served as bitmaps only', async () => {
    mockDb.query.mockResolvedValueOnce({ rows: [{ data: 'data:image/webp;base64,aGk=' }] })
    expect(await getUserImage(1, 'avatar')).toEqual({ type: 'image/webp', body: Buffer.from('hi') })
    mockDb.query.mockResolvedValueOnce({ rows: [{ data: 'data:image/svg+xml;base64,aGk=' }] })
    expect(await getUserImage(1, 'avatar')).toBeNull()
  })
})
