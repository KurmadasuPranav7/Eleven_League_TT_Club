import { createBrowserRouter, RouterProvider } from 'react-router'
import { AuthProvider } from './context/AuthContext'
import { RootLayout } from './layouts/RootLayout'
import { AdminPage } from './pages/AdminPage'
import { LeaderboardPage } from './pages/LeaderboardPage'
import { LoginPage } from './pages/LoginPage'
import { MatchesPage } from './pages/MatchesPage'
import { NewMatchPage } from './pages/NewMatchPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { PlayerProfilePage } from './pages/PlayerProfilePage'
import { PlayPage } from './pages/PlayPage'
import { PlaySessionPage } from './pages/PlaySessionPage'
import { SignUpPage } from './pages/SignUpPage'
import './league.css'

const router = createBrowserRouter([
  {
    path: '/',
    element: <RootLayout />,
    children: [
      { index: true, element: <LeaderboardPage /> },
      { path: 'signup', element: <SignUpPage /> },
      { path: 'login', element: <LoginPage /> },
      { path: 'matches', element: <MatchesPage /> },
      { path: 'matches/new', element: <NewMatchPage /> },
      { path: 'play', element: <PlayPage /> },
      { path: 'play/:id', element: <PlaySessionPage /> },
      { path: 'players/:id', element: <PlayerProfilePage /> },
      { path: 'admin', element: <AdminPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])

/**
 * Root application component providing authentication state and client-side routing.
 */
export default function App() {
  return (
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  )
}
