import { Outlet } from 'react-router'
import { Navbar } from '../components/Navbar'
import { SetupRequired } from '../components/SetupRequired'
import { isSupabaseConfigured } from '../lib/supabase'

/**
 * Shared page shell: skip link, sticky navbar, semantic main, footer.
 */
export function RootLayout() {
  return (
    <div className="page-shell">
      <a href="#main" className="skip-link">Skip to content</a>
      <Navbar />
      <main id="main" tabIndex={-1} className="page-main">
        {isSupabaseConfigured ? <Outlet /> : <SetupRequired />}
      </main>
      <footer className="site-footer">
        <div className="site-footer__inner">
          <p className="site-footer__brand">Eleven Point League</p>
          <p className="site-footer__note">
            Eleven-point singles, tracked. Photographs via Wikimedia Commons, CC&nbsp;BY-SA&nbsp;4.0 / CC0.
          </p>
        </div>
      </footer>
    </div>
  )
}