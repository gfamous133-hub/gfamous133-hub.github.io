import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// Finish Pi SDK initialization before rendering the login button.
// This keeps the later authenticate() call inside the user's click event.
async function bootstrap() {
  try {
    const sdkReady = (window as any).__PI_SDK_READY
    if (sdkReady && typeof sdkReady.then === 'function') {
      await sdkReady
    }
  } catch (error) {
    console.error('Pi SDK initialization failed:', error)
  }

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

void bootstrap()
