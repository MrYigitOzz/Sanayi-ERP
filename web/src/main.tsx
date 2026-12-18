import React, { Component, type ErrorInfo, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'

class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('Servis360 arayüz hatası', error, info.componentStack) }
  render() {
    if (this.state.failed) return <main className="startup-screen"><section className="connection-card"><div className="connection-icon">!</div><span className="eyebrow text-eyebrow">SERVİS360</span><h1>Arayüz başlatılamadı</h1><p>Sayfayı yenileyin. Sorun sürerse web uygulamasını ve API bağlantısını kontrol edin.</p><button className="button button-primary" onClick={() => window.location.reload()}>Sayfayı yenile</button></section></main>
    return this.props.children
  }
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><AppErrorBoundary><App /></AppErrorBoundary></React.StrictMode>)

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(error => console.warn('Servis çalışanı kaydedilemedi', error))
  })
}
