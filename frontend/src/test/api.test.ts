import { ApiError, authEvents, request, tokenStore } from '../lib/api'

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

test('sends the bearer token and query string', async () => {
  tokenStore.set('abc')
  const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(200, { ok: 1 }))
  await request('/x', { query: { a: 1, b: undefined, c: '' } })
  const [url, init] = spy.mock.calls[0]
  expect(url).toBe('/api/v1/x?a=1')
  expect((init!.headers as Record<string, string>).Authorization).toBe('Bearer abc')
})

test('turns pydantic errors into field messages', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    json(422, { detail: [{ loc: ['body', 'email'], msg: 'value is not a valid email address' }] }),
  )
  await expect(request('/x', { body: {} })).rejects.toMatchObject({
    status: 422,
    fieldErrors: { email: 'value is not a valid email address' },
  })
})

test('hides server error details', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(500, { detail: 'psycopg OperationalError at 10.0.0.4' }))
  const err = (await request('/x').catch((e: unknown) => e)) as ApiError
  expect(err).toBeInstanceOf(ApiError)
  expect(err.message).not.toMatch(/10\.0\.0\.4/)
})

test('a 401 with a token signs out', async () => {
  tokenStore.set('old')
  const onExpired = vi.fn()
  authEvents.addEventListener('expired', onExpired)
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(401, { detail: 'Could not validate credentials' }))
  await request('/x').catch(() => {})
  expect(tokenStore.get()).toBeNull()
  expect(onExpired).toHaveBeenCalled()
})

test('network failure reads plainly', async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))
  await expect(request('/x')).rejects.toThrow('Cannot reach the server')
})
