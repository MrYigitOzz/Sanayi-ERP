import { CalendarDays, Check, ClipboardList, Package, Wrench, X } from 'lucide-react'
import { API } from '../lib/api'

export function StartupScreen() {
  return <main className="startup-screen"><div className="startup-card"><div className="brand-mark">S</div><div><strong>Servis360 açılıyor</strong><p>Servis hesabınız güvenli şekilde kontrol ediliyor.</p></div><span className="loading-spinner" /></div></main>
}

export function ConnectionScreen({ retry }: { retry: () => void }) {
  return <main className="startup-screen"><section className="connection-card"><div className="connection-icon"><Wrench size={24} /></div><span className="eyebrow text-eyebrow">SERVİS360 BAĞLANTISI</span><h1>Uygulama sunucusuna ulaşılamıyor</h1><p>Web arayüzü yüklendi ancak API henüz yanıt vermiyor. Docker Desktop’ı açın, motorun çalıştığını bekleyin ve proje klasöründe servisleri başlatın.</p><div className="connection-steps"><code>docker compose up --build</code><small>İlk kez açıyorsanız önce <code>Copy-Item .env.example .env</code> çalıştırın.</small></div><div className="connection-actions"><button className="button button-primary" onClick={retry}>Yeniden dene</button><a className="button button-light" href={`${API}/health`} target="_blank" rel="noreferrer">API durumunu aç</a></div><small className="connection-address">Web: http://localhost:8081 · API: http://localhost:8080</small></section></main>
}

export function NotificationPanel({ summary, close, onNavigate }: { summary: any; close: () => void; onNavigate: (key: string) => void }) {
  const items = [
    ...(summary?.awaitingApproval ? [{ key: 'orders', icon: <ClipboardList size={17} />, title: `${summary.awaitingApproval} iş emri müşteri onayı bekliyor`, detail: 'Teklifleri gözden geçirin.' }] : []),
    ...(summary?.lowStock ? [{ key: 'inventory', icon: <Package size={17} />, title: `${summary.lowStock} parçada stok seviyesi düşük`, detail: 'Stok seviyelerini kontrol edin; mal kabulü yakında kullanıma açılacak.' }] : []),
    ...(summary?.nextAppointments?.length ? [{ key: 'appointments', icon: <CalendarDays size={17} />, title: `${summary.nextAppointments.length} yaklaşan randevu`, detail: 'Servis takvimini görüntüleyin.' }] : []),
  ]
  return <div className="notification-panel"><div className="notification-head"><div><b>Bildirimler</b><small>Operasyon özetiniz</small></div><button aria-label="Bildirimleri kapat" onClick={close}><X size={17} /></button></div>{items.length ? items.map(item => <button className="notification-item" key={item.key} onClick={() => onNavigate(item.key)}><span>{item.icon}</span><span><b>{item.title}</b><small>{item.detail}</small></span></button>) : <div className="notification-empty"><Check size={18} /><b>Şimdilik her şey yolunda</b><small>Yeni bir işlem gerektiğinde burada göreceksiniz.</small></div>}</div>
}

