// @vitest-environment jsdom
import { act, createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PublicSession } from '@cauthyhq/js'
import { useSignInFlow } from './headless'
import { CauthyProvider, useSession } from './react'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ana: PublicSession = { user: { id: 'u1', email: 'ana@acme.com', name: 'Ana', emailVerified: true, restricted: false }, tenantId: 't1', roles: [], organizations: [], expiresAt: new Date(Date.now() + 600_000).toISOString() }
let current: PublicSession | null
let asked: string[]
beforeEach(() => {
  current = null
  asked = []
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(String(url))
    const path = String(url).replace(/^\/(api\/auth|other-auth)/, '')
    const headers = { 'cauthy-protocol': '1' }
    if (path === '/sign-in/email') return Response.json({ status: 'mfa_required', next: 'mfa' }, { headers })
    if (path === '/sign-in/magic-link') return Response.json({ status: 'sent', next: 'code' }, { headers })
    if (path === '/sign-in/email-code') return Response.json({ status: 'mfa_required', next: 'mfa' }, { headers })
    if (path === '/sign-in/mfa') {
      current = ana
      return Response.json({ status: 'signed_in', session: ana, returnTo: '/deals', next: 'done' }, { headers })
    }
    return Response.json({ session: current, status: current ? 'authenticated' : 'unauthenticated' }, { headers })
  })
})
let root: Root | null = null
afterEach(() => {
  act(() => root?.unmount())
  root = null
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})
const settle = async () => {
  for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
}

let flow: ReturnType<typeof useSignInFlow> | null = null
function Flow() {
  flow = useSignInFlow()
  const { session } = useSession()
  return h('p', null, `${flow.step.name}|${flow.busy}|${flow.error?.code ?? '-'}|${session?.user.name ?? '-'}`)
}

describe('useSignInFlow', () => {
  it('walks the second step after the code from the mail, and keeps where to go', async () => {
    const box = document.createElement('div')
    document.body.appendChild(box)
    root = createRoot(box)
    act(() => root!.render(h(CauthyProvider, { initialSession: null, children: h(Flow) })))
    await settle()
    await act(async () => { await flow!.magicLink({ email: 'ana@acme.com', returnTo: '/deals' }) })
    await act(async () => { await flow!.code('111111') })
    expect(flow!.step).toEqual({ name: 'mfa' })
    await act(async () => { await flow!.code('222222') })
    expect(flow!.step).toMatchObject({ name: 'done', returnTo: '/deals' })
  })

  it('walks the second step, and the provider hears the session', async () => {
    const box = document.createElement('div')
    document.body.appendChild(box)
    root = createRoot(box)
    act(() => root!.render(h(CauthyProvider, { initialSession: null, children: h(Flow) })))
    await settle()
    expect(box.textContent).toBe('start|false|-|-')
    await act(async () => { await flow!.password({ email: 'ana@acme.com', password: 'right-password' }) })
    expect(box.textContent).toBe('mfa|false|-|-')
    await act(async () => { await flow!.code('123456') })
    await settle()
    expect(box.textContent).toBe('done|false|-|Ana')
  })

  it('starts again on the new store when the provider is given another mount point', async () => {
    const box = document.createElement('div')
    document.body.appendChild(box)
    root = createRoot(box)
    act(() => root!.render(h(CauthyProvider, { initialSession: null, children: h(Flow) })))
    await settle()
    await act(async () => { await flow!.password({ email: 'ana@acme.com', password: 'right-password' }) })
    expect(box.textContent).toBe('mfa|false|-|-')
    act(() => root!.render(h(CauthyProvider, { basePath: '/other-auth', initialSession: null, children: h(Flow) })))
    await settle()
    expect(box.textContent).toBe('start|false|-|-')
    await act(async () => { await flow!.password({ email: 'ana@acme.com', password: 'right-password' }) })
    expect(asked).toContain('/other-auth/sign-in/email')
  })
})
