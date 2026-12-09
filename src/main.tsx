import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import Guide from './screens/Guide.tsx'
import { Analytics } from '@vercel/analytics/react'
import { lockPageZoom } from './noZoom.ts'
lockPageZoom()
// /parcours/<flight>: a hand-held trip for one real flight, shared by link (no onboarding, no tabs).
const guide = window.location.pathname.match(/^\/parcours\/([^/]+)\/?$/)
createRoot(document.getElementById('root')!).render(<StrictMode>{guide ? <Guide code={decodeURIComponent(guide[1])} /> : <App />}<Analytics /></StrictMode>)
