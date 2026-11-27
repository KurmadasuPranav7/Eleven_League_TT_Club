import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { Eye, EyeOff } from 'lucide-react'
import { useAuth } from '../context/useAuth'
import type { ExpertiseLevel, PlayStyle, VisitFrequency } from '../types/club'

const EXPERTISE_OPTIONS: ExpertiseLevel[] = ['Beginner', 'Intermediate', 'Advanced', 'Club Pro']

/**
 * Member registration: form on the left, action photo on the right (desktop).
 */
export function SignUpPage() {
  const { signUp } = useAuth()
  const navigate = useNavigate()

  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [expertise, setExpertise] = useState<ExpertiseLevel>('Intermediate')
  const [playStyle, setPlayStyle] = useState<PlayStyle | ''>('')
  const [visitFrequency, setVisitFrequency] = useState<VisitFrequency | ''>('')
  const [passcode, setPasscode] = useState('')
  const [showPasscode, setShowPasscode] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)

    if (name.trim().length < 2) {
      setError('Enter your full name, at least 2 characters.')
      return
    }

    setSubmitting(true)
    try {
      const player = await signUp({
        name,
        phone,
        passcode,
        expertise,
        playStyle: playStyle || null,
        visitFrequency: visitFrequency || null,
      })
      navigate(`/players/${player.id}`)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not create your profile. Try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="lg-page lg-auth lg-auth--flip lg-bleed">
      <div className="lg-auth__photo lg-dark">
        <picture>
          <source
            media="(min-width: 768px)"
            srcSet="/assets/img/auth-signup.jpg 612w"
            sizes="50vw"
          />
          <img
            src="/assets/img/auth-signup-500.jpg"
            alt="Hands holding a bat and an orange ball, about to serve"
            style={{ objectPosition: '56% 50%' }}
            decoding="async"
          />
        </picture>
        <div className="lg-auth__cap">
          <p>Every point tells a story. Start yours.</p>
        </div>
      </div>

      <div className="lg-auth__panel">
        <div className="lg-auth__inner">
          <div>
            <h1 className="lg-h1" style={{ fontSize: 'clamp(2.25rem, 5vw, 3.25rem)' }}>Join the club</h1>
            <p className="lg-sub">Sign up once to join the roster and track your career stats.</p>
          </div>

          <form onSubmit={handleSubmit} className="lg-form">
            <div>
              <label htmlFor="signup-name" className="lg-label">
                Name <span className="lg-req" aria-hidden="true">*</span>
              </label>
              <input
                id="signup-name"
                type="text"
                required
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Rohan Sharma"
                className="lg-input"
              />
            </div>

            <div>
              <label htmlFor="signup-phone" className="lg-label">
                Telephone <span className="lg-req" aria-hidden="true">*</span>
              </label>
              <input
                id="signup-phone"
                type="tel"
                required
                autoComplete="tel"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. 9876543210"
                aria-describedby="signup-phone-hint"
                className="lg-input"
              />
              <p id="signup-phone-hint" className="lg-hint">Only club admins can see this.</p>
            </div>

            <div>
              <label htmlFor="signup-expertise" className="lg-label">
                Level <span className="lg-req" aria-hidden="true">*</span>
              </label>
              <select
                id="signup-expertise"
                value={expertise}
                onChange={(e) => setExpertise(e.target.value as ExpertiseLevel)}
                className="lg-select"
              >
                {EXPERTISE_OPTIONS.map((level) => (
                  <option key={level} value={level}>{level}</option>
                ))}
              </select>
            </div>

            <div className="lg-grid-2">
              <div>
                <label htmlFor="signup-style" className="lg-label">
                  Grip <span className="lg-opt">(optional)</span>
                </label>
                <select
                  id="signup-style"
                  value={playStyle}
                  onChange={(e) => setPlayStyle(e.target.value as PlayStyle | '')}
                  className="lg-select"
                >
                  <option value="">Not specified</option>
                  <option value="Shakehand">Shakehand</option>
                  <option value="Penhold">Penhold</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label htmlFor="signup-visit" className="lg-label">
                  How often <span className="lg-opt">(optional)</span>
                </label>
                <select
                  id="signup-visit"
                  value={visitFrequency}
                  onChange={(e) => setVisitFrequency(e.target.value as VisitFrequency | '')}
                  className="lg-select"
                >
                  <option value="">Not specified</option>
                  <option value="Daily">Daily</option>
                  <option value="Weekly">Weekly</option>
                  <option value="Weekends">Weekends</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="signup-passcode" className="lg-label">
                Passcode <span className="lg-req" aria-hidden="true">*</span>
              </label>
              <div className="lg-pwwrap">
                <input
                  id="signup-passcode"
                  type={showPasscode ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="At least 6 characters"
                  aria-describedby="signup-passcode-hint"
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
              <p id="signup-passcode-hint" className="lg-hint">You’ll use it with your telephone to sign in and edit your profile.</p>
            </div>

            {error && <div role="alert" className="lg-alert lg-alert--error">{error}</div>}

            <button type="submit" disabled={submitting} className="lg-btn lg-btn--primary lg-btn--block">
              {submitting ? 'Creating profile…' : 'Join the club'}
            </button>
          </form>

          <p className="lg-auth__alt">
            Already a member? <Link to="/login" className="lg-link">Sign in</Link>
          </p>
        </div>
      </div>
    </div>
  )
}