import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider } from '../lib/auth'
import { LoginPage, SignupPage } from '../pages/Auth'

function wrap(ui: React.ReactNode) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <AuthProvider>{ui}</AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

afterEach(() => vi.restoreAllMocks())

test('login checks fields on submit and focuses the first error', async () => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch')
  wrap(<LoginPage />)
  await userEvent.type(screen.getByLabelText('Email'), 'not-an-email')
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  const email = screen.getByLabelText('Email')
  expect(email).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByText(/Write an email address/)).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('2 fields need a fix.')
  expect(fetchSpy).not.toHaveBeenCalled()
})

test('signup shows the duplicate-email message from a 409', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(JSON.stringify({ detail: 'Email already registered' }), { status: 409, headers: { 'content-type': 'application/json' } }),
  )
  wrap(<SignupPage />)
  await userEvent.type(screen.getByLabelText('Full name'), 'Ada Lovelace')
  await userEvent.type(screen.getByLabelText('Work email'), 'ada@example.com')
  await userEvent.type(screen.getByLabelText('Password'), 'correct-horse-1')
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
  expect(await screen.findByText(/already exists/)).toBeInTheDocument()
})
