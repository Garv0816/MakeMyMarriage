import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { Provider } from 'react-redux'
import { store } from './app/store'
import { Gate, SessionProvider } from './features/auth/Session'
import './styles.css'
const Home = lazy(() => import('./features/home/Home'))
const SignIn = lazy(() => import('./features/auth/SignIn'))
const Profile = lazy(() => import('./features/auth/Profile').then((m) => ({ default: m.Profile })))
const screen = (name) =>
  lazy(() => import('./features/weddings/Onboarding').then((m) => ({ default: m[name] })))
const WeddingEntry = screen('Entry'),
  Setup = screen('Setup'),
  Join = screen('Join')
const Wedding = lazy(() => import('./features/dashboard/Dashboard'))
const GuestInvite = lazy(() => import('./features/guests/GuestInvitePage'))

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Provider store={store}>
      <BrowserRouter>
        <SessionProvider>
          <Suspense fallback={<p role="status">Loading…</p>}>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/login" element={<SignIn />} />
              <Route path="/register" element={<SignIn register />} />
              <Route path="/join" element={<Join />} />
              <Route path="/guest" element={<GuestInvite />} />
              <Route element={<Gate />}>
                <Route path="/profile" element={<Profile />} />
                <Route path="/verify-email" element={<SignIn verify />} />
                <Route path="/verify-phone" element={<SignIn verify />} />
                <Route element={<Gate organizer />}>
                  <Route path="/onboarding" element={<WeddingEntry />} />
                  <Route path="/weddings" element={<WeddingEntry />} />
                  <Route path="/create" element={<Setup />} />
                  <Route path="/weddings/:id" element={<Wedding />} />
                  <Route path="/weddings/:id/:section" element={<Wedding />} />
                </Route>
              </Route>
              <Route path="*" element={<a href="/">Return home</a>} />
            </Routes>
          </Suspense>
        </SessionProvider>
      </BrowserRouter>
    </Provider>
  </StrictMode>,
)
