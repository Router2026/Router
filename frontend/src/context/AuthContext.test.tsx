import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, act, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider, useAuth } from './AuthContext'

// Mock the api module
vi.mock('../api', () => ({
  ApiError: class ApiError extends Error {
    status?: number
    constructor(message: string, public code?: string, status?: number) { super(message); this.status = status }
  },
  api: {
    auth: {
      login: vi.fn(),
      register: vi.fn(),
      me: vi.fn(),
    },
  },
  setAuthToken: vi.fn(),
  onTokenRefreshed: vi.fn(() => () => {}),
  onSessionExpired: vi.fn(() => () => {}),
  tokenSecondsLeft: vi.fn(() => null),
}))

import { api, ApiError } from '../api'

const mockApi = api as unknown as {
  auth: {
    login: ReturnType<typeof vi.fn>
    register: ReturnType<typeof vi.fn>
    me: ReturnType<typeof vi.fn>
  }
}

function TestConsumer() {
  const auth = useAuth()
  return (
    <div>
      <div data-testid="isLoggedIn">{String(auth.isLoggedIn)}</div>
      <div data-testid="isLoading">{String(auth.isLoading)}</div>
      <div data-testid="isGuest">{String(auth.isGuest)}</div>
      <div data-testid="user">{auth.user ? auth.user.username : 'null'}</div>
      <button onClick={() => auth.login('test@test.com', 'pass')}>login</button>
      <button onClick={() => auth.logout()}>logout</button>
      <button onClick={() => auth.loginWithToken('tok')}>loginWithToken</button>
      <button onClick={() => auth.loginAsGuest()}>loginAsGuest</button>
      <button onClick={() => auth.upgradeGuest()}>upgradeGuest</button>
    </div>
  )
}

const mockUser = {
  id: '1', email: 'test@test.com', username: 'testuser',
  xp_points: 0, level: 'מטייל מתחיל',
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
})

