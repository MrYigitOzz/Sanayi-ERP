/**
 * Prints a standalone HTML document through a hidden iframe. Keeping the document
 * self-contained means the app layout and print styles never interfere with each other.
 */
export function printHtml(html: string) {
  const iframe = document.createElement('iframe')
  iframe.setAttribute('aria-hidden', 'true')
  iframe.title = 'Yazdırma çıktısı'
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;'
  document.body.appendChild(iframe)
  const win = iframe.contentWindow
  if (!win) { iframe.remove(); return }
  win.document.open()
  win.document.write(html)
  win.document.close()
  let cleaned = false
  const cleanup = () => {
    if (cleaned) return
    cleaned = true
    window.setTimeout(() => iframe.remove(), 500)
  }
  win.addEventListener('afterprint', cleanup)
  window.setTimeout(() => {
    win.focus()
    win.print()
    window.setTimeout(cleanup, 300000)
  }, 150)
}
