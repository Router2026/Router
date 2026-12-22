import { describe, it, expect, vi, beforeEach } from 'vitest'

const signIn = vi.fn()
const signOut = vi.fn().mockResolvedValue({})
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ auth: { signInWithPassword: signIn, signOut } }),
}))
vi.mock('@/lib/db/supabase', () => ({
  supabaseAdmin: { auth: { admin: { updateUserById: vi.fn() } } },
}))
vi.mock('@/lib/db/raw-client', () => ({ rawDb: { query: vi.fn() } }))
vi.mock('@/lib/email/mailer', () => ({ canSendEmail: () => true, sendEmailChangeEmail: vi.fn() }))

import { supabaseAdmin } from '@/lib/db/supabase'
import { rawDb } from '@/lib/db/raw-client'
import { sendEmailChangeEmail } from '@/lib/email/mailer'
import { signJWT } from './tokens'
import { changePassword, requestEmailChange, confirmEmailChange } from './account-change'

process.env.JWT_SECRET ??= 'test-secret'

const update = supabaseAdmin.auth.admin.updateUserById as unknown as ReturnType<typeof vi.fn>
const query = rawDb.query as unknown as ReturnType<typeof vi.fn>
const sendMail = sendEmailChangeEmail as unknown as ReturnType<typeof vi.fn>
const signedIn = { data: { user: { id: 'auth-1' } }, error: null }
const badLogin = { data: { user: null }, error: new Error('Invalid login credentials') }

beforeEach(() => {
  vi.clearAllMocks()
  update.mockResolvedValue({ error: null })
})

describe('changePassword', () => {
  it('refuses a weak new password before checking anything', async () => {
    expect(await changePassword({ email: 'a@b.co' }, 'old', 'short')).toEqual({ ok: false, error: 'VALIDATION_ERROR' })
    expect(signIn).not.toHaveBeenCalled()
  })

  it('refuses a wrong current password', async () => {
    signIn.mockResolvedValue(badLogin)
    expect(await changePassword({ email: 'a@b.co' }, 'wrong', 'newpass12')).toEqual({ ok: false, error: 'WRONG_PASSWORD' })
    expect(update).not.toHaveBeenCalled()
  })

  it('updates the auth user found by the current password and returns a fresh session', async () => {
    signIn
      .mockResolvedValueOnce(signedIn)
      .mockResolvedValueOnce({ data: { user: { id: 'auth-1' }, session: { access_token: 'at', refresh_token: 'rt' } }, error: null })
    expect(await changePassword({ email: 'a@b.co' }, 'right', 'newpass12')).toEqual({ ok: true, token: 'at', refresh_token: 'rt' })
    expect(signIn).toHaveBeenLastCalledWith({ email: 'a@b.co', password: 'newpass12' })
    expect(update).toHaveBeenCalledWith('auth-1', { password: 'newpass12' })
    // Ends only the check's own session, never the user's other sessions.
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' })
  })
})

describe('requestEmailChange', () => {
  const user = { id: 7, email: 'Old@Mail.co' }

  it('refuses the same address and a malformed one', async () => {
    expect(await requestEmailChange(user, 'pw', 'old@mail.co')).toEqual({ ok: false, error: 'SAME_EMAIL' })
    expect(await requestEmailChange(user, 'pw', 'nope@')).toEqual({ ok: false, error: 'VALIDATION_ERROR' })
  })

  it('refuses an address another account uses', async () => {
    signIn.mockResolvedValue(signedIn)
    query.mockResolvedValue({ rows: [{}] })
    expect(await requestEmailChange(user, 'pw', 'new@mail.co')).toEqual({ ok: false, error: 'EMAIL_TAKEN' })
    expect(sendMail).not.toHaveBeenCalled()
  })

  it('mails a link to the new address and changes nothing yet', async () => {
    signIn.mockResolvedValue(signedIn)
    query.mockResolvedValue({ rows: [] })
    expect(await requestEmailChange(user, 'pw', ' New@Mail.co ')).toEqual({ ok: true })
    expect(sendMail).toHaveBeenCalledWith('new@mail.co', expect.any(String))
    expect(update).not.toHaveBeenCalled()
  })
})

describe('confirmEmailChange', () => {
  const link = () => signJWT({ purpose: 'email_change', uid: 7, sid: 'auth-1', old_email: 'old@mail.co', new_email: 'new@mail.co' }, 3600)

  it('rejects a sign-in token or garbage', async () => {
    expect(await confirmEmailChange(await signJWT({ id: 7 }))).toEqual({ ok: false, error: 'INVALID_TOKEN' })
    expect(await confirmEmailChange('x.y.z')).toEqual({ ok: false, error: 'INVALID_TOKEN' })
  })

  it('moves the auth email and the profile email together', async () => {
    query
      .mockResolvedValueOnce({ rows: [{}] }) // profile still has the old address
      .mockResolvedValueOnce({ rows: [] })   // new address free
      .mockResolvedValueOnce({ rows: [] })   // update
    expect(await confirmEmailChange(await link())).toEqual({ ok: true, email: 'new@mail.co' })
    expect(update).toHaveBeenCalledWith('auth-1', { email: 'new@mail.co', email_confirm: true })
    expect(query.mock.calls[2][0]).toMatch(/UPDATE users SET email/)
  })

  it('is single-use', async () => {
    query.mockResolvedValueOnce({ rows: [] }) // the old address is gone already
    expect(await confirmEmailChange(await link())).toEqual({ ok: false, error: 'ALREADY_USED' })
    expect(update).not.toHaveBeenCalled()
  })

  it('puts the auth email back when the profile update fails', async () => {
    query
      .mockResolvedValueOnce({ rows: [{}] })
      .mockResolvedValueOnce({ rows: [] })
      .mockRejectedValueOnce(new Error('db down'))
    await expect(confirmEmailChange(await link())).rejects.toThrow('db down')
    expect(update).toHaveBeenLastCalledWith('auth-1', { email: 'old@mail.co', email_confirm: true })
  })
})
