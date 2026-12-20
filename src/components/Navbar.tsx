import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router'
import { useAuth } from '../context/useAuth'

/**
 * Responsive site header and primary navigation bar for Eleven Point League.
 * Uses warm-paper-walnut design system: sharp corners, drawn-underline nav links.
 */
export function Navbar() {
  const headerRef = useRef<HTMLElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLUListElement>(null)
  const lastCollapsedWidthRef = useRef(0)
  const isWideRef = useRef(false)
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const location = useLocation()
  const navigate = useNavigate()
  const { currentPlayer, signOut } = useAuth()

  useLayoutEffect(() => {
    const header = headerRef.current
    const inner = innerRef.current
    const menu = menuRef.current
    if (!header || !inner || !menu) return

    const syncLayout = (forceMeasure: boolean) => {
      const currentWidth = header.getBoundingClientRect().width
      if (!forceMeasure && !isWideRef.current && currentWidth <= lastCollapsedWidthRef.current) {
        return
      }

      const wasOpen = menu.matches(':popover-open')
      header.classList.add('is-measuring')
      header.classList.add('is-wide')
      menu.removeAttribute('popover')

      const fits = inner.scrollWidth <= inner.clientWidth
      isWideRef.current = fits

      if (fits) {
        menu.removeAttribute('popover')
        setIsMenuOpen(false)
      } else {
        lastCollapsedWidthRef.current = currentWidth
        header.classList.remove('is-wide')
        menu.setAttribute('popover', 'auto')
        if (wasOpen && typeof menu.showPopover === 'function') {
          menu.showPopover()
        }
      }

      requestAnimationFrame(() => {
        header.classList.remove('is-measuring')
      })
    }

    syncLayout(true)

    const observer = new ResizeObserver(() => {
      syncLayout(isWideRef.current)
    })
    observer.observe(header)
    observer.observe(menu)

    return () => observer.disconnect()
  }, [currentPlayer])

  useEffect(() => {
    const menu = menuRef.current
    if (!menu) return

    const handleToggle = (event: Event) => {
      const toggleEvent = event as ToggleEvent
      setIsMenuOpen(toggleEvent.newState === 'open')
    }

    menu.addEventListener('toggle', handleToggle)
    return () => menu.removeEventListener('toggle', handleToggle)
  }, [])

  useEffect(() => {
    const menu = menuRef.current
    if (menu && menu.matches(':popover-open') && typeof menu.hidePopover === 'function') {
      menu.hidePopover()
    }
  }, [location.pathname])

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `nav-link${isActive ? ' active' : ''}`

  return (
    <header ref={headerRef} className="site-header">
      <div ref={innerRef} className="header-inner">
        {/* Logo */}
        <Link
          to="/"
          className="inline-flex items-center gap-2.5 no-underline"
          aria-label="Eleven Point League — home"
        >
          <span className="logo-mark" aria-hidden="true">11</span>
          <span
            style={{
              fontSize: '0.9375rem',
              fontWeight: 700,
              letterSpacing: '-0.01em',
              color: 'black',
            }}
          >
            Eleven Point League
          </span>
        </Link>

        {/* Navigation */}
        <nav className="site-nav" aria-label="Primary">
          <button
            type="button"
            className="menu-button"
            popoverTarget="site-menu"
            popoverTargetAction="toggle"
            aria-controls="site-menu"
            aria-expanded={isMenuOpen}
            aria-label="Toggle navigation menu"
          >
            <svg
              aria-hidden="true"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
            <span>Menu</span>
          </button>

          <ul id="site-menu" ref={menuRef} className="site-menu" popover="auto">
            <li>
              <NavLink to="/" end className={navLinkClass}>
                Leaderboard
              </NavLink>
            </li>
            <li>
              <NavLink to="/matches" end className={navLinkClass}>
                Matches
              </NavLink>
            </li>
            <li>
              <NavLink to="/play" className={navLinkClass}>
                Play
              </NavLink>
            </li>

            {currentPlayer ? (
              <>
                <li>
                  <NavLink to={`/players/${currentPlayer.id}`} className={navLinkClass}>
                    {currentPlayer.name}
                  </NavLink>
                </li>
                {currentPlayer.role === 'admin' && (
                  <li>
                    <NavLink to="/admin" className={navLinkClass}>
                      Admin
                    </NavLink>
                  </li>
                )}
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      void signOut().then(() => navigate('/'))
                    }}
                    className="nav-link"
                    style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '0.25rem 0' }}
                  >
                    Sign out
                  </button>
                </li>
              </>
            ) : (
              <>
                <li>
                  <NavLink to="/signup" className={navLinkClass}>
                    Join Club
                  </NavLink>
                </li>
                <li>
                  <NavLink
                    to="/matches/new"
                    className={({ isActive }) =>
                      `nav-cta${isActive ? ' active' : ''}`
                    }
                  >
                    Record Match
                  </NavLink>
                </li>
                <li>
                  <NavLink to="/login" className={navLinkClass}>
                    Sign In
                  </NavLink>
                </li>
              </>
            )}

            {currentPlayer && (
              <li>
                <NavLink
                  to="/matches/new"
                  className={({ isActive }) =>
                    `nav-cta${isActive ? ' active' : ''}`
                  }
                >
                  Record Match
                </NavLink>
              </li>
            )}
          </ul>
        </nav>
      </div>
    </header>
  )
}
