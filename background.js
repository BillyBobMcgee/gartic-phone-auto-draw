// loads tenor and giphy links for the page, those sites don't let garticphone.com load them itself
const ALLOWED = /^https:\/\/([\w-]+\.)*(tenor|giphy)\.com\//

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || typeof msg.url !== 'string' || !ALLOWED.test(msg.url)) return reply({ ok: false })
  load(msg.url).then(reply, () => reply({ ok: false }))
  return true
})

async function load(url) {
  const r = await fetch(url)
  if (!r.ok) return { ok: false }
  const bytes = new Uint8Array(await r.arrayBuffer())
  let b64 = ''
  for (let i = 0; i < bytes.length; i += 0x8000) b64 += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return { ok: true, type: r.headers.get('content-type') || '', b64: btoa(b64) }
}
