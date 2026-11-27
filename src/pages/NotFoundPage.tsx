import { Link } from 'react-router'

/**
 * Fallback route rendered when no configured path matches.
 */
export function NotFoundPage() {
  return (
    <div className="lg-page">
      <header className="lg-hero lg-hero--short lg-dark lg-bleed">
        <div className="lg-hero__photo">
          <img
            src="/assets/img/photo-f49625596-500.jpg"
            alt=""
            decoding="async"
          />
        </div>
        <div className="lg-hero__inner">
          <div className="lg-hero__copy">
            <h1 className="lg-h1">Out of bounds</h1>
            <p className="lg-lede">
              That page isn’t on this table. Check the address, or head back to the standings.
            </p>
            <div className="lg-actions">
              <Link to="/" className="lg-btn lg-btn--primary">Back to standings</Link>
              <Link to="/matches" className="lg-btn lg-btn--light">View match log</Link>
            </div>
          </div>
        </div>
      </header>
    </div>
  )
}