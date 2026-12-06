import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const { query, put, del, upload, getPublicUrl } = vi.hoisted(() => ({
  query: vi.fn(),
  put: vi.fn(),
  del: vi.fn(),
  upload: vi.fn(),
  getPublicUrl: vi.fn(),
}))

vi.mock('@/lib/db/raw-client', () => ({ rawDb: { query } }))
vi.mock('@/lib/xp/xp-service', () => ({ awardXp: vi.fn(), XP_REWARDS: { PHOTO_UPLOAD: 10 } }))
vi.mock('@/lib/db/supabase', () => ({
  supabaseAdmin: { storage: { from: () => ({ upload, getPublicUrl }) } },
}))
vi.mock('@aws-sdk/client-s3', () => {
  class S3Client {
    send(cmd: { kind: string; input: unknown }) {
      return cmd.kind === 'put' ? put(cmd.input) : del(cmd.input)
    }
  }
  class PutObjectCommand { kind = 'put'; constructor(public input: unknown) {} }
  class DeleteObjectCommand { kind = 'delete'; constructor(public input: unknown) {} }
  return { S3Client, PutObjectCommand, DeleteObjectCommand }
})

import {
  deleteMedia,
  deleteStoredMediaFile,
  getMediaStorageBackend,
  mediaFileDeletesEnabled,
  uploadToStorage,
} from './location-media-service'

const R2_ENV = {
  R2_ACCOUNT_ID: 'acc',
  R2_ACCESS_KEY_ID: 'key',
  R2_SECRET_ACCESS_KEY: 'secret',
  R2_BUCKET_NAME: 'router-media',
  R2_PUBLIC_URL: 'https://media.example.com/',
}
const SUPABASE_URL =
  'https://proj.supabase.co/storage/v1/object/public/location-media/locations/7/1-a.jpg'

let savedEnv: NodeJS.ProcessEnv

beforeEach(() => {
  savedEnv = { ...process.env }
  Object.assign(process.env, R2_ENV)
  delete process.env.MEDIA_STORAGE
  // Tests run with NODE_ENV=test, where deletes are off by default; the delete tests need them on.
  process.env.MEDIA_FILE_DELETES = 'on'
  vi.clearAllMocks()
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  process.env = savedEnv
  vi.restoreAllMocks()
})

describe('mediaFileDeletesEnabled', () => {
  const setNodeEnv = (v: string) => { (process.env as Record<string, string>).NODE_ENV = v }

  it('is on by default only in production', () => {
    delete process.env.MEDIA_FILE_DELETES
    setNodeEnv('production')
    expect(mediaFileDeletesEnabled()).toBe(true)
    setNodeEnv('development')
    expect(mediaFileDeletesEnabled()).toBe(false)
  })

  it('follows MEDIA_FILE_DELETES when set', () => {
    setNodeEnv('development')
    process.env.MEDIA_FILE_DELETES = ' ON '
    expect(mediaFileDeletesEnabled()).toBe(true)
    setNodeEnv('production')
    process.env.MEDIA_FILE_DELETES = 'off'
    expect(mediaFileDeletesEnabled()).toBe(false)
  })

  it('keeps R2 files when deletes are off (a dev backend on a local DB copy)', async () => {
    delete process.env.MEDIA_FILE_DELETES
    setNodeEnv('development')
    await deleteStoredMediaFile('https://media.example.com/locations/7/1-a.jpg')
    expect(query).not.toHaveBeenCalled()
    expect(del).not.toHaveBeenCalled()
  })
})

describe('getMediaStorageBackend', () => {
  it('defaults to supabase', () => {
    expect(getMediaStorageBackend()).toBe('supabase')
  })
  it('switches to r2 only when MEDIA_STORAGE=r2', () => {
    process.env.MEDIA_STORAGE = ' R2 '
    expect(getMediaStorageBackend()).toBe('r2')
    process.env.MEDIA_STORAGE = 'cloudflare'
    expect(getMediaStorageBackend()).toBe('supabase')
  })
})

