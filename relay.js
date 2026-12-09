// content.js runs in the page and can't reach the extension, this passes its link requests
// to background.js and the answers back
document.documentElement.dataset.autodraw = 'ext'

window.addEventListener('message', async e => {
  const d = e.data
  if (e.source !== window || !d || d.autodraw !== 'get') return
  let res
  try {
    res = await chrome.runtime.sendMessage({ url: d.url })
  } catch {}
  const answer = { autodraw: 'got', id: d.id, ok: false }
  if (res && res.ok) {
    answer.ok = true
    answer.type = res.type
    answer.buf = Uint8Array.from(atob(res.b64), c => c.charCodeAt(0)).buffer
  }
  window.postMessage(answer, location.origin)
})
