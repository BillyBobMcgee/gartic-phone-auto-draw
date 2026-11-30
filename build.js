// Makes the Greasy Fork userscript and the Chrome Web Store zip from content.js.
//   node build.js
// The userscript is content.js with the comments taken out and a userscript header on top.

const fs = require('fs')
const path = require('path')
const { execSync } = require('child_process')

const dir = __dirname
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'))
const source = fs.readFileSync(path.join(dir, 'content.js'), 'utf8')

// comments that read fine to a person and are worth keeping in the userscript
const KEEP = [
  'gartic ignores synthetic mouse events',
  'the server starts dropping them'
]

function stripComments(code) {
  let out = ''
  let i = 0
  let last = '' // last character of code that wasn't whitespace, tells a regex from a division
  const templates = [] // brace depth for each template literal we're inside a ${ } of
  const regexCan = () => !last || /[(,=:[!&|?{};+\-*%<>~^]/.test(last) || /\b(return|typeof|case|do|else|in|of)$/.test(out.trimEnd())

  while (i < code.length) {
    const c = code[i]
    const n = code[i + 1]

    if (c === '/' && n === '/') {
      const end = code.indexOf('\n', i)
      const text = code.slice(i, end < 0 ? code.length : end)
      if (KEEP.some(k => text.includes(k))) out += text
      i = end < 0 ? code.length : end
      continue
    }
    if (c === '/' && n === '*') {
      i = code.indexOf('*/', i + 2) + 2
      continue
    }
    if (c === "'" || c === '"') {
      let j = i + 1
      while (code[j] !== c) j += code[j] === '\\' ? 2 : 1
      out += code.slice(i, j + 1)
      last = c
      i = j + 1
      continue
    }
    if (c === '`' || (c === '}' && templates.length && templates[templates.length - 1] === 0)) {
      if (c === '}') templates.pop()
      let j = i + 1
      for (;;) {
        if (code[j] === '\\') j += 2
        else if (code[j] === '`') break
        else if (code[j] === '$' && code[j + 1] === '{') break
        else j++
      }
      if (code[j] === '`') {
        out += code.slice(i, j + 1)
        i = j + 1
      } else {
        out += code.slice(i, j + 2)
        templates.push(0)
        i = j + 2
      }
      last = '`'
      continue
    }
    if (c === '/' && regexCan()) {
      let j = i + 1
      let cls = false
      while (cls || code[j] !== '/') {
        if (code[j] === '\\') j++
        else if (code[j] === '[') cls = true
        else if (code[j] === ']') cls = false
        j++
      }
      j++
      while (/[a-z]/i.test(code[j])) j++
      out += code.slice(i, j)
      last = '/'
      i = j
      continue
    }
    if (templates.length) {
      if (c === '{') templates[templates.length - 1]++
      if (c === '}') templates[templates.length - 1]--
    }
    out += c
    if (!/\s/.test(c)) last = c
    i++
  }

  return out
    .split('\n')
    .map(line => line.replace(/\s+$/, ''))
    .filter((line, k, all) => line || (all[k - 1] && all[k - 1].trim()))
    .join('\n')
    .replace(/\n\n(\s*\})/g, '\n$1')
}

const repo = manifest.homepage_url
const header = `// ==UserScript==
// @name         ${manifest.name}
// @namespace    ${repo}
// @version      ${manifest.version}
// @description  ${manifest.description}
// @author       BillyBobMcgee
// @match        https://garticphone.com/*
// @icon         ${repo.replace('github.com', 'raw.githubusercontent.com')}/main/icons/48.png
// @homepageURL  ${repo}
// @supportURL   ${repo}/issues
// @run-at       document-start
// @grant        GM_xmlhttpRequest
// @connect      tenor.com
// @connect      giphy.com
// @license      MIT
// ==/UserScript==
`

// the drawing code goes into the page itself, it has to reach the game's socket. the part that
// stays with the script manager fetches tenor / giphy links, which the page isn't allowed to load
const code = stripComments(source).trim()
if (!code.startsWith('(() => {') || !code.endsWith('})()')) throw new Error('content.js should be one (() => { ... })()')
const body = code.slice('(() => {'.length, -'})()'.length).replace(/^\n+|\n+$/g, '').split('\n').map(l => l ? '  ' + l : l).join('\n').replace(/\n{3,}/g, '\n\n')
const script = header + `
(() => {
  // the drawing has to run in the page itself so it can talk to the game
  const inject = () => {
    const page = document.createElement('script')
    page.textContent = \`(\${autodraw})()\`
    document.documentElement.append(page)
    page.remove()
  }
  if (document.documentElement) inject()
  else new MutationObserver((_, watch) => {
    if (!document.documentElement) return
    watch.disconnect()
    inject()
  }).observe(document, { childList: true })

  // tenor and giphy won't let the page load their links, so the script manager fetches them
  window.addEventListener('message', e => {
    const d = e.data
    if (!d || d.autodraw !== 'get' || !/^https:\\/\\/([\\w-]+\\.)*(tenor|giphy)\\.com\\//.test(d.url)) return
    const answer = r => window.postMessage({ autodraw: 'got', id: d.id, ...r }, location.origin)
    GM_xmlhttpRequest({
      method: 'GET',
      url: d.url,
      responseType: 'arraybuffer',
      onload: r => answer(r.status === 200
        ? { ok: true, buf: r.response, type: (r.responseHeaders.match(/content-type:\\s*([^\\r\\n;]+)/i) || [])[1] || '' }
        : { ok: false }),
      onerror: () => answer({ ok: false }),
      ontimeout: () => answer({ ok: false })
    })
  })

  function autodraw() {
${body}
  }
})()
`
fs.mkdirSync(path.join(dir, 'dist'), { recursive: true })
const userscript = path.join(dir, 'dist', 'gartic-phone-auto-draw.user.js')
fs.writeFileSync(userscript, script)
console.log('wrote', path.relative(dir, userscript))

// the store wants a zip with manifest.json at the top
const zip = path.join(dir, 'dist', `chrome-extension-${manifest.version}.zip`)
const files = ['manifest.json', 'content.js', 'relay.js', 'background.js', 'icons', 'LICENSE']
try {
  fs.rmSync(zip, { force: true })
  if (process.platform === 'win32') {
    execSync(`powershell -NoProfile -Command "Compress-Archive -Path ${files.join(',')} -DestinationPath '${zip}'"`, { cwd: dir })
  } else {
    execSync(`zip -qr "${zip}" ${files.join(' ')}`, { cwd: dir })
  }
  console.log('wrote', path.relative(dir, zip))
} catch {
  console.log("couldn't zip, zip manifest.json, content.js and icons/ yourself for the store")
}
