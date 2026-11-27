import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { Eye, EyeOff } from 'lucide-react'
import { useAuth } from '../context/useAuth'

/**
 * Member sign-in: photo with court-line frame beside a focused form.
 */
export function LoginPage() {
  const { signIn } = useAuth()
  const navigate = useNavigate()

  const [phone, setPhone] = useState('')
  const [passcode, setPasscode] = useState('')
  const [showPasscode, setShowPasscode] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      await signIn(phone, passcode)
      navigate('/')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Sign in failed. Check your telephone and passcode.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="lg-page lg-auth lg-bleed">
      <div className="lg-auth__photo lg-dark">
        <picture>
          <source
            media="(min-width: 768px)"
            srcSet="/assets/img/auth-signin.jpg 678w"
            sizes="50vw"
          />
          <img
            src="/assets/img/auth-signin-500.jpg"
            alt="A player stretching for a forehand during a match"
            style={{ objectPosition: '62% 50%' }}
            decoding="async"
          />
        </picture>
        <div className="lg-auth__cap">
          <p>Back to the table.</p>
        </div>
      </div>

      <div className="lg-auth__panel">
        <div className="lg-auth__inner">
          <div>
            <h1 className="lg-h1" style={{ fontSize: 'clamp(2.25rem, 5vw, 3.25rem)' }}>Sign in</h1>
            <p className="lg-sub">Use your telephone and passcode to edit your profile.</p>
          </div>

          <form onSubmit={handleSubmit} className="lg-form">
            <div>
              <label htmlFor="login-phone" className="lg-label">Telephone</label>
              <input
                id="login-phone"
                type="tel"
                required
                autoComplete="tel"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. 9876543210"
                className="lg-input"
              />
            </div>

            <div>
              <label htmlFor="login-passcode" className="lg-label">Passcode</label>
              <div className="lg-pwwrap">
                <input
                  id="login-passcode"
                  type={showPasscode ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  className="lg-input"
                />
                <button
                  type="button"
                  className="lg-pwtoggle"
                  onClick={() => setShowPasscode((s) => !s)}
                  aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
                  aria-pressed={showPasscode}
                >
                  {showPasscode ? <EyeOff width={18} height={18} aria-hidden="true" /> : <Eye width={18} height={18} aria-hidden="true" />}
                </button>
              </div>
            </div>

            {error && <div role="alert" className="lg-alert lg-alert--error">{error}</div>}

            <button type="submit" disabled={submitting} className="lg-btn lg-btn--primary lg-btn--block">
              {submitting ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <p className="lg-auth__alt">
            New to the club?{' '}
            <Link to="/signup" className="lg-link">Join Eleven Point League</Link>
          </p>
        </div>
      </div>
    </div>
  )
}