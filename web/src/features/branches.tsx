import { useState, type FormEvent } from 'react'
import { api } from '../lib/api'
import type { Act } from '../lib/feedback'
import { Empty, FieldLabel, Modal } from '../components/ui'

export function BranchesPanel({ branches, canManage, onAdd, onEdit }: { branches: any[]; canManage: boolean; onAdd: () => void; onEdit: (branch: any) => void }) {
  return <section className="panel table-panel branch-panel">
    <div className="panel-head"><div><h2>Şubeler <span className="count-pill">{branches.length}</span></h2><p>İş emirleri, randevular ve kasa seçili şubeye göre tutulur</p></div>{canManage && <button type="button" className="button button-primary button-small" onClick={onAdd}>＋ Şube ekle</button>}</div>
    {branches.length ? <div className="branch-grid">{branches.map(branch => <div className={`branch-card${branch.isActive ? '' : ' is-off'}`} key={branch.id}>
      <div className="branch-card-head"><b>{branch.name}</b>{branch.isDefault && <span className="plan-limit-chip">Varsayılan</span>}{!branch.isActive && <span className="platform-lifecycle-chip lifecycle-closed">Kapalı</span>}</div>
      <small>{[branch.city, branch.district].filter(Boolean).join(' / ') || 'Adres girilmedi'}</small>
      <small>{branch.phone || 'Telefon yok'} · {branch.userCount} atanmış kullanıcı</small>
      {canManage && <button type="button" className="text-button" onClick={() => onEdit(branch)}>Düzenle</button>}
    </div>)}</div> : <Empty title="Şube yok" body="İlk şube kurulumda otomatik oluşturulur." />}
  </section>
}

export function BranchModal({ branch, close, onSubmit }: { branch: any | null; close: () => void; onSubmit: (payload: any) => Promise<boolean> }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    setBusy(true); setError('')
    const ok = await onSubmit({
      name: form.get('name'), city: form.get('city') || null, district: form.get('district') || null,
      addressLine: form.get('addressLine') || null, phone: form.get('phone') || null,
      isActive: branch ? form.get('isActive') === 'on' : true
    })
    setBusy(false)
    if (!ok) setError('Şube kaydedilemedi. Bilgileri kontrol edip tekrar deneyin; plan sınırı olabilir.')
  }
  return <Modal title={branch ? 'Şubeyi düzenle' : 'Yeni şube'} close={close}>
    <form className="modal-form" onSubmit={e => void submit(e)}>
      <div className="form-grid">
        <label className="span-two"><FieldLabel required>Şube adı</FieldLabel><input name="name" required maxLength={120} defaultValue={branch?.name || ''} placeholder="Örn. Kadıköy şubesi" /></label>
        <label>İl<input name="city" maxLength={80} defaultValue={branch?.city || ''} /></label>
        <label>İlçe<input name="district" maxLength={80} defaultValue={branch?.district || ''} /></label>
        <label className="span-two">Açık adres<input name="addressLine" maxLength={300} defaultValue={branch?.addressLine || ''} /></label>
        <label>Telefon<input name="phone" maxLength={32} defaultValue={branch?.phone || ''} /></label>
        {branch && <label className="checkbox-row"><input name="isActive" type="checkbox" defaultChecked={branch.isActive} /> Şube aktif</label>}
      </div>
      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Vazgeç</button><button className="button button-primary" disabled={busy}>{busy ? 'Kaydediliyor…' : branch ? 'Değişiklikleri kaydet' : 'Şubeyi oluştur'}</button></div>
    </form>
  </Modal>
}

export function MemberBranchesModal({ member, branches, close, act, onSaved }: { member: any; branches: any[]; close: () => void; act: Act; onSaved: () => void }) {
  const [busy, setBusy] = useState(false)
  if (!member) return null
  const assigned: string[] = member.branchIds || []
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    const branchIds = Array.from(event.currentTarget.querySelectorAll<HTMLInputElement>('input[name="branchIds"]:checked')).map(input => input.value)
    const saved = await act(() => api(`/team/${member.userId}/branches`, { method: 'PUT', body: JSON.stringify({ branchIds }) }), 'Şube erişimi güncellendi.')
    setBusy(false)
    if (saved) { onSaved(); close() }
  }
  return <Modal title={`${member.displayName} · şube erişimi`} close={close}>
    <form className="modal-form" onSubmit={e => void submit(e)}>
      <div className="inline-note"><span>i</span>Hiç şube seçilmezse kullanıcı tüm şubelere erişebilir. İşletme sahibi ve yöneticiler her zaman tüm şubeleri görür.</div>
      <div className="member-branch-list">{branches.map(branch => <label className="checkbox-row" key={branch.id}><input name="branchIds" type="checkbox" value={branch.id} defaultChecked={assigned.includes(branch.id)} /> {branch.name}{branch.isDefault ? ' · varsayılan' : ''}</label>)}</div>
      <div className="modal-actions"><button type="button" className="button button-light" onClick={close}>Vazgeç</button><button className="button button-primary" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Erişimi kaydet'}</button></div>
    </form>
  </Modal>
}
