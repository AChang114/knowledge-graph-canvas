import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { applyTheme, useThemeStore } from './store/themeStore'
import './styles/index.css'

applyTheme(useThemeStore.getState().theme)

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
