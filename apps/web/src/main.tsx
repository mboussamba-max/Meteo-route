import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import Valeur from './Valeur.tsx'
import { nativeBoot } from './native'

const isValeur = location.pathname.replace(/\/$/, '') === '/valeur'
if (isValeur) document.getElementById('splash')?.remove()
nativeBoot()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isValeur ? <Valeur /> : <App />}
  </StrictMode>,
)