describe('AuthContext', () => {
  it('starts with isLoggedIn=false and isLoading=false when no stored token', async () => {
    mockApi.auth.me.mockResolvedValue(mockUser)
    render(<AuthProvider><TestConsumer /></AuthProvider>)
    await waitFor(() => {
      expect(screen.getByTestId('isLoading').textContent).toBe('false')
    })
    expect(screen.getByTestId('isLoggedIn').textContent).toBe('false')
    expect(screen.getByTestId('user').textContent).toBe('null')
  })

  it('restores session from localStorage on mount', async () => {
    localStorage.setItem('router_auth_token', 'stored-token')
    mockApi.auth.me.mockResolvedValue(mockUser)
    render(<AuthProvider><TestConsumer /></AuthProvider>)
    await waitFor(() => {
      expect(screen.getByTestId('isLoggedIn').textContent).toBe('true')
    })
    expect(screen.getByTestId('user').textContent).toBe('testuser')
  })

  it('clears token when the server rejects the saved session (401)', async () => {
    localStorage.setItem('router_auth_token', 'bad-token')
    mockApi.auth.me.mockRejectedValue(new ApiError('invalid token', 'AUTH_ERROR', 401))
    render(<AuthProvider><TestConsumer /></AuthProvider>)
    await waitFor(() => {
      expect(screen.getByTestId('isLoading').textContent).toBe('false')
    })
    expect(screen.getByTestId('isLoggedIn').textContent).toBe('false')
    expect(localStorage.getItem('router_auth_token')).toBeNull()
  })

  it('login sets isLoggedIn=true and stores token', async () => {
    mockApi.auth.me.mockResolvedValue(mockUser)
    mockApi.auth.login.mockResolvedValue({ user: mockUser, token: 'new-token' })
    render(<AuthProvider><TestConsumer /></AuthProvider>)
    await waitFor(() => expect(screen.getByTestId('isLoading').textContent).toBe('false'))

    await act(async () => {
      screen.getByText('login').click()
    })
    await waitFor(() => {
      expect(screen.getByTestId('isLoggedIn').textContent).toBe('true')
    })
    expect(localStorage.getItem('router_auth_token')).toBe('new-token')
  })

  it('logout clears session and localStorage', async () => {
    localStorage.setItem('router_auth_token', 'stored-token')
    mockApi.auth.me.mockResolvedValue(mockUser)
    render(<AuthProvider><TestConsumer /></AuthProvider>)
    await waitFor(() => expect(screen.getByTestId('isLoggedIn').textContent).toBe('true'))

    act(() => {
      screen.getByText('logout').click()
    })
    expect(screen.getByTestId('isLoggedIn').textContent).toBe('false')
    expect(localStorage.getItem('router_auth_token')).toBeNull()
  })

  it('loginWithToken sets user from token', async () => {
    mockApi.auth.me.mockResolvedValue(mockUser)
    render(<AuthProvider><TestConsumer /></AuthProvider>)
    await waitFor(() => expect(screen.getByTestId('isLoading').textContent).toBe('false'))

    await act(async () => {
      screen.getByText('loginWithToken').click()
    })
    await waitFor(() => {
      expect(screen.getByTestId('isLoggedIn').textContent).toBe('true')
    })
    expect(localStorage.getItem('router_auth_token')).toBe('tok')
  })

  it('loginAsGuest sets isGuest=true and stores GUEST_KEY', async () => {
    mockApi.auth.me.mockResolvedValue(mockUser)
    render(<AuthProvider><TestConsumer /></AuthProvider>)
    await waitFor(() => expect(screen.getByTestId('isLoading').textContent).toBe('false'))

    act(() => { screen.getByText('loginAsGuest').click() })
    expect(screen.getByTestId('isGuest').textContent).toBe('true')
    expect(screen.getByTestId('isLoggedIn').textContent).toBe('false')
    expect(screen.getByTestId('user').textContent).toBe('אורח')
    expect(localStorage.getItem('router_guest_mode')).toBe('true')
  })

  it('loginAsGuest drops the previous account (refresh token, cached profile)', async () => {
    localStorage.setItem('router_refresh_token', 'old-refresh')
    localStorage.setItem('router_cached_user', JSON.stringify(mockUser))
    render(<AuthProvider><TestConsumer /></AuthProvider>)
    await waitFor(() => expect(screen.getByTestId('isLoading').textContent).toBe('false'))

    act(() => { screen.getByText('loginAsGuest').click() })
    expect(screen.getByTestId('isGuest').textContent).toBe('true')
    expect(localStorage.getItem('router_refresh_token')).toBeNull()
    expect(localStorage.getItem('router_cached_user')).toBeNull()
  })

  it('restores guest session from localStorage on mount', async () => {
    localStorage.setItem('router_guest_mode', 'true')
    mockApi.auth.me.mockResolvedValue(mockUser)
    render(<AuthProvider><TestConsumer /></AuthProvider>)
    await waitFor(() => expect(screen.getByTestId('isLoading').textContent).toBe('false'))
    expect(screen.getByTestId('isGuest').textContent).toBe('true')
    expect(screen.getByTestId('user').textContent).toBe('אורח')
  })

  it('upgradeGuest clears guest state', async () => {
    localStorage.setItem('router_guest_mode', 'true')
    mockApi.auth.me.mockResolvedValue(mockUser)
    render(<AuthProvider><TestConsumer /></AuthProvider>)
    await waitFor(() => expect(screen.getByTestId('isGuest').textContent).toBe('true'))

    act(() => { screen.getByText('upgradeGuest').click() })
    expect(screen.getByTestId('isGuest').textContent).toBe('false')
    expect(screen.getByTestId('isLoggedIn').textContent).toBe('false')
    expect(screen.getByTestId('user').textContent).toBe('null')
    expect(localStorage.getItem('router_guest_mode')).toBeNull()
  })

  it('offline: a network error keeps the session with the cached profile', async () => {
    localStorage.setItem('router_auth_token', 'good-token')
    localStorage.setItem('router_cached_user', JSON.stringify({ id: '1', username: 'cached-user', xp_points: 0, level: 'x' }))
    mockApi.auth.me.mockRejectedValue(new TypeError('Failed to fetch'))
    render(<AuthProvider><TestConsumer /></AuthProvider>)
    await waitFor(() => expect(screen.getByTestId('isLoading').textContent).toBe('false'))
    expect(screen.getByTestId('isLoggedIn').textContent).toBe('true')
    expect(localStorage.getItem('router_auth_token')).toBe('good-token')
  })

  it('a 401 ends the session even with a cached profile', async () => {
    localStorage.setItem('router_auth_token', 'expired')
    localStorage.setItem('router_cached_user', JSON.stringify({ id: '1', username: 'cached-user', xp_points: 0, level: 'x' }))
    localStorage.setItem('router_refresh_token', 'old-refresh')
    mockApi.auth.me.mockRejectedValue(new ApiError('Unauthorized', 'AUTH_ERROR', 401))
    render(<AuthProvider><TestConsumer /></AuthProvider>)
    await waitFor(() => expect(screen.getByTestId('isLoggedIn').textContent).toBe('false'))
    expect(screen.getByTestId('user').textContent).toBe('null')
    expect(localStorage.getItem('router_auth_token')).toBeNull()
    expect(localStorage.getItem('router_refresh_token')).toBeNull()
    expect(localStorage.getItem('router_cached_user')).toBeNull()
  })

  it('renders at once with the cached profile while /auth/me is still pending', async () => {
    localStorage.setItem('router_auth_token', 'good-token')
    localStorage.setItem('router_cached_user', JSON.stringify({ id: '1', username: 'cached-user', xp_points: 0, level: 'x' }))
    mockApi.auth.me.mockReturnValue(new Promise(() => {}))
    render(<AuthProvider><TestConsumer /></AuthProvider>)
    expect(screen.getByTestId('isLoading').textContent).toBe('false')
    expect(screen.getByTestId('user').textContent).toBe('cached-user')
  })

  it('login without a refresh token drops one left by another account', async () => {
    localStorage.setItem('router_refresh_token', 'other-account')
    mockApi.auth.login.mockResolvedValue({ user: mockUser, token: 'new-token' })
    render(<AuthProvider><TestConsumer /></AuthProvider>)
    await act(async () => { screen.getByText('login').click() })
    expect(localStorage.getItem('router_refresh_token')).toBeNull()
  })

  it('loginWithToken drops the previous account refresh token and cached profile', async () => {
    localStorage.setItem('router_refresh_token', 'other-account')
    localStorage.setItem('router_cached_user', JSON.stringify({ id: '9', username: 'other', xp_points: 0, level: 'x' }))
    mockApi.auth.me.mockResolvedValue(mockUser)
    render(<AuthProvider><TestConsumer /></AuthProvider>)
    await act(async () => { screen.getByText('loginWithToken').click() })
    expect(localStorage.getItem('router_refresh_token')).toBeNull()
    expect(screen.getByTestId('user').textContent).toBe('testuser')
  })

  it('clears the query cache when the account changes', async () => {
    const qc = new QueryClient()
    qc.setQueryData(['users', 'me'], { id: '1', bio: 'old account' })
    localStorage.setItem('router_auth_token', 'stored-token')
    mockApi.auth.me.mockResolvedValue(mockUser)
    mockApi.auth.login.mockResolvedValue({ user: { ...mockUser, id: '2', username: 'second' }, token: 't2' })
    render(<QueryClientProvider client={qc}><AuthProvider><TestConsumer /></AuthProvider></QueryClientProvider>)
    await waitFor(() => expect(screen.getByTestId('user').textContent).toBe('testuser'))
    expect(qc.getQueryData(['users', 'me'])).toBeDefined()
    await act(async () => { screen.getByText('login').click() })
    expect(screen.getByTestId('user').textContent).toBe('second')
    expect(qc.getQueryData(['users', 'me'])).toBeUndefined()
  })

  it('a slow network with no saved profile keeps the token and offers a retry', async () => {
    localStorage.setItem('router_auth_token', 'good-token')
    mockApi.auth.me.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const Probe = () => {
      const { restoreFailed, isLoggedIn, retryRestore } = useAuth()
      return <><span data-testid="failed">{String(restoreFailed)}</span><span data-testid="in">{String(isLoggedIn)}</span><button onClick={retryRestore}>retry</button></>
    }
    render(<AuthProvider><Probe /></AuthProvider>)
    await waitFor(() => expect(screen.getByTestId('failed').textContent).toBe('true'))
    expect(screen.getByTestId('in').textContent).toBe('false')
    expect(localStorage.getItem('router_auth_token')).toBe('good-token')
    mockApi.auth.me.mockResolvedValueOnce(mockUser)
    act(() => screen.getByText('retry').click())
    await waitFor(() => expect(screen.getByTestId('in').textContent).toBe('true'))
    expect(screen.getByTestId('failed').textContent).toBe('false')
  })

  it('token restore failure falls back to guest when GUEST_KEY is set', async () => {
    localStorage.setItem('router_auth_token', 'bad-token')
    localStorage.setItem('router_guest_mode', 'true')
    mockApi.auth.me.mockRejectedValue(new ApiError('invalid token', 'AUTH_ERROR', 401))
    render(<AuthProvider><TestConsumer /></AuthProvider>)
    await waitFor(() => expect(screen.getByTestId('isLoading').textContent).toBe('false'))
    expect(screen.getByTestId('isGuest').textContent).toBe('true')
    expect(screen.getByTestId('user').textContent).toBe('אורח')
  })
})
