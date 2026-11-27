import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { CheckCircle2 } from 'lucide-react'
import { ExpertiseBadge } from '../components/ExpertiseBadge'
import { useAuth } from '../context/useAuth'
import {
  fetchAdminContacts,
  fetchPlayers,
  updatePlayerRole,
} from '../lib/clubApi'
import type { Player, PlayerRole } from '../types/club'

/**
 * Admin-only member directory: private telephone numbers and role management.
 */
export function AdminPage() {
  const { currentPlayer, refreshCurrentPlayer } = useAuth()
  const [players, setPlayers] = useState<Player[]>([])
  const [contacts, setContacts] = useState<Map<string, string>>(new Map())
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [updatingId, setUpdatingId] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (currentPlayer?.role !== 'admin') return

    let active = true
    Promise.all([fetchPlayers(), fetchAdminContacts()])
      .then(([p, c]) => {
        if (!active) return
        setPlayers(p)
        setContacts(c)
      })
      .catch((err: unknown) => {
        if (!active) return
        setError(err instanceof Error ? err.message : 'Could not load the member directory.')
      })
      .finally(() => {
        if (active) setLoaded(true)
      })

    return () => { active = false }
  }, [currentPlayer?.role, attempt])

  useEffect(() => {
    if (!notice) return
    const t = window.setTimeout(() => setNotice(null), 4500)
    return () => window.clearTimeout(t)
  }, [notice])

  const retry = () => {
    setError(null)
    setLoaded(false)
    setAttempt((a) => a + 1)
  }

  const loading = currentPlayer?.role === 'admin' && !loaded

  if (currentPlayer?.role !== 'admin') {
    return (
      <div className="lg-page">
        <div className="lg-gate">
          <h1 className="lg-h1">Admins only</h1>
          <p className="lg-lede">
            Telephone numbers and admin permissions are visible to club admins. Ask an admin if you need access.
          </p>
          <Link to="/" className="lg-btn lg-btn--primary">Back to standings</Link>
        </div>
      </div>
    )
  }

  const toggleRole = async (player: Player) => {
    const nextRole: PlayerRole = player.role === 'admin' ? 'member' : 'admin'
    setUpdatingId(player.id)
    setError(null)
    setNotice(null)
    try {
      await updatePlayerRole(player.id, nextRole)
      setPlayers((prev) => prev.map((p) => (p.id === player.id ? { ...p, role: nextRole } : p)))
      if (player.id === currentPlayer.id) {
        await refreshCurrentPlayer()
      }
      setNotice(
        nextRole === 'admin'
          ? `${player.name} is now an admin.`
          : `${player.name} is no longer an admin.`,
      )
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not update the role.')
    } finally {
      setUpdatingId(null)
    }
  }

  return (
    <div className="lg-page">
      <header className="lg-pagehead">
        <div>
          <h1 className="lg-h1">Member directory</h1>
          <p className="lg-sub">
            Every registered player with their private telephone number. Non-admins never see these.
          </p>
        </div>
        {!loading && !error && (
          <p className="lg-num" style={{ fontWeight: 800, fontSize: '1.5rem' }}>
            {players.length} <span className="lg-muted" style={{ fontFamily: 'var(--lg-body)', fontSize: '0.9375rem', fontWeight: 500 }}>members</span>
          </p>
        )}
      </header>

      {notice && (
        <div className="lg-alert lg-alert--success" role="status" style={{ marginBlockEnd: '1.5rem' }}>
          <CheckCircle2 width={18} height={18} aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div role="alert" className="lg-alert lg-alert--error" style={{ marginBlockEnd: '1.5rem' }}>
          <span>{error}</span>
          {!loaded || players.length === 0 ? (
            <button type="button" onClick={retry} className="lg-btn lg-btn--sm lg-alert__action">
              Try again
            </button>
          ) : null}
        </div>
      )}

      {loading ? (
        <div className="lg-skeleton" role="status">
          <span className="lg-sr">Loading directory…</span>
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="lg-skel" />
          ))}
        </div>
      ) : players.length === 0 && !error ? (
        <div className="lg-empty">
          <h2 className="lg-h2">No members yet</h2>
          <p className="lg-sub">Players show up here as soon as they sign up.</p>
        </div>
      ) : (
        <div tabIndex={0} role="region" aria-label="Member directory" className="lg-tablewrap">
          <table className="lg-table lg-stack">
            <thead>
              <tr>
                <th scope="col">Player</th>
                <th scope="col">Telephone</th>
                <th scope="col">Level</th>
                <th scope="col">Role</th>
                <th scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              {players.map((p) => (
                <tr key={p.id} className={p.id === currentPlayer.id ? 'is-you' : undefined}>
                  <th scope="row">
                    <Link to={`/players/${p.id}`} className="lg-player__name">{p.name}</Link>
                  </th>
                  <td data-label="Telephone">{contacts.get(p.id) ?? '—'}</td>
                  <td data-label="Level"><ExpertiseBadge level={p.expertise} /></td>
                  <td data-label="Role">
                    <span className={`lg-chip${p.role === 'admin' ? ' lg-chip--dark' : ''}`}>{p.role}</span>
                  </td>
                  <td className="lg-action">
                    <button
                      type="button"
                      disabled={updatingId === p.id}
                      onClick={() => void toggleRole(p)}
                      aria-label={p.role === 'admin' ? `Remove admin rights from ${p.name}` : `Make ${p.name} an admin`}
                      className={`lg-btn lg-btn--sm${p.role === 'admin' ? ' lg-btn--danger' : ''}`}
                    >
                      {updatingId === p.id ? 'Saving…' : p.role === 'admin' ? 'Remove admin' : 'Make admin'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}