describe('uploadToStorage', () => {
  it('uploads to R2 with the same key layout and returns the public R2 URL', async () => {
    process.env.MEDIA_STORAGE = 'r2'
    put.mockResolvedValue({})

    const url = await uploadToStorage(Buffer.from('x'), 'image/jpeg', 'locations/42')

    expect(url).toMatch(/^https:\/\/media\.example\.com\/locations\/42\/\d+-[0-9a-f]{16}\.jpg$/)
    expect(put).toHaveBeenCalledWith(expect.objectContaining({
      Bucket: 'router-media',
      Key: url.replace('https://media.example.com/', ''),
      ContentType: 'image/jpeg',
      CacheControl: 'public, max-age=31536000, immutable',
    }))
    expect(upload).not.toHaveBeenCalled()
  })

  it('wraps R2 failures as STORAGE_ERROR', async () => {
    process.env.MEDIA_STORAGE = 'r2'
    put.mockRejectedValue(new Error('denied'))
    await expect(uploadToStorage(Buffer.from('x'), 'image/png', 'pending/1'))
      .rejects.toMatchObject({ code: 'STORAGE_ERROR' })
  })

  it('keeps using Supabase Storage when the flag is not set', async () => {
    upload.mockResolvedValue({ error: null })
    getPublicUrl.mockReturnValue({ data: { publicUrl: SUPABASE_URL } })

    await expect(uploadToStorage(Buffer.from('x'), 'image/jpeg', 'locations/7')).resolves.toBe(SUPABASE_URL)
    expect(put).not.toHaveBeenCalled()
  })
})

describe('deleteStoredMediaFile', () => {
  const r2Url = 'https://media.example.com/locations/7/1-a.jpg'

  it('deletes an unreferenced R2 object by key', async () => {
    query.mockResolvedValue({ rows: [{ referenced: false }] })
    del.mockResolvedValue({})
    await deleteStoredMediaFile(r2Url)
    expect(del).toHaveBeenCalledWith({ Bucket: 'router-media', Key: 'locations/7/1-a.jpg' })
  })

  it('keeps an R2 object that another row still references', async () => {
    query.mockResolvedValue({ rows: [{ referenced: true }] })
    await deleteStoredMediaFile(r2Url)
    expect(del).not.toHaveBeenCalled()
  })

  it('never throws when R2 delete fails', async () => {
    query.mockResolvedValue({ rows: [{ referenced: false }] })
    del.mockRejectedValue(new Error('network'))
    await expect(deleteStoredMediaFile(r2Url)).resolves.toBeUndefined()
  })

  it('skips legacy Supabase URLs, data URIs and external links without touching storage', async () => {
    await deleteStoredMediaFile(SUPABASE_URL)
    await deleteStoredMediaFile('data:image/png;base64,AAAA')
    await deleteStoredMediaFile('https://lh3.googleusercontent.com/x')
    await deleteStoredMediaFile(null)
    expect(query).not.toHaveBeenCalled()
    expect(del).not.toHaveBeenCalled()
  })
})

describe('deleteMedia', () => {
  it('deletes the row and then the R2 file', async () => {
    query
      .mockResolvedValueOnce({ rows: [{ media_url: 'https://media.example.com/locations/7/1-a.jpg', thumbnail_url: null }] })
      .mockResolvedValueOnce({ rows: [{ referenced: false }] })
    del.mockResolvedValue({})

    await deleteMedia(5, 9, false)

    expect(query.mock.calls[0][0]).toContain('DELETE FROM location_media')
    // The same statement takes the URL off the place (main image and gallery).
    expect(query.mock.calls[0][0]).toContain('UPDATE locations l')
    expect(query.mock.calls[0][0]).toContain('l.images - d.media_url')
    expect(query.mock.calls[0][1]).toEqual([5, 9])
    expect(del).toHaveBeenCalledWith({ Bucket: 'router-media', Key: 'locations/7/1-a.jpg' })
  })

  it('succeeds for a legacy Supabase URL without deleting any file', async () => {
    query.mockResolvedValueOnce({ rows: [{ media_url: SUPABASE_URL, thumbnail_url: null }] })
    await expect(deleteMedia(5, 9, true)).resolves.toBeUndefined()
    expect(del).not.toHaveBeenCalled()
  })

  it('throws NOT_FOUND when no row was deleted', async () => {
    query.mockResolvedValueOnce({ rows: [] })
    await expect(deleteMedia(5, 9, false)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})
