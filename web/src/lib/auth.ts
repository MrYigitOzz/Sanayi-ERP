export function inviteKindFromUrl(): 'portal' | 'team' | null {
  const query = new URLSearchParams(window.location.search)
  return query.get('portalInvite') ? 'portal' : query.get('teamInvite') ? 'team' : null
}
export function platformLoginAvailable() {
  const configured = import.meta.env.VITE_SHOW_PLATFORM_LOGIN
  if (configured === 'true') return true
  if (configured === 'false') return false
  const host = window.location.hostname.toLowerCase()
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.local')
    || /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host)
}

