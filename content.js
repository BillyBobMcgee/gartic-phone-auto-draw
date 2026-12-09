(() => {
  const GAME_COLORS = ['#000000', '#666666', '#0050CD', '#FFFFFF', '#AAAAAA', '#26C9FF', '#017420', '#990000', '#964112',
    '#11B03C', '#FF0013', '#FF7829', '#B0701C', '#99004E', '#CB5A57', '#FFC126', '#FF008F', '#FEAFA8']
  // grid cell size in canvas pixels, per style and detail level
  const CELL = {
    exact: { low: 12, mid: 8, high: 5, max: 3 },
    pixel: { low: 48, mid: 32, high: 24, max: 16 },
    sketch: { low: 16, mid: 12, high: 9, max: 7 },
    doodle: { low: 30, mid: 26, high: 22, max: 18 },
    scribble: { low: 22, mid: 16, high: 12, max: 9 }
  }
  const DOTS = { low: 9, mid: 7, high: 5, max: 4 } // halftone: dot spacing, in 3px cells
  const TILES = { low: 10, mid: 7, high: 5, max: 4 } // mosaic: tile size, in 4px cells
  // line styles: strokes per detail level, brush for main lines and for details, wobble in pixels
  const PEN = {
    sketch: { count: { low: 60, mid: 120, high: 200, max: 320 }, sizes: [12, 4], wobble: 2 },
    doodle: { count: { low: 20, mid: 35, high: 50, max: 70 }, sizes: [20, 20], wobble: 6 },
    outline: { count: { low: 60, mid: 120, high: 200, max: 320 }, sizes: [12, 4], wobble: 0 },
    scribble: { count: { low: 30, mid: 60, high: 100, max: 150 }, sizes: [7, 4], wobble: 3 }
  }
  const EDGE = { low: 6, mid: 5, high: 4, max: 3 } // canvas pixels per pixel of the edge map
  const WEAK = 90 // edges fainter than this are left out
  const GAP = 150 // ms between packets, the server starts dropping them past ~8 a second
  const MAX_RECTS = 10000
  const PREVIEW = 440
  const SEARCH = 'https://api.openverse.org/v1/images/' // free, no key, sends CORS headers

  let socket = null
  let turn = 0
  let stale = null // the canvas that was up when the turn changed, it's the last turn's
  let prefix = '42[2,7,'
  let strokeId = 100000 + Math.floor(Math.random() * 100000)

  // gartic ignores synthetic mouse events, so drawings go straight to the game socket
  function watch(ws, data) {
    if (typeof data !== 'string') return
    // a lone 5 is socket.io moving over to this socket, which it also does after a reconnect
    if (data === '5') socket = ws
    if (!data.startsWith('42[')) return
    socket = ws
    const ev = data.match(/^42\[(\d+),(7|11),/)
    if (ev) prefix = `42[${ev[1]},7,`
    const next = data.match(/"turnNum":(\d+)/)
    const own = data.match(/^42\[\d+,7,\{"t":(\d+)/)
    if (next) {
      turn = Number(next[1])
      stale = gameCanvas()
      autoKey = ''
    } else if (own) {
      turn = Number(own[1])
    }
  }

  const nativeSend = WebSocket.prototype.send
  const seen = new WeakSet()
  WebSocket.prototype.send = function (data) {
    if (!seen.has(this)) {
      seen.add(this)
      this.addEventListener('message', e => watch(this, e.data))
    }
    watch(this, data)
    return nativeSend.call(this, data)
  }

  const state = { style: 'exact', detail: 'mid', colors: '32', fit: 'fit', timing: 'spread', bgturn: 'skip', move: 'off', lang: 'auto', folded: false, dark: false, ...load() }
  let host, root, panel
  let source = null // the picture as loaded, or the gif frame on show
  let image = null // what gets drawn: source, with the background cut out when that's on
  let pictureId = 0 // bumps on a new picture only, not on gif frames
  let gif = null
  let switching = false // a gif frame is being decoded
  let view = { zoom: 1, x: 0, y: 0 }
  let current = null
  let drawing = false
  let undoing = false
  let total = 0 // steps in the drawing on the go
  let done = null // what got drawn this turn, so it can be taken back: { turn, ids }
  let bgPic = null // picked for the background turn of Animation games
  let fetching = false // looking up the prompt
  let found = null // turn the prompt's picture was found for
  let paused = false
  let at = 0 // step being drawn
  let warned = false
  let autoKey = ''
  let planTimer
  const search = { q: '', page: 0, auto: '' }
  let promptTurn = null
  let motion = null // Animation games: how far a still picture has moved on this turn
  let moveKey = ''
  let cam = null // the live selfie camera, while it's open

  const $ = s => root.querySelector(s)
  const sleep = ms => new Promise(r => setTimeout(r, ms))
  const say = text => { $('.msg').textContent = text }
  const gameCanvas = () => document.querySelector('.drawingContainer canvas')
  // the drawing screen's react props: turnNum, turnMax, animate, bgMode, previous...
  const screen = canvas => props(canvas, 'bgMode')
  const doneLocked = () => {
    const done = document.querySelector('.bottom .content-button button')
    return !!done && done.disabled
  }

  const REPO = 'https://github.com/BillyBobMcgee/gartic-phone-auto-draw'
  const STORE = 'https://chromewebstore.google.com/detail/jgkbbknnbdmoahkgnjohoflmdogmjedl'
  const GREASY = 'https://greasyfork.org/en/scripts/608334-auto-draw-for-gartic-phone'
  const DAY = 864e5

  const WORDS = {
    en: {
      drop: 'Drop / Paste / Click', dropTip: 'Drop, paste or click', remove: 'Remove', frameTip: 'Frame (Alt+, Alt+.)',
      find: 'Search, type, or paste a link', textTip: 'Draw this text or emoji', camTip: 'Take a selfie', searchTip: 'Search',
      exact: 'Exact', pixel: 'Pixel', sketch: 'Sketch', doodle: 'Doodle', line: 'Line', scribble: 'Scribble', dots: 'Dots', mosaic: 'Mosaic',
      detail: 'Detail', slow: 'Slow', slowTip: 'Take most of the round', over: 'Over', overTip: 'Only paint where the picture is',
      auto: 'Auto', autoTip: 'Draw when your turn starts', prompt: 'Prompt', promptTip: 'Search the prompt you got and use the top picture',
      colors: 'Colors', game: 'Game', fit: 'Fit', fitFit: 'Fit', fill: 'Fill', stretch: 'Stretch',
      frames: 'Frames', spread: 'Spread', perTurn: '1 / Turn', bg: 'BG', skip: 'Skip', same: 'Same', pick: 'Pick', picked: 'Picked',
      move: 'Move', moveTip: 'Animation games: moves a picture a bit more each turn', off: 'Off', slide: 'Slide', bounce: 'Bounce', zoom: 'Zoom', spin: 'Spin', shake: 'Shake',
      dither: 'Dither', ditherTip: 'Smoother gradients (Exact, Pixel)', cut: 'Cut BG', cutTip: 'Remove a plain background', lang: 'Lang',
      draw: 'Draw', pause: 'Pause', resume: 'Resume', paused: 'Paused', undo: 'Undo', undoTip: 'Take it back (Alt+Z)', stopTip: 'Stop', hideTip: 'Hide (Alt+H)',
      light: 'Light mode', dark: 'Dark mode', close: 'Close',
      rateText: "Enjoying Auto Draw? It's a free project made by one person, and ratings are how people find it. A quick one helps a lot!",
      rateIt: 'Rate It', later: 'Later', did: 'Already Did', chromeExt: 'Chrome Extension',
      loading: 'Loading…', cantLink: "Can't load that link, save it and drop the file in", isPage: "That's a page, copy the image address instead",
      cantRead: "Can't read that", cantFrame: "Can't read that frame", searching: 'Searching…', tooMany: 'Too many searches, wait a bit',
      noMore: 'No more', searchDown: 'Search is down', nothingFound: 'Nothing found', searchFailed: 'Search failed',
      bgSkipped: 'Background turn, skipped', tapCanvas: 'Tap the canvas', noImage: 'No image yet', notTurn: 'Not your turn',
      notConnected: 'Not connected, reload the page', tapOnce: 'Tap the canvas once, then draw', doneIn: 'Done in {s}s',
      stopped: 'Stopped', roundOver: 'Round over', lostConn: 'Lost connection', cantUndo: "Can't undo here", undone: 'Undone',
      camFail: "Couldn't open the camera", camHint: 'Click the picture to take it'
    },
    pt: {
      drop: 'Solte / Cole / Clique', dropTip: 'Solte, cole ou clique', remove: 'Remover', frameTip: 'Quadro (Alt+, Alt+.)',
      find: 'Busque, digite ou cole um link', textTip: 'Desenhar este texto ou emoji', camTip: 'Tirar uma selfie', searchTip: 'Buscar',
      exact: 'Exato', pixel: 'Pixel', sketch: 'Esboço', doodle: 'Rabisco', line: 'Linha', scribble: 'Riscado', dots: 'Pontos', mosaic: 'Mosaico',
      detail: 'Detalhe', slow: 'Lento', slowTip: 'Usa a maior parte da rodada', over: 'Sobre', overTip: 'Pinta só onde a imagem está',
      auto: 'Auto', autoTip: 'Desenha quando a sua vez começa', prompt: 'Frase', promptTip: 'Busca a frase que você recebeu e usa a primeira imagem',
      colors: 'Cores', game: 'Jogo', fit: 'Ajuste', fitFit: 'Caber', fill: 'Preencher', stretch: 'Esticar',
      frames: 'Quadros', spread: 'Espalhar', perTurn: '1 / Turno', bg: 'Fundo', skip: 'Pular', same: 'Mesma', pick: 'Escolher', picked: 'Escolhida',
      move: 'Mover', moveTip: 'Jogos de Animação: move a imagem um pouco a cada turno', off: 'Não', slide: 'Deslizar', bounce: 'Quicar', zoom: 'Zoom', spin: 'Girar', shake: 'Tremer',
      dither: 'Pontilhar', ditherTip: 'Degradês mais suaves (Exato, Pixel)', cut: 'Tirar fundo', cutTip: 'Remove um fundo liso', lang: 'Idioma',
      draw: 'Desenhar', pause: 'Pausar', resume: 'Continuar', paused: 'Pausado', undo: 'Desfazer', undoTip: 'Desfazer (Alt+Z)', stopTip: 'Parar', hideTip: 'Esconder (Alt+H)',
      light: 'Modo claro', dark: 'Modo escuro', close: 'Fechar',
      rateText: 'Curtindo o Auto Draw? É um projeto gratuito feito por uma pessoa só, e as avaliações ajudam outras pessoas a encontrá-lo. Uma avaliação rápida ajuda muito!',
      rateIt: 'Avaliar', later: 'Depois', did: 'Já avaliei', chromeExt: 'Extensão do Chrome',
      loading: 'Carregando…', cantLink: 'Não deu para abrir esse link, salve a imagem e solte o arquivo aqui', isPage: 'Isso é uma página, copie o endereço da imagem',
      cantRead: 'Não deu para ler isso', cantFrame: 'Não deu para ler esse quadro', searching: 'Buscando…', tooMany: 'Muitas buscas, espere um pouco',
      noMore: 'Não há mais', searchDown: 'A busca está fora do ar', nothingFound: 'Nada encontrado', searchFailed: 'A busca falhou',
      bgSkipped: 'Turno de fundo, pulado', tapCanvas: 'Toque na tela', noImage: 'Nenhuma imagem ainda', notTurn: 'Não é a sua vez',
      notConnected: 'Sem conexão, recarregue a página', tapOnce: 'Toque na tela uma vez e depois desenhe', doneIn: 'Pronto em {s}s',
      stopped: 'Parado', roundOver: 'A rodada acabou', lostConn: 'Conexão perdida', cantUndo: 'Não dá para desfazer aqui', undone: 'Desfeito',
      camFail: 'Não deu para abrir a câmera', camHint: 'Clique na imagem para tirar a foto'
    },
    es: {
      drop: 'Suelta / Pega / Haz clic', dropTip: 'Suelta, pega o haz clic', remove: 'Quitar', frameTip: 'Cuadro (Alt+, Alt+.)',
      find: 'Busca, escribe o pega un enlace', textTip: 'Dibujar este texto o emoji', camTip: 'Tomar una selfie', searchTip: 'Buscar',
      exact: 'Exacto', pixel: 'Píxel', sketch: 'Boceto', doodle: 'Garabato', line: 'Línea', scribble: 'Rayado', dots: 'Puntos', mosaic: 'Mosaico',
      detail: 'Detalle', slow: 'Lento', slowTip: 'Usa casi toda la ronda', over: 'Encima', overTip: 'Solo pinta donde está la imagen',
      auto: 'Auto', autoTip: 'Dibuja cuando empieza tu turno', prompt: 'Frase', promptTip: 'Busca la frase que te tocó y usa la primera imagen',
      colors: 'Colores', game: 'Juego', fit: 'Ajuste', fitFit: 'Encajar', fill: 'Llenar', stretch: 'Estirar',
      frames: 'Cuadros', spread: 'Repartir', perTurn: '1 / Turno', bg: 'Fondo', skip: 'Saltar', same: 'Igual', pick: 'Elegir', picked: 'Elegida',
      move: 'Mover', moveTip: 'Juegos de Animación: mueve la imagen un poco cada turno', off: 'No', slide: 'Deslizar', bounce: 'Rebotar', zoom: 'Zoom', spin: 'Girar', shake: 'Temblar',
      dither: 'Tramado', ditherTip: 'Degradados más suaves (Exacto, Píxel)', cut: 'Quitar fondo', cutTip: 'Quita un fondo liso', lang: 'Idioma',
      draw: 'Dibujar', pause: 'Pausar', resume: 'Seguir', paused: 'Pausado', undo: 'Deshacer', undoTip: 'Deshacer (Alt+Z)', stopTip: 'Detener', hideTip: 'Ocultar (Alt+H)',
      light: 'Modo claro', dark: 'Modo oscuro', close: 'Cerrar',
      rateText: '¿Te gusta Auto Draw? Es un proyecto gratuito hecho por una sola persona, y las reseñas ayudan a que otros lo encuentren. ¡Una rápida ayuda mucho!',
      rateIt: 'Calificar', later: 'Más tarde', did: 'Ya lo hice', chromeExt: 'Extensión de Chrome',
      loading: 'Cargando…', cantLink: 'No se pudo abrir ese enlace, guarda la imagen y suelta el archivo aquí', isPage: 'Eso es una página, copia la dirección de la imagen',
      cantRead: 'No se pudo leer eso', cantFrame: 'No se pudo leer ese cuadro', searching: 'Buscando…', tooMany: 'Demasiadas búsquedas, espera un poco',
      noMore: 'No hay más', searchDown: 'La búsqueda no funciona ahora', nothingFound: 'No se encontró nada', searchFailed: 'La búsqueda falló',
      bgSkipped: 'Turno de fondo, saltado', tapCanvas: 'Toca el lienzo', noImage: 'Aún no hay imagen', notTurn: 'No es tu turno',
      notConnected: 'Sin conexión, recarga la página', tapOnce: 'Toca el lienzo una vez y luego dibuja', doneIn: 'Listo en {s}s',
      stopped: 'Detenido', roundOver: 'Se acabó la ronda', lostConn: 'Se perdió la conexión', cantUndo: 'Aquí no se puede deshacer', undone: 'Deshecho',
      camFail: 'No se pudo abrir la cámara', camHint: 'Haz clic en la imagen para tomar la foto'
    }
  }

  // Auto follows the language picked in the game, then the browser's
  function language() {
    if (WORDS[state.lang]) return state.lang
    const code = (document.documentElement.lang || navigator.language || 'en').slice(0, 2).toLowerCase()
    return WORDS[code] ? code : 'en'
  }

  function t(key, vars) {
    let text = WORDS[language()][key] ?? WORDS.en[key] ?? key
    for (const k in vars) text = text.replace(`{${k}}`, vars[k])
    return text
  }

  // fills in every data-t (text), data-tt (tooltip) and data-tp (placeholder) in the panel
  function translate() {
    root.querySelectorAll('[data-t]').forEach(el => { el.textContent = t(el.dataset.t) })
    root.querySelectorAll('[data-tt]').forEach(el => { el.title = t(el.dataset.tt) })
    root.querySelectorAll('[data-tp]').forEach(el => { el.placeholder = t(el.dataset.tp) })
    if (!drawing) progress(0, 0)
    refresh()
  }
  const ICON = {
    sun: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    moon: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/></svg>',
    min: '<svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg>',
    open: '<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>',
    search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/></svg>',
    x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    text: '<svg viewBox="0 0 24 24"><path d="M4 7V5h12v2M10 5v14M7 19h6M15 13v-2h6v2M18 11v8M16.5 19h3"/></svg>',
    undo: '<svg viewBox="0 0 24 24"><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>',
    cam: '<svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
    pic: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="1"/><circle cx="9" cy="10" r="2"/><path d="m3 18 5-5 4 4 3-3 6 6"/></svg>'
  }

  function mount() {
    host = document.createElement('div')
    root = host.attachShadow({ mode: 'open' })
    root.innerHTML = `<style>${CSS}</style>
      <div class="panel">
        <div class="bar">
          <b><mark>Auto</mark>Draw</b>
          <span class="ver">V3</span>
          <button class="mini"></button>
          <button class="icon theme"></button>
          <button class="icon fold" data-tt="hideTip"></button>
        </div>
        <div class="body">
          <div class="stage">
            <label class="drop" data-tt="dropTip">
              <input type="file" accept="image/*,video/*" hidden>
              <canvas></canvas>
              <span>${ICON.pic}<i data-t="drop"></i></span>
            </label>
            <video class="cam" muted playsinline data-tt="camHint"></video>
            <b class="count"></b>
            <button class="icon clear" data-tt="remove">${ICON.x}</button>
            <div class="frames" data-tt="frameTip"><button data-step="-1">‹</button><b></b><button data-step="1">›</button></div>
            <div class="info"></div>
          </div>
          <form class="find">
            <input data-tp="find" spellcheck="false" autocomplete="off">
            <button type="button" class="icon text" data-tt="textTip">${ICON.text}</button>
            <button type="button" class="icon selfie" data-tt="camTip">${ICON.cam}</button>
            <button class="icon" data-tt="searchTip">${ICON.search}</button>
          </form>
          <div class="results"></div>
          ${option('style', '', [['exact', 'exact'], ['pixel', 'pixel'], ['sketch', 'sketch'], ['doodle', 'doodle'], ['outline', 'line'], ['scribble', 'scribble'], ['dots', 'dots'], ['mosaic', 'mosaic']])}
          <div class="row">
            <div class="seg bars" data-key="detail" data-tt="detail">
              <button data-value="low"><i></i></button><button data-value="mid"><i></i></button><button data-value="high"><i></i></button><button data-value="max"><i></i></button>
            </div>
            <div class="seg flags">
              <button data-flag="slow" data-t="slow" data-tt="slowTip"></button>
              <button data-flag="over" data-t="over" data-tt="overTip"></button>
              <button data-flag="auto" data-t="auto" data-tt="autoTip"></button>
              <button data-flag="ask" data-t="prompt" data-tt="promptTip"></button>
            </div>
          </div>
          <div class="more">
            ${option('colors', 'colors', [['game', 'game'], ['16', '16'], ['32', '32'], ['64', '64']])}
            ${option('fit', 'fit', [['fit', 'fitFit'], ['fill', 'fill'], ['stretch', 'stretch']])}
            ${option('timing', 'frames', [['spread', 'spread'], ['frame', 'perTurn']])}
            ${option('bgturn', 'bg', [['skip', 'skip'], ['same', 'same'], ['pick', 'pick']])}
            ${option('move', 'move', [['off', 'off'], ['slide', 'slide'], ['bounce', 'bounce'], ['zoom', 'zoom'], ['spin', 'spin'], ['shake', 'shake']])}
            <input class="bgfile" type="file" accept="image/*" hidden>
            <span></span>
            <div class="seg flags">
              <button data-flag="dither" data-t="dither" data-tt="ditherTip"></button>
              <button data-flag="cut" data-t="cut" data-tt="cutTip"></button>
            </div>
            ${option('lang', 'lang', [['auto', 'Auto'], ['en', 'EN'], ['pt', 'PT'], ['es', 'ES']])}
          </div>
          <div class="act">
            <button class="go"><span></span><i></i></button>
            <button class="icon undo" data-tt="undoTip">${ICON.undo}</button>
            <button class="icon stop" data-tt="stopTip">${ICON.x}</button>
          </div>
          <div class="msg"></div>
          <div class="rate">
            <p data-t="rateText"></p>
            <div>
              <button class="rate-go" data-t="rateIt"></button>
              <button class="rate-later" data-t="later"></button>
              <button class="rate-did" data-t="did"></button>
            </div>
          </div>
          <div class="links">
            <a href="${REPO}" target="_blank" rel="noopener">GitHub</a>
            <a href="${STORE}" target="_blank" rel="noopener" data-t="chromeExt"></a>
          </div>
        </div>
      </div>`
    document.body.append(host)
    panel = $('.panel')

    const input = $('.drop input')
    input.onchange = () => {
      useBlob(input.files[0])
      input.value = ''
    }

    const drop = $('.drop')
    drop.ondragover = e => {
      e.preventDefault()
      drop.classList.add('over')
    }
    drop.ondragleave = () => drop.classList.remove('over')
    drop.ondrop = e => {
      e.preventDefault()
      drop.classList.remove('over')
      const file = [...e.dataTransfer.files].find(f => /^(image|video)\//.test(f.type))
      if (file) return useBlob(file)
      // an image dragged out of another tab comes as a link
      const url = (e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain')).split('\n')[0].trim()
      if (isUrl(url)) loadUrl(url)
    }

    // drag the preview to move the image, scroll to resize it. a plain click still opens the picker
    let moved = false
    drop.onpointerdown = e => {
      if (!image || drawing || e.button) return
      const r = drop.getBoundingClientRect()
      let x = e.clientX
      let y = e.clientY
      moved = false
      drop.setPointerCapture(e.pointerId)
      drop.onpointermove = m => {
        if (!moved && Math.hypot(m.clientX - x, m.clientY - y) < 4) return
        moved = true
        view.x += (m.clientX - x) / r.width
        view.y += (m.clientY - y) / r.height
        x = m.clientX
        y = m.clientY
        rough()
      }
      drop.onpointerup = () => {
        drop.onpointermove = null
        if (moved) replan()
      }
    }
    drop.onclick = e => {
      if (moved) e.preventDefault()
      moved = false
    }
    drop.addEventListener('wheel', e => {
      if (!image || drawing) return
      e.preventDefault()
      view.zoom = Math.max(0.2, Math.min(8, view.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)))
      rough()
      replan()
    }, { passive: false })
    drop.ondblclick = e => {
      if (!image || drawing) return
      e.preventDefault()
      view = { zoom: 1, x: 0, y: 0 }
      replan()
    }

    $('.clear').onclick = () => {
      if (cam) return stopCam()
      if (drawing) return
      if (gif) gif.close()
      gif = source = image = current = null
      panel.classList.remove('has')
      refresh()
      say('')
    }

    window.addEventListener('paste', e => {
      const target = e.composedPath()[0]
      if (target && target.closest && target.closest('input, textarea, [contenteditable="true"]')) return
      const file = [...e.clipboardData.files].find(f => /^(image|video)\//.test(f.type))
      if (file) return useBlob(file)
      const text = e.clipboardData.getData('text').trim()
      if (isUrl(text)) loadUrl(text)
    })

    const box = $('.find input')
    $('.find').onsubmit = e => {
      e.preventDefault()
      const q = box.value.trim()
      if (!q) return box.focus()
      if (isUrl(q)) return loadUrl(q)
      runSearch(q)
    }
    box.onkeydown = e => {
      e.stopPropagation() // keep the game's own shortcuts out of the search box
      if (e.key === 'Escape') closeResults()
    }
    box.onkeyup = box.onkeypress = e => e.stopPropagation()
    $('.find .text').onclick = () => {
      const text = box.value.trim().split(/\s+/).join(' ')
      if (!text) return box.focus()
      if (drawing) return
      textPicture(text).then(bmp => {
        const frames = typingFrames(text)
        if (frames) frames.first = bmp
        usePicture(bmp, frames)
      })
    }
    $('.find .selfie').onclick = selfie
    $('.cam').onclick = selfie
    $('.results').onclick = e => {
      if (e.target.closest('.close')) return closeResults()
      const b = e.target.closest('[data-src]')
      if (!b || drawing) return
      root.querySelectorAll('.results .on').forEach(x => x.classList.remove('on'))
      b.classList.add('on')
      loadUrl(b.dataset.src)
    }

    root.querySelectorAll('.seg').forEach(seg => {
      seg.onclick = e => {
        const b = e.target.closest('button')
        if (!b || drawing) return
        const key = b.dataset.flag || seg.dataset.key
        if (b.dataset.flag) state[key] = !state[key]
        else state[key] = b.dataset.value
        if (key === 'bgturn' && b.dataset.value === 'pick') $('.bgfile').click()
        if (key === 'fit') view = { zoom: 1, x: 0, y: 0 }
        if (key === 'timing' && gif) gif.synced = null
        if (key === 'move') moveKey = null
        if (key === 'lang') translate()
        save()
        refresh()
        if (key === 'cut') process()
        else replan()
      }
    })

    $('.frames').onclick = e => step(Number(e.target.dataset.step))
    $('.bgfile').onchange = async e => {
      const file = e.target.files[0]
      e.target.value = ''
      try {
        if (file) bgPic = await createImageBitmap(file)
      } catch {
        say(t('cantRead'))
      }
      refresh()
    }

    $('.theme').onclick = () => {
      state.dark = !state.dark
      save()
      refresh()
    }
    $('.fold').onclick = fold
    $('.go').onclick = $('.mini').onclick = toggle
    $('.stop').onclick = () => { drawing = false }
    $('.undo').onclick = undo
    $('.rate-go').onclick = () => {
      // relay.js marks the page when this is the extension, otherwise it's the userscript
      const ext = document.documentElement.dataset.autodraw === 'ext'
      window.open(ext ? STORE + '/reviews' : GREASY + '/feedback', '_blank', 'noopener')
      rated(true)
    }
    $('.rate-later').onclick = () => rated(false)
    $('.rate-did').onclick = () => rated(true)
    if (!state.since) {
      state.since = Date.now()
      save()
    }

    window.addEventListener('keydown', e => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return
      const act = { KeyA: toggle, KeyZ: undo, KeyH: fold, Comma: () => step(-1), Period: () => step(1) }[e.code]
      if (!act) return
      e.preventDefault()
      e.stopPropagation()
      act()
    }, true)

    const bar = $('.bar')
    bar.onpointerdown = e => {
      if (e.target.closest('button, a')) return
      const r = host.getBoundingClientRect()
      const dx = e.clientX - r.left
      const dy = e.clientY - r.top
      bar.setPointerCapture(e.pointerId)
      bar.onpointermove = m => place(m.clientX - dx, m.clientY - dy)
      bar.onpointerup = () => {
        bar.onpointermove = null
        save()
      }
    }
    window.addEventListener('resize', () => place(state.left, state.top))

    translate()
    // the game can switch language without a reload
    new MutationObserver(() => { if (state.lang === 'auto') translate() }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] })
    place(state.left ?? innerWidth - 250, state.top ?? 16)
    setInterval(tick, 400)
  }

  function option(key, label, choices) {
    const buttons = choices.map(([value, text]) => WORDS.en[text]
      ? `<button data-value="${value}" data-t="${text}"></button>`
      : `<button data-value="${value}">${text}</button>`).join('')
    if (!label) return `<div class="seg" data-key="${key}">${buttons}</div>`
    return `<span data-t="${label}"${WORDS.en[key + 'Tip'] ? ` data-tt="${key}Tip"` : ''}></span><div class="seg" data-key="${key}">${buttons}</div>`
  }

  function refresh() {
    root.querySelectorAll('.seg button').forEach(b => {
      const key = b.parentNode.dataset.key
      b.classList.toggle('on', b.dataset.flag ? !!state[b.dataset.flag] : state[key] === b.dataset.value)
    })
    // detail bars light up to the level picked
    const levels = ['low', 'mid', 'high', 'max']
    root.querySelectorAll('.bars button').forEach((b, i) => b.classList.toggle('lit', i <= levels.indexOf(state.detail)))
    panel.dataset.style = state.style
    panel.classList.toggle('folded', !!state.folded)
    panel.classList.toggle('dark', !!state.dark)
    $('.theme').innerHTML = state.dark ? ICON.sun : ICON.moon
    $('.theme').title = t(state.dark ? 'light' : 'dark')
    panel.classList.toggle('gif', !!gif)
    if (gif) $('.frames b').textContent = `${gif.at + 1}/${gif.count}`
    $('[data-key=bgturn] [data-value=pick]').textContent = t(bgPic ? 'picked' : 'pick')
    panel.classList.toggle('camming', !!cam)
    $('.fold').innerHTML = state.folded ? ICON.open : ICON.min
    requestAnimationFrame(() => place(state.left, state.top))
  }

  function place(x, y) {
    const r = host.getBoundingClientRect()
    state.left = Math.max(0, Math.min(innerWidth - r.width, x))
    state.top = Math.max(0, Math.min(innerHeight - r.height, y))
    host.style.left = state.left + 'px'
    host.style.top = state.top + 'px'
  }

  function load() {
    try {
      return JSON.parse(localStorage.getItem('autodraw')) || {}
    } catch {
      return {}
    }
  }

  function save() {
    try {
      localStorage.setItem('autodraw', JSON.stringify(state))
    } catch {}
  }

  // asks for a rating only once it's been useful for a while: 10 finished drawings and 3 days
  // after first use. Later waits a week, it asks three times at most, and never again once
  // rated or already done. nothing is unlocked by rating, it's just a request
  function maybeAsk() {
    const r = state.rate || {}
    const now = Date.now()
    const due = !r.done && (state.uses || 0) >= 10 && now - (state.since || now) >= 3 * DAY && now >= (r.next || 0) && (r.later || 0) < 3
    panel.classList.toggle('ask', due)
    // the first time it's just Rate It and Later, after that Already Did shows up too
    panel.classList.toggle('ask-again', (r.later || 0) > 0)
  }

  function rated(done) {
    const r = state.rate = state.rate || {}
    if (done) r.done = true
    else {
      r.later = (r.later || 0) + 1
      r.next = Date.now() + 7 * DAY
    }
    save()
    panel.classList.remove('ask')
  }

  function fold() {
    state.folded = !state.folded
    save()
    refresh()
  }

  const isUrl = s => /^(https?:\/\/\S+|data:image\/\S+)$/i.test(s)

  async function loadUrl(url, hops = 0) {
    if (drawing) return false
    say(t('loading'))
    const blob = await grab(url)
    if (!blob) {
      say(t('cantLink'))
      return false
    }
    if (/^text\//.test(blob.type) || (!blob.type && /^\s*</.test(await blob.slice(0, 64).text()))) {
      const media = hops < 2 && pictureIn(await blob.text(), url)
      if (media) return loadUrl(media, hops + 1)
      say(t('isPage'))
      return false
    }
    return useBlob(blob)
  }

  async function grab(url) {
    try {
      const r = await fetch(url)
      if (r.ok) return await r.blob()
    } catch {}
    return helper(url)
  }

  // the extension's background script (or the userscript manager) can load pages this one can't
  function helper(url) {
    return new Promise(ok => {
      const id = Math.random().toString(36).slice(2)
      const done = blob => {
        removeEventListener('message', listen)
        clearTimeout(timer)
        ok(blob)
      }
      const listen = e => {
        const d = e.data
        if (!d || d.autodraw !== 'got' || d.id !== id) return
        done(d.ok ? new Blob([d.buf], { type: d.type || '' }) : null)
      }
      const timer = setTimeout(() => done(null), 15000)
      addEventListener('message', listen)
      postMessage({ autodraw: 'get', id, url }, location.origin)
    })
  }

  // the gif on a share page, from its preview tags
  function pictureIn(html, base) {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const found = ['meta[property="og:image"]', 'meta[name="twitter:image"]', 'link[rel="image_src"]', 'meta[property="og:video"]']
      .map(sel => doc.querySelector(sel))
      .map(el => el && (el.getAttribute('content') || el.getAttribute('href')))
      .filter(Boolean)
      .map(u => new URL(u, base).href)
    return found.find(u => /\.(gif|webp)(\?|$)/i.test(u)) || found[0]
  }

  // what the file really is, links don't always say
  function sniff(buf) {
    const b = new Uint8Array(buf, 0, Math.min(12, buf.byteLength))
    const s = String.fromCharCode(...b)
    if (s.startsWith('GIF8')) return 'image/gif'
    if (s.startsWith('RIFF') && s.slice(8, 12) === 'WEBP') return 'image/webp'
    if (b[0] === 0x89 && s.slice(1, 4) === 'PNG') return 'image/png'
    if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg'
    if (s.slice(4, 8) === 'ftyp') return 'video/mp4'
    if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video/webm'
    return ''
  }

  async function useBlob(blob) {
    if (!blob || drawing) return
    let next = null
    let bmp
    try {
      const buf = await blob.arrayBuffer()
      const type = sniff(buf) || blob.type
      if (type.startsWith('video/')) next = await videoFrames(new Blob([buf], { type }))
      else next = await imageFrames(buf, type)
      bmp = next ? await next.frame(0) : await createImageBitmap(new Blob([buf], { type }))
    } catch {
      if (next) next.close()
      say(t('cantRead'))
      return false
    }
    if (next) next.first = bmp
    await usePicture(bmp, next)
    return true
  }

  async function usePicture(bmp, frames) {
    if (drawing) return
    if (gif) gif.close()
    gif = frames
    pictureId++
    view = { zoom: 1, x: 0, y: 0 }
    panel.classList.add('has')
    say('')
    await setSource(bmp)
  }

  // words or emoji as a picture, as big as fits on the canvas
  // text across Animation turns: each frame shows a few more letters, in the same place
  function typingFrames(text) {
    const chars = [...new Intl.Segmenter().segment(text)].map(x => x.segment)
    if (chars.length < 2) return null
    return {
      count: chars.length, at: chars.length - 1, synced: null, typing: true,
      frame: i => textPicture(text, chars.slice(0, i + 1).join('')),
      close() {}
    }
  }

  // shown: how much of the text to draw, it's laid out for all of it so letters don't move
  async function textPicture(text, shown = text) {
    const W = 1516
    const H = 848
    const c = new OffscreenCanvas(W, H)
    const ctx = c.getContext('2d')
    const font = size => `800 ${size}px "Segoe UI", "Arial Black", system-ui, sans-serif, "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji"`
    const words = text.split(/\s+/)
    let size = 420
    let lines
    for (; size > 16; size = Math.floor(size * 0.9)) {
      ctx.font = font(size)
      lines = []
      let line = ''
      for (const w of words) {
        const next = line ? line + ' ' + w : w
        if (line && ctx.measureText(next).width > W * 0.9) {
          lines.push(line)
          line = w
        } else line = next
      }
      lines.push(line)
      if (lines.length * size * 1.15 <= H * 0.85 && lines.every(l => ctx.measureText(l).width <= W * 0.9)) break
    }
    ctx.fillStyle = '#000'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    const top = H / 2 - (lines.length - 1) * size * 1.15 / 2
    let left = shown.length
    lines.forEach((l, i) => {
      if (left > 0) ctx.fillText(l.slice(0, left), (W - ctx.measureText(l).width) / 2, top + i * size * 1.15)
      left -= l.length + 1
    })
    return createImageBitmap(c)
  }

  // gifs, animated webp and apng, frame by frame. null for a still picture
  async function imageFrames(buf, type) {
    if (!window.ImageDecoder || !/gif|webp|png|avif/.test(type) || !await ImageDecoder.isTypeSupported(type)) return null
    const dec = new ImageDecoder({ data: buf, type })
    await dec.tracks.ready
    // the frame count is only final once the whole file has been read
    await dec.completed.catch(() => {})
    const count = dec.tracks.selectedTrack ? dec.tracks.selectedTrack.frameCount : 1
    if (count < 2) {
      dec.close()
      return null
    }
    return {
      count, at: 0, synced: null,
      async frame(i) {
        const { image: f } = await dec.decode({ frameIndex: i })
        try {
          return await createImageBitmap(f)
        } finally {
          f.close()
        }
      },
      close: () => dec.close()
    }
  }

  // videos get 12 frames a second, up to 300
  async function videoFrames(blob) {
    const FPS = 12
    const v = document.createElement('video')
    v.muted = true
    v.preload = 'auto'
    v.src = URL.createObjectURL(blob)
    await new Promise((ok, fail) => {
      v.onloadeddata = ok
      v.onerror = fail
    })
    const length = isFinite(v.duration) ? v.duration : 0
    const count = Math.max(1, Math.min(300, Math.floor(length * FPS)))
    return {
      count, at: 0, synced: null,
      async frame(i) {
        await new Promise(ok => {
          const done = () => { clearTimeout(timer); ok() }
          const timer = setTimeout(done, 1500)
          v.addEventListener('seeked', done, { once: true })
          v.currentTime = Math.min(Math.max(0, length - 0.001), (i + 0.5) / FPS)
        })
        return createImageBitmap(v)
      },
      close() {
        URL.revokeObjectURL(v.src)
        v.removeAttribute('src')
      }
    }
  }

  async function showFrame(i) {
    if (!gif || switching) return
    switching = true
    try {
      const g = gif
      const bmp = await g.frame(i)
      if (g !== gif) return
      gif.at = i
      await setSource(bmp)
    } catch {
      say(t('cantFrame'))
    } finally {
      switching = false
    }
  }

  function step(by) {
    if (!by || !gif || drawing) return
    showFrame((gif.at + by + gif.count) % gif.count)
  }

  // which frame goes on this turn of an Animation game, -1 for the background turn.
  // spread fits the whole thing into the turns there are, 1 / turn plays it frame by frame and loops
  function gifFrame(s) {
    const first = s.bgMode ? 1 : 0
    const k = s.turnNum - first
    if (k < 0) return -1
    const total = Math.max(1, (s.turnMax || 1) - first)
    if (state.timing === 'frame') return k % gif.count
    // typed text ends on the whole sentence
    if (gif.typing) return Math.min(gif.count - 1, Math.ceil((k + 1) * gif.count / total) - 1)
    return Math.min(gif.count - 1, Math.floor(k * gif.count / total))
  }

  // Animation games: where a still picture is on this turn. null on the background turn
  function moveAt(s) {
    const first = s.bgMode ? 1 : 0
    const k = s.turnNum - first
    const total = Math.max(1, (s.turnMax || 1) - first)
    if (k < 0) return null
    const t = total > 1 ? k / (total - 1) : 0
    const still = { x: 0, y: 0, zoom: 1, angle: 0 }
    switch (state.move) {
      case 'slide': return { ...still, x: -0.5 + t, zoom: 0.55 }
      case 'bounce': return { ...still, x: -0.3 + 0.6 * t, y: 0.25 - Math.abs(Math.sin(Math.PI * 2 * t)) * 0.5, zoom: 0.5 }
      case 'zoom': return { ...still, zoom: 0.25 + t }
      // a full turn that ends where it started, so it loops
      case 'spin': return { ...still, angle: Math.PI * 2 * k / total, zoom: 0.7 }
      case 'shake': return { ...still, x: 0.04 * Math.sin(k * 2.3), y: 0.03 * Math.cos(k * 3.1), angle: 0.06 * Math.sin(k * 1.7) }
    }
    return null
  }

  async function setSource(bmp) {
    source = bmp
    await process()
  }

  async function process() {
    if (!source) return
    const from = source
    const out = state.cut ? await cutout(from) : from
    if (from !== source) return
    image = out
    refresh()
    replan()
  }

  async function runSearch(q, fresh) {
    const page = q === search.q && !fresh ? search.page + 1 : 1
    const list = $('.results')
    panel.classList.add('searching')
    list.innerHTML = '<p></p>'
    list.firstChild.textContent = t('searching')
    try {
      const r = await fetch(`${SEARCH}?q=${encodeURIComponent(q)}&page=${page}&page_size=8&mature=false`)
      if (r.status === 429) throw new Error(t('tooMany'))
      if (!r.ok) throw new Error(t(page > 1 ? 'noMore' : 'searchDown'))
      const { results } = await r.json()
      if (!results.length) throw new Error(t(page > 1 ? 'noMore' : 'nothingFound'))
      search.q = q
      search.page = page
      list.textContent = ''
      for (const x of results) {
        const b = document.createElement('button')
        b.dataset.src = x.thumbnail || x.url
        b.title = x.title || ''
        const img = document.createElement('img')
        img.src = b.dataset.src
        img.loading = 'lazy'
        img.alt = ''
        b.append(img)
        list.append(b)
      }
    } catch (e) {
      search.q = ''
      list.innerHTML = '<p></p>'
      list.firstChild.textContent = e.message || t('searchFailed')
    }
    const close = document.createElement('button')
    close.className = 'close'
    close.title = t('close')
    close.innerHTML = ICON.x
    list.append(close)
    return [...list.querySelectorAll('[data-src]')]
  }

  function closeResults() {
    panel.classList.remove('searching')
    $('.results').textContent = ''
    search.q = ''
  }

  const promptOf = s => s.previous && typeof s.previous.data === 'string' ? s.previous.data.trim() : ''

  // fills the search box with the prompt you got, unless you've typed something of your own.
  // with prompt on it also looks it up and takes the first picture that loads
  function usePrompt(s) {
    if (promptTurn === s.turnNum) return
    promptTurn = s.turnNum
    const p = promptOf(s)
    if (!p) return
    const box = $('.find input')
    if ((state.ask || !box.value || box.value === search.auto) && root.activeElement !== box) box.value = search.auto = p
    if (state.ask && !drawing) findPrompt(p, s.turnNum)
  }

  async function findPrompt(p, n) {
    fetching = true
    try {
      for (const b of (await runSearch(p, true)).slice(0, 3)) {
        b.classList.add('on')
        if (await loadUrl(b.dataset.src)) {
          found = n
          return
        }
        b.classList.remove('on')
      }
    } finally {
      fetching = false
    }
  }

  function canvasSize() {
    const canvas = gameCanvas()
    return canvas ? [canvas.width, canvas.height] : [1516, 848]
  }

  function replan() {
    if (!image) return
    current = null
    $('.info').textContent = '…'
    clearTimeout(planTimer)
    planTimer = setTimeout(build, 120)
  }

  function build() {
    clearTimeout(planTimer)
    if (!image) return
    current = plan(image, ...canvasSize())
    const c = $('.drop canvas')
    c.width = PREVIEW
    c.height = Math.round(PREVIEW * current.height / current.width)
    const ctx = c.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, c.width, c.height)
    if (state.over && state.style !== 'outline') {
      ctx.fillStyle = '#e4e1ea'
      for (let y = 0; y < c.height; y += 8) for (let x = (y / 8 % 2) * 8; x < c.width; x += 16) ctx.fillRect(x, y, 8, 8)
    }
    for (const step of current.steps) paint(ctx, step, c.width / current.width)

    const { colors, lines, steps } = current
    const secs = Math.ceil(pace(steps).reduce((a, b) => a + b, 0) / 1000)
    $('.info').textContent = `~${secs}s`
    $('.info').title = [colors && `${colors} colors`, lines && `${lines} lines`].filter(Boolean).join(', ')
  }

  // quick stand-in for the preview while the image is being dragged around
  function rough() {
    const c = $('.drop canvas')
    const ctx = c.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, c.width, c.height)
    putImage(ctx, image, c.width, c.height)
  }

  // the round clock and the drawing screen are react components, their props say
  // how long the turn is, when it started and which turn is on screen
  function props(el, name) {
    const key = el && Object.keys(el).find(k => k.startsWith('__reactFiber'))
    for (let f = key && el[key], i = 0; f && i < 40; f = f.return, i++) {
      if (f.memoizedProps && f.memoizedProps[name] !== undefined) return f.memoizedProps
    }
  }

  // games without a bucket (Animation) throw fill packets away
  const penOnly = () => {
    const tools = document.querySelector('.tools')
    return !!tools && !tools.querySelector('.fil')
  }

  function timeLeft() {
    const p = props(document.querySelector('.time'), 'elapsedTime')
    if (!p || !p.timeStarted || !(p.value > 0)) return 0
    return Math.max(0, p.value - (performance.now() - p.elapsedTime))
  }

  // ms to wait after each step. slow stretches the drawing over most of the round,
  // long strokes take longer and fills get a pause, like picking up the bucket
  function pace(steps) {
    if (!state.slow) return steps.map(() => GAP)
    const total = Math.max(steps.length * GAP, (timeLeft() || 85000) * 0.7)
    const weights = steps.map(s => {
      if (s.rects || s.fill) return 3
      let length = 0
      for (let i = 2; i < s.pts.length; i += 2) length += Math.hypot(s.pts[i] - s.pts[i - 2], s.pts[i + 1] - s.pts[i - 1])
      return 1 + length / 150
    })
    const sum = weights.reduce((a, b) => a + b, 0)
    return weights.map(w => Math.max(GAP, Math.min(5000, total * w / sum * (0.6 + Math.random() * 0.8))))
  }

  // runs a few times a second: keeps gif frames in step with Animation turns, fills in the
  // prompt, and draws once per turn and image when Auto is on
  function tick() {
    const canvas = gameCanvas()
    const s = canvas && screen(canvas)
    if (s) usePrompt(s)
    if (canvas && current && !drawing && current.pen !== penOnly()) replan()

    const moving = !!(s && s.animate && state.move !== 'off')
    const key = moving ? `${state.move}:${s.turnNum}:${s.turnMax}:${s.bgMode}` : ''
    if (!drawing && key !== moveKey) {
      moveKey = key
      motion = moving ? moveAt(s) : null
      if (image) build()
    }

    const animated = !!(gif && s && s.animate)
    if (animated && !drawing && !switching && gif.synced !== s.turnNum) {
      gif.synced = s.turnNum
      const f = gifFrame(s)
      if (f >= 0 && f !== gif.at) return void showFrame(f)
    }

    panel.classList.toggle('can-undo', !drawing && !!done && done.turn === turn && done.ids.length > 0 && !!canvas)

    if (!state.auto || drawing || switching || fetching || !canvas || turn + ':' + pictureId === autoKey) return
    // the last turn's canvas stays up for a moment after the turn changes
    if (s ? s.turnNum !== turn : canvas === stale) return
    if (s && s.animate && s.bgMode && s.turnNum === 0) {
      autoKey = turn + ':' + pictureId
      const bg = state.bgturn === 'pick' ? bgPic : state.bgturn === 'same' ? (gif ? gif.first : image) : null
      return bg ? draw(bg) : say(t('bgSkipped'))
    }
    if (state.ask && s && promptOf(s) && found !== s.turnNum) return
    if (!image) return
    if (!s && doneLocked()) return say(t('tapCanvas'))
    draw()
  }

  function paint(ctx, step, k = 1) {
    if (step.rects) {
      const r = step.rects
      ctx.fillStyle = step.hex
      for (let j = 0; j < r.length; j += 5) {
        const x = Math.round(r[j] * k)
        const y = Math.round(r[j + 1] * k)
        ctx.fillRect(x, y, Math.round((r[j] + r[j + 2]) * k) - x, Math.round((r[j + 1] + r[j + 3]) * k) - y)
      }
      return
    }
    // the game rounds pen strokes off the same way, through the middle of each segment
    const p = step.pts.map(v => v * k)
    const n = p.length
    ctx.save()
    ctx.strokeStyle = step.hex
    ctx.lineWidth = step.size * k
    ctx.lineCap = ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(p[0], p[1])
    for (let i = 2; i < n - 2; i += 2) ctx.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2)
    ctx.lineTo(p[n - 2], p[n - 1])
    ctx.stroke()
    ctx.restore()
  }

  // a step the way the game keeps strokes. fills are a tree of rects, pen strokes a start
  // point followed by steps from point to point
  function stroke(step) {
    return step.rects
      ? [8, strokeId++, [step.hex, 10], ...step.rects]
      : [1, strokeId++, [step.hex, step.size, 10], ...step.pts.map((p, i) => i < 2 ? p : p - step.pts[i - 2])]
  }

  function progress(done, total) {
    const go = $('.go')
    go.querySelector('i').style.width = total ? done / total * 100 + '%' : '0'
    go.querySelector('span').textContent = !total ? t('draw') : undoing ? `${t('undo')}  ${done}/${total}` : paused ? t('resume') : `${t('pause')}  ${done}/${total}`
    $('.mini').textContent = !total ? t('draw') : paused ? t('paused') : `${Math.round(done / total * 100)}%`
  }

  function toggle() {
    if (!drawing) return draw()
    if (undoing) return void (drawing = false)
    paused = !paused
    panel.classList.toggle('paused', paused)
    progress(at, total)
  }

  // img draws something other than the picture on show, the background turn's picture
  async function draw(img) {
    if (!image && !img) return say(t('noImage'))
    if (switching) return
    const canvas = gameCanvas()
    if (!canvas) return say(t('notTurn'))
    if (!socket || socket.readyState !== 1) return say(t('notConnected'))

    // strokes go into the game's own list too, so it shows them like ones you drew and
    // unlocks Done. if that list ever moves, paint over the canvas like V1 did
    const game = props(canvas, 'setData')
    if (!game && doneLocked() && !warned) {
      warned = true
      return say(t('tapOnce'))
    }
    warned = false

    let steps
    if (img) {
      const keep = view
      view = { zoom: 1, x: 0, y: 0 }
      steps = plan(img, canvas.width, canvas.height).steps
      view = keep
    } else {
      if (!current || current.width !== canvas.width || current.height !== canvas.height || current.pen !== penOnly()) build()
      steps = current.steps
    }
    const waits = pace(steps)
    const ctx = canvas.getContext('2d')
    const tn = turn
    const started = Date.now()
    let error = ''
    drawing = true
    paused = false
    total = steps.length
    autoKey = tn + ':' + pictureId
    if (!done || done.turn !== tn) done = { turn: tn, ids: [] }
    say('')
    panel.classList.add('busy')
    panel.classList.remove('can-undo')

    for (at = 0; at < steps.length; at++) {
      while (paused && drawing && turn === tn) await sleep(100)
      if (!drawing) error = t('stopped')
      else if (turn !== tn || !canvas.isConnected) error = t('roundOver')
      else if (socket.readyState !== 1) error = t('lostConn')
      if (error) break

      const v = stroke(steps[at])
      socket.send(prefix + JSON.stringify({ t: tn, d: 1, v }) + ']')
      done.ids.push(v[1])
      if (game) game.setData(data => [...data, v])
      else paint(ctx, steps[at])

      progress(at + 1, steps.length)
      for (const end = Date.now() + waits[at]; drawing && !paused && Date.now() < end;) await sleep(Math.min(100, end - Date.now()))
    }

    drawing = paused = false
    panel.classList.remove('busy', 'paused')
    progress(0, 0)
    say(error || t('doneIn', { s: Math.round((Date.now() - started) / 1000) }))
    if (!error) {
      state.uses = (state.uses || 0) + 1
      save()
      maybeAsk()
    }
  }

  // takes back what autodraw drew this turn, newest stroke first. the game undoes one stroke per packet
  async function undo() {
    const canvas = gameCanvas()
    const game = canvas && props(canvas, 'setData')
    if (drawing || !done || done.turn !== turn || !done.ids.length || !canvas) return
    if (!game) return say(t('cantUndo'))
    const tn = turn
    const ids = done.ids
    const count = ids.length
    let error = ''
    drawing = undoing = true
    total = count
    panel.classList.add('busy', 'undoing')
    panel.classList.remove('can-undo')
    while (ids.length) {
      if (!drawing) error = t('stopped')
      else if (turn !== tn || !canvas.isConnected) error = t('roundOver')
      else if (socket.readyState !== 1) error = t('lostConn')
      if (error) break
      const id = ids.pop()
      socket.send(prefix + JSON.stringify({ t: tn, d: 2, v: id }) + ']')
      game.setData(data => data.filter(x => x[1] !== id))
      progress(count - ids.length, count)
      await sleep(GAP)
    }
    drawing = undoing = false
    panel.classList.remove('busy', 'undoing')
    progress(0, 0)
    say(error || t('undone'))
  }

  // takes away a plain background: whatever touches the edge of the picture and is close
  // to the most common edge color. works on a smaller copy, the drawing grid is coarse anyway
  // selfie: first click opens the camera in the preview, the next counts 3, 2, 1 and takes it
  async function selfie() {
    if (drawing) return
    if (cam) {
      if (cam.counting) return
      cam.counting = true
      for (const n of [3, 2, 1]) {
        $('.count').textContent = n
        await sleep(700)
        if (!cam) return
      }
      $('.count').textContent = ''
      const v = cam.video
      const c = new OffscreenCanvas(v.videoWidth, v.videoHeight)
      const ctx = c.getContext('2d')
      // mirrored, the way it looked in the preview
      ctx.translate(c.width, 0)
      ctx.scale(-1, 1)
      ctx.drawImage(v, 0, 0)
      stopCam()
      return usePicture(await createImageBitmap(c), null)
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' }, audio: false })
      const video = $('.cam')
      video.srcObject = stream
      await video.play()
      cam = { stream, video, counting: false }
      say(t('camHint'))
      refresh()
    } catch {
      say(t('camFail'))
    }
  }

  function stopCam() {
    if (!cam) return
    cam.stream.getTracks().forEach(track => track.stop())
    cam.video.srcObject = null
    cam = null
    $('.count').textContent = ''
    say('')
    refresh()
  }

  async function cutout(bmp) {
    const k = Math.min(1, 900 / Math.max(bmp.width, bmp.height))
    const w = Math.max(1, Math.round(bmp.width * k))
    const h = Math.max(1, Math.round(bmp.height * k))
    const c = new OffscreenCanvas(w, h)
    const ctx = c.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(bmp, 0, 0, w, h)
    const img = ctx.getImageData(0, 0, w, h)
    const d = img.data

    const border = []
    for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x)
    for (let y = 1; y < h - 1; y++) border.push(y * w, y * w + w - 1)
    const bucket = i => (d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | d[i + 2] >> 4
    const counts = new Map()
    for (const p of border) {
      if (d[p * 4 + 3] < 128) continue
      const b = bucket(p * 4)
      counts.set(b, (counts.get(b) || 0) + 1)
    }
    // already see-through around the edges, nothing to cut
    if (!counts.size) return bmp
    const main = [...counts].sort((a, b) => b[1] - a[1])[0][0]
    let r = 0
    let g = 0
    let b = 0
    let n = 0
    for (const p of border) {
      if (d[p * 4 + 3] < 128 || bucket(p * 4) !== main) continue
      r += d[p * 4]
      g += d[p * 4 + 1]
      b += d[p * 4 + 2]
      n++
    }
    r /= n
    g /= n
    b /= n
    const near = p => d[p * 4 + 3] < 128 || (d[p * 4] - r) ** 2 + (d[p * 4 + 1] - g) ** 2 + (d[p * 4 + 2] - b) ** 2 < 2300

    const done = new Uint8Array(w * h)
    const queue = new Int32Array(w * h)
    let head = 0
    let tail = 0
    const push = p => {
      if (done[p] || !near(p)) return
      done[p] = 1
      queue[tail++] = p
    }
    for (const p of border) push(p)
    while (head < tail) {
      const p = queue[head++]
      d[p * 4 + 3] = 0
      const x = p % w
      if (x > 0) push(p - 1)
      if (x < w - 1) push(p + 1)
      if (p >= w) push(p - w)
      if (p < w * (h - 1)) push(p + w)
    }
    // the background was the whole picture, keep it as it was
    if (tail > w * h * 0.97) return bmp
    ctx.putImageData(img, 0, 0)
    return createImageBitmap(c)
  }

  // where the image lands on a cols x rows canvas
  function frame(img, cols, rows) {
    let w = cols
    let h = rows
    if (state.fit !== 'stretch') {
      const k = (state.fit === 'fill' ? Math.max : Math.min)(cols / img.width, rows / img.height)
      w = img.width * k
      h = img.height * k
    }
    const m = motion || { x: 0, y: 0, zoom: 1 }
    w *= view.zoom * m.zoom
    h *= view.zoom * m.zoom
    return [(cols - w) / 2 + (view.x + m.x) * cols, (rows - h) / 2 + (view.y + m.y) * rows, w, h]
  }

  function putImage(ctx, img, cols, rows) {
    const [x, y, w, h] = frame(img, cols, rows)
    const angle = motion ? motion.angle : 0
    if (!angle) return ctx.drawImage(img, x, y, w, h)
    ctx.save()
    ctx.translate(x + w / 2, y + h / 2)
    ctx.rotate(angle)
    ctx.drawImage(img, -w / 2, -h / 2, w, h)
    ctx.restore()
  }

  function raster(img, cols, rows, bare) {
    const ctx = new OffscreenCanvas(cols, rows).getContext('2d', { willReadFrequently: true })
    if (!bare) {
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, cols, rows)
    }
    ctx.imageSmoothingQuality = 'high'
    putImage(ctx, img, cols, rows)
    return ctx.getImageData(0, 0, cols, rows).data
  }

  // image -> list of steps to send, fills first and pen strokes on top
  function plan(img, width, height, pen = penOnly()) {
    const style = state.style
    const penned = !!PEN[style]
    const steps = []
    let dark = () => false

    if (style !== 'outline') {
      const cell = style === 'dots' ? 3 : style === 'mosaic' ? 4 : CELL[style][state.detail]
      const cols = Math.round(width / cell)
      const rows = Math.round(height / cell)
      const px = raster(img, cols, rows)
      let palette = style === 'exact' && state.colors !== 'game' ? medianCut(px, Number(state.colors)) : GAME_COLORS.map(rgb)
      let grid
      if (style === 'dots' || style === 'mosaic') {
        grid = pattern(px, cols, rows, palette, style, pen)
      } else if (penned) {
        grid = blobs(mapColors(px, palette), cols, rows, palette.length)
        if (style === 'doodle' || style === 'scribble') {
          // a doodle only gets the few colors the image uses most
          const counts = palette.map(() => 0)
          for (const c of grid) counts[c]++
          palette = palette.map((p, i) => [counts[i], p]).sort((a, b) => b[0] - a[0]).slice(0, style === 'doodle' ? 8 : 10).map(x => x[1])
          grid = blobs(mapColors(px, palette), cols, rows, palette.length)
        }
        if (style === 'scribble') {
          // white stays bare paper, scribbles don't color it in
          palette.forEach(([r, g, b], c) => {
            if (r + g + b < 700) return
            for (let k = 0; k < grid.length; k++) if (grid[k] === c) grid[k] = palette.length
          })
        }
      } else if (state.dither) {
        grid = dither(px, palette, cols, rows)
      } else {
        grid = mapColors(px, palette)
        if (style === 'exact') grid = despeckle(grid, cols, rows)
      }

      // doodles are colored in a bit off the lines
      const off = style === 'doodle' ? [Math.random() < 0.5 ? -8 : 8, Math.random() < 0.5 ? -6 : 6] : [0, 0]
      const X = c => c <= 0 ? 0 : c >= cols ? width : Math.round(c * width / cols) + off[0]
      const Y = r => r <= 0 ? 0 : r >= rows ? height : Math.round(r * height / rows) + off[1]
      if (state.over) {
        // cells the picture doesn't cover get a color of their own that never gets painted
        const bare = raster(img, cols, rows, true)
        for (let k = 0; k < grid.length; k++) if (bare[k * 4 + 3] < 128) grid[k] = palette.length
      }
      const filled = fills(grid, cols, rows, palette, X, Y)
      if (style === 'scribble') steps.push(...filled.flatMap(s => scribble(s, Math.max(6, Math.min(14, Math.round(cell * 0.75))))))
      else steps.push(...pen ? filled.flatMap(s => hatch(s, Math.max(4, Math.min(12, cell)))) : filled)
      const black = (x, y) => {
        const col = Math.max(0, Math.min(cols - 1, Math.floor(x / cell)))
        const row = Math.max(0, Math.min(rows - 1, Math.floor(y / cell)))
        const [r, g, b] = palette[grid[row * cols + col]] || [255, 255, 255]
        return r * 0.3 + g * 0.59 + b * 0.11 < 60
      }
      const far = cell * 1.5
      dark = (x, y) => black(x - far, y) && black(x + far, y) && black(x, y - far) && black(x, y + far)
    }

    const colors = new Set(steps.map(s => s.hex)).size
    if (penned) steps.push(...strokes(img, width, height, dark))
    return { width, height, pen, steps, colors, lines: steps.filter(s => s.pts && !s.fill).length }
  }

  // dots: a halftone, one dot per spot, bigger where the picture is darker, in its color.
  // mosaic: tiles of the picture's colors with white grout between them
  function pattern(px, cols, rows, palette, style, pen) {
    let step = (style === 'dots' ? DOTS : TILES)[state.detail]
    // without a bucket every dot or tile is a pen stroke of its own, so keep it to about 180 of them
    if (pen) step = Math.max(step, Math.ceil(Math.sqrt(cols * rows / 180)))
    const white = palette.findIndex(([r, g, b]) => r + g + b === 765)
    const grid = new Int16Array(cols * rows).fill(white)
    for (let ty = 0; ty < rows; ty += step) {
      for (let tx = 0; tx < cols; tx += step) {
        const h = Math.min(step, rows - ty)
        const w = Math.min(step, cols - tx)
        let r = 0
        let g = 0
        let b = 0
        for (let y = ty; y < ty + h; y++) {
          for (let x = tx; x < tx + w; x++) {
            const i = (y * cols + x) * 4
            r += px[i]
            g += px[i + 1]
            b += px[i + 2]
          }
        }
        const n = w * h
        r /= n
        g /= n
        b /= n
        const c = nearest(palette, r, g, b)
        if (style === 'mosaic') {
          for (let y = ty; y < ty + h - 1; y++) for (let x = tx; x < tx + w - 1; x++) grid[y * cols + x] = c
          continue
        }
        if (c === white) continue
        const ink = 1 - (r * 0.3 + g * 0.59 + b * 0.11) / 255
        const radius = step / 2 * Math.min(1.25, Math.sqrt(ink) * 1.3)
        if (radius < 0.7) continue
        const cx = tx + step / 2 - 0.5
        const cy = ty + step / 2 - 0.5
        for (let y = ty; y < ty + h; y++) {
          for (let x = tx; x < tx + w; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= radius * radius) grid[y * cols + x] = c
        }
      }
    }
    return grid
  }

  // scribble: colors a fill in with loose back and forth pen lines that let the paper show
  function scribble(step, pitch) {
    const shake = k => (Math.random() - 0.5) * pitch * k
    return hatch(step, pitch * 1.3).map(s => {
      const p = s.pts
      const out = []
      let lx = null
      let ly = null
      // hatch puts every point in twice, keep one. long runs get wavy in between, like a hand going back and forth
      for (let i = 0; i < p.length; i += 4) {
        const x = p[i]
        const y = p[i + 1]
        if (lx !== null) {
          const n = Math.floor(Math.hypot(x - lx, y - ly) / 26)
          for (let j = 1; j < n; j++) out.push(Math.round(lx + (x - lx) * j / n + shake(0.4)), Math.round(ly + (y - ly) * j / n + shake(1.1)))
        }
        out.push(Math.round(x + shake(0.6)), Math.round(y + shake(0.6)))
        lx = x
        ly = y
      }
      return { hex: s.hex, size: Math.max(3, Math.round(pitch * 0.65)), fill: true, pts: out.length > 2 ? out : p.slice(0, 2) }
    })
  }

  // colors a fill in with the pen instead, for games without a bucket. each connected
  // piece is one long stroke going back and forth, rect by rect
  function hatch(step, pitch) {
    const r = step.rects
    const kids = Array.from({ length: r.length / 5 }, () => [])
    for (let i = 5; i < r.length; i += 5) kids[r[i + 4] / 5].push(i / 5)
    // how far the middle of the pen can go along one side of a rect
    const span = (a, len) => len > pitch ? [a + pitch / 2, a + len - pitch / 2] : [a + len / 2, a + len / 2]
    const out = []
    const starts = [0]
    while (starts.length) {
      let pts = []
      // every point goes in twice, that stops the game from rounding the corners off
      const to = (x, y) => pts.push(Math.round(x), Math.round(y), Math.round(x), Math.round(y))
      const jobs = [{ i: starts.pop() }]
      while (jobs.length) {
        const { i, from, up, back } = jobs.pop()
        if (back) {
          to(back[0], back[1])
          to(back[0], back[2])
          continue
        }
        const [x, y, w, h] = r.slice(i * 5, i * 5 + 4)
        const [x0, x1] = span(x, w)
        let [y0, y1] = span(y, h)
        if (up) [y0, y1] = [y1, y0]
        if (from) {
          to(from[0], from[1])
          to(from[0], y0)
        }
        const rows = Math.ceil(Math.abs(y1 - y0) / pitch) + 1
        for (let k = 0; k < rows; k++) {
          const at = rows > 1 ? y0 + (y1 - y0) * k / (rows - 1) : y0
          to(k % 2 ? x1 : x0, at)
          to(k % 2 ? x0 : x1, at)
        }
        for (const k of kids[i]) {
          const [kx, ky, kw, kh] = r.slice(k * 5, k * 5 + 4)
          // what's behind a bridge gets a stroke of its own, the pen can't cross other colors
          if (!kw || !kh) {
            starts.push(...kids[k])
            continue
          }
          // step over where the two rects touch, color the other one in and come back
          const [k0, k1] = span(kx, kw)
          const lo = Math.max(x0, k0)
          const hi = Math.min(x1, k1)
          const ex = lo <= hi ? (lo + hi) / 2 : (Math.max(x, kx) + Math.min(x + w, kx + kw)) / 2
          const below = ky > y
          const edge = below ? Math.max(y0, y1) : Math.min(y0, y1)
          const [top, bottom] = span(ky, kh)
          jobs.push({ back: [ex, below ? top : bottom, edge] }, { i: k, from: [ex, edge], up: !below })
        }
      }
      if (pts.every((v, i) => v === pts[i % 2])) pts = pts.slice(0, 2)
      out.push({ hex: step.hex, size: pitch + 2, fill: true, pts })
    }
    return out
  }

  // one fill packet per color where it can. each color also covers cells of the colors
  // after it, they get painted over anyway and it keeps colors in one piece
  function fills(grid, cols, rows, palette, X, Y) {
    const order = drawOrder(grid, cols, rows, palette.length)
    const rank = new Int16Array(palette.length)
    order.forEach((c, i) => { rank[c] = i })
    const steps = []
    order.forEach((c, i) => {
      const rects = runs(grid, cols, rows, k => rank[grid[k]] >= i, c)
      for (const tree of trees(rects, cols, rows, X, Y)) {
        for (const part of split(tree)) steps.push({ hex: hex(palette[c]), rects: flatten(part, X, Y) })
      }
    })
    return steps
  }

  // pen strokes along the edges in the image, strongest and longest first.
  // black, or white in the middle of areas too dark to see black on
  function strokes(img, width, height, dark) {
    const pen = PEN[state.style]
    const w = Math.round(width / EDGE[state.detail])
    const h = Math.round(height / EDGE[state.detail])
    const px = raster(img, w, h)

    // sobel on each color channel, the strongest one wins
    const mag = new Float32Array(w * h)
    const across = new Int32Array(w * h)
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const k = y * w + x
        let best = 0
        let bx = 0
        let by = 0
        for (let c = 0; c < 3; c++) {
          const i = k * 4 + c
          const a = px[i - w * 4 - 4]
          const b = px[i - w * 4 + 4]
          const d = px[i + w * 4 - 4]
          const e = px[i + w * 4 + 4]
          const gx = b + 2 * px[i + 4] + e - a - 2 * px[i - 4] - d
          const gy = d + 2 * px[i + w * 4] + e - a - 2 * px[i - w * 4] - b
          if (gx * gx + gy * gy > best) {
            best = gx * gx + gy * gy
            bx = gx
            by = gy
          }
        }
        mag[k] = Math.sqrt(best)
        const ax = Math.abs(bx)
        const ay = Math.abs(by)
        across[k] = ay <= ax * 0.41 ? 1 : ax <= ay * 0.41 ? w : (bx > 0) === (by > 0) ? w + 1 : w - 1
      }
    }

    // keep the ridge of each edge, one pixel wide. the border of the image itself doesn't count
    const [fx, fy, fw, fh] = frame(img, w, h)
    const near = (v, a, b) => Math.abs(v - a) < 2 || Math.abs(v - b) < 2
    const on = new Uint8Array(w * h)
    for (let y = 2; y < h - 2; y++) {
      for (let x = 2; x < w - 2; x++) {
        const k = y * w + x
        if (near(x + 0.5, fx, fx + fw) || near(y + 0.5, fy, fy + fh)) continue
        if (mag[k] >= WEAK && mag[k] >= mag[k - across[k]] && mag[k] > mag[k + across[k]]) on[k] = 1
      }
    }

    // chain neighboring ridge pixels into lines
    const around = [1, -1, w, -w, w + 1, w - 1, 1 - w, -1 - w]
    const follow = k => {
      const line = []
      for (;;) {
        const step = around.find(d => on[k + d])
        if (!step) return line
        k += step
        on[k] = 0
        line.push(k)
      }
    }
    const chains = []
    for (let k = 0; k < on.length; k++) {
      if (!on[k]) continue
      on[k] = 0
      const chain = [...follow(k).reverse(), k, ...follow(k)]
      if (chain.length < 5) continue
      let score = 0
      for (const i of chain) score += mag[i]
      chains.push({ chain, score })
    }
    chains.sort((a, b) => b.score - a.score)

    const sx = width / w
    const sy = height / h
    const list = chains.slice(0, pen.count[state.detail]).map(({ chain }, n, all) => {
      let pts = chain.map(k => [(k % w + 0.5) * sx, (Math.floor(k / w) + 0.5) * sy])
      // smooth out the pixel staircase
      for (let pass = 0; pass < 2; pass++) {
        pts = pts.map((p, i) => i && i < pts.length - 1
          ? [(pts[i - 1][0] + 2 * p[0] + pts[i + 1][0]) / 4, (pts[i - 1][1] + 2 * p[1] + pts[i + 1][1]) / 4]
          : p)
      }
      const a = Math.random() * 7
      const b = Math.random() * 7
      const wave = (phase, v) => pen.wobble * (Math.sin(phase + v / 17) + Math.sin(phase * 3 + v / 7) / 2)
      const flat = []
      let shade = 0
      pts.forEach(([x, y], i) => {
        if (i % 2 && i < pts.length - 1) return
        if (dark(x, y)) shade++
        x += wave(a, y)
        y += wave(b, x)
        flat.push(Math.max(0, Math.min(width, Math.round(x))), Math.max(0, Math.min(height, Math.round(y))))
      })
      const hex = shade * 4 > flat.length ? '#FFFFFF' : '#000000'
      return { hex, size: pen.sizes[n < all.length * 0.4 ? 0 : 1], pts: flat }
    })

    // main lines first, then details, each time moving on to the nearest stroke
    const cut = Math.ceil(list.length * 0.4)
    return [...route(list.slice(0, cut)), ...route(list.slice(cut))]
  }

  function route(list) {
    const out = []
    let x = 0
    let y = 0
    while (list.length) {
      let pick = 0
      let min = Infinity
      list.forEach((s, i) => {
        const d = (s.pts[0] - x) ** 2 + (s.pts[1] - y) ** 2
        if (d < min) {
          min = d
          pick = i
        }
      })
      const s = list.splice(pick, 1)[0]
      out.push(s)
      x = s.pts[s.pts.length - 2]
      y = s.pts[s.pts.length - 1]
    }
    return out
  }

  // every cell takes the most common color around it, twice. leaves big flat areas
  function blobs(grid, cols, rows, n) {
    const counts = new Uint16Array(n)
    for (let pass = 0; pass < 2; pass++) {
      const src = grid
      grid = new Int16Array(src.length)
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          let best = src[y * cols + x]
          counts.fill(0)
          counts[best] = 1
          for (let ny = Math.max(0, y - 1); ny <= Math.min(rows - 1, y + 1); ny++) {
            for (let nx = Math.max(0, x - 1); nx <= Math.min(cols - 1, x + 1); nx++) {
              const c = src[ny * cols + nx]
              if (++counts[c] > counts[best]) best = c
            }
          }
          grid[y * cols + x] = best
        }
      }
    }
    return grid
  }

  // floyd-steinberg, the color error of each cell spills into the ones after it
  function dither(px, palette, cols, rows) {
    const buf = Float32Array.from(px)
    const grid = new Int16Array(cols * rows)
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = (y * cols + x) * 4
        for (let ch = 0; ch < 3; ch++) buf[i + ch] = Math.max(0, Math.min(255, buf[i + ch]))
        const c = nearest(palette, buf[i], buf[i + 1], buf[i + 2])
        grid[y * cols + x] = c
        for (let ch = 0; ch < 3; ch++) {
          const err = buf[i + ch] - palette[c][ch]
          if (x + 1 < cols) buf[i + 4 + ch] += err * 7 / 16
          if (y + 1 < rows) {
            if (x > 0) buf[i + cols * 4 - 4 + ch] += err * 3 / 16
            buf[i + cols * 4 + ch] += err * 5 / 16
            if (x + 1 < cols) buf[i + cols * 4 + 4 + ch] += err / 16
          }
        }
      }
    }
    return grid
  }

  function medianCut(px, n) {
    const step = Math.max(1, Math.floor(px.length / 4 / 20000))
    const sample = []
    for (let i = 0; i < px.length; i += 4 * step) sample.push([px[i], px[i + 1], px[i + 2]])
    const boxes = [sample]
    while (boxes.length < n) {
      let pick = -1
      let best = 0
      let channel = 0
      boxes.forEach((box, i) => {
        for (let c = 0; c < 3; c++) {
          let lo = 255
          let hi = 0
          for (const p of box) {
            if (p[c] < lo) lo = p[c]
            if (p[c] > hi) hi = p[c]
          }
          const score = (hi - lo) * Math.sqrt(box.length)
          if (score > best) {
            best = score
            pick = i
            channel = c
          }
        }
      })
      if (pick < 0) break
      const box = boxes[pick].sort((a, b) => a[channel] - b[channel])
      boxes.splice(pick, 1, box.slice(0, box.length >> 1), box.slice(box.length >> 1))
    }
    const colors = boxes.map(box => [0, 1, 2].map(c => Math.round(box.reduce((s, p) => s + p[c], 0) / box.length)))
    return [...new Set(colors.map(hex))].map(rgb)
  }

  function mapColors(px, palette) {
    const grid = new Int16Array(px.length / 4)
    const cache = new Map()
    for (let i = 0; i < grid.length; i++) {
      const r = px[i * 4]
      const g = px[i * 4 + 1]
      const b = px[i * 4 + 2]
      const key = (r << 16) | (g << 8) | b
      let c = cache.get(key)
      if (c === undefined) {
        c = nearest(palette, r, g, b)
        cache.set(key, c)
      }
      grid[i] = c
    }
    return grid
  }

  // "redmean" distance, cheap and closer to how colors look than plain rgb
  function nearest(palette, r, g, b) {
    let best = 0
    let min = Infinity
    palette.forEach(([pr, pg, pb], i) => {
      const m = (r + pr) / 2
      const d = (512 + m) * (r - pr) ** 2 / 256 + 4 * (g - pg) ** 2 + (767 - m) * (b - pb) ** 2 / 256
      if (d < min) {
        min = d
        best = i
      }
    })
    return best
  }

  // lone cells cost a whole packet each, give them the most common color around them
  function despeckle(grid, cols, rows) {
    const out = grid.slice()
    const counts = new Map()
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const c = grid[y * cols + x]
        let alone = true
        counts.clear()
        for (let dy = -1; dy <= 1 && alone; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx
            const ny = y + dy
            if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue
            const n = grid[ny * cols + nx]
            if (n === c) {
              alone = false
              break
            }
            counts.set(n, (counts.get(n) || 0) + 1)
          }
        }
        if (alone) out[y * cols + x] = [...counts].sort((a, b) => b[1] - a[1])[0][0]
      }
    }
    return out
  }

  // picks layers from the top down, each time the color that splits into the fewest islands.
  // works on a smaller copy so big images stay fast
  function drawOrder(grid, cols, rows, n) {
    const f = Math.max(1, Math.ceil(Math.sqrt(cols * rows * n * n / 2 / 2e7)))
    const w = Math.ceil(cols / f)
    const h = Math.ceil(rows / f)
    const g = new Int16Array(w * h)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) g[y * w + x] = grid[y * f * cols + x * f]
    }

    const seen = new Int32Array(g.length)
    const queue = new Int32Array(g.length)
    let stamp = 0
    const above = new Uint8Array(n)
    const islands = c => {
      stamp++
      let count = 0
      for (let s = 0; s < g.length; s++) {
        if (g[s] !== c || seen[s] === stamp) continue
        count++
        let head = 0
        let tail = 0
        const push = k => {
          if (seen[k] !== stamp && (g[k] === c || above[g[k]])) {
            seen[k] = stamp
            queue[tail++] = k
          }
        }
        push(s)
        while (head < tail) {
          const k = queue[head++]
          const x = k % w
          if (x > 0) push(k - 1)
          if (x < w - 1) push(k + 1)
          if (k >= w) push(k - w)
          if (k < g.length - w) push(k + w)
        }
      }
      return count
    }

    // the bottom layer covers the whole canvas anyway, so it might as well be the main color
    const counts = new Map()
    for (const c of grid) if (c < n) counts.set(c, (counts.get(c) || 0) + 1)
    if (!counts.size) return []
    const base = [...counts].sort((a, b) => b[1] - a[1])[0][0]
    const left = [...counts.keys()].filter(c => c !== base)
    const top = []
    while (left.length) {
      let pick = 0
      let best = Infinity
      if (left.length > 1) {
        left.forEach((c, i) => {
          const cost = islands(c)
          if (cost < best) {
            best = cost
            pick = i
          }
        })
      }
      const c = left.splice(pick, 1)[0]
      top.push(c)
      above[c] = 1
    }
    return [base, ...top.reverse()]
  }

  // horizontal runs of masked cells, stacked runs with the same span merge into one rect
  function runs(grid, cols, rows, inMask, color) {
    const rects = []
    let prev = new Map()
    for (let y = 0; y < rows; y++) {
      const cur = new Map()
      for (let x = 0; x < cols;) {
        if (!inMask(y * cols + x)) {
          x++
          continue
        }
        const x0 = x
        let own = false
        for (; x < cols && inMask(y * cols + x); x++) {
          if (grid[y * cols + x] === color) own = true
        }
        const key = x0 * 65536 + x
        let r = prev.get(key)
        if (r) {
          r.y1 = y
          r.own = r.own || own
        } else {
          r = { x0, x1: x, y0: y, y1: y, own, links: [] }
          rects.push(r)
        }
        cur.set(key, r)
      }
      prev = cur
    }
    return rects
  }

  // connected trees of rects, parents first. separate pieces get joined with zero-size
  // bridges (the game takes those) so a color usually fits in one packet
  function trees(rects, cols, rows, X, Y) {
    const ending = Array.from({ length: rows }, () => [])
    const starting = Array.from({ length: rows }, () => [])
    for (const r of rects) {
      ending[r.y1].push(r)
      starting[r.y0].push(r)
    }
    for (let y = 0; y + 1 < rows; y++) {
      const a = ending[y].sort((p, q) => p.x0 - q.x0)
      const b = starting[y + 1]
      for (let i = 0, j = 0; i < a.length && j < b.length;) {
        if (a[i].x0 < b[j].x1 && b[j].x0 < a[i].x1) {
          a[i].links.push(b[j])
          b[j].links.push(a[i])
        }
        if (a[i].x1 < b[j].x1) i++
        else j++
      }
    }

    // pieces made only of later colors are skipped, they'd be fully painted over
    const kept = []
    let pieces = 0
    for (const r of rects) {
      if (r.piece !== undefined) continue
      const group = [r]
      r.piece = pieces
      let own = false
      for (let i = 0; i < group.length; i++) {
        own = own || group[i].own
        for (const n of group[i].links) {
          if (n.piece !== undefined) continue
          n.piece = pieces
          group.push(n)
        }
      }
      if (own) kept.push(...group)
      pieces++
    }

    const up = Int32Array.from({ length: pieces }, (_, i) => i)
    const find = i => {
      while (up[i] !== i) i = up[i] = up[up[i]]
      return i
    }
    let left = new Set(kept.map(r => r.piece)).size
    const used = left > 1 ? new Uint8Array(cols * rows) : null
    const join = (a, b, bridge) => {
      bridge.links = [a, b]
      a.links.push(bridge)
      b.links.push(bridge)
      up[find(a.piece)] = find(b.piece)
      left--
    }

    // across gaps in a row, through the middle of the row
    if (left > 1) {
      const byRow = Array.from({ length: rows }, () => [])
      for (const r of kept) for (let y = r.y0; y <= r.y1; y++) byRow[y].push(r)
      for (let y = 0; y < rows && left > 1; y++) {
        const line = byRow[y].sort((p, q) => p.x0 - q.x0)
        const mid = Y(y) + ((Y(y + 1) - Y(y)) >> 1)
        for (let i = 1; i < line.length; i++) {
          const a = line[i - 1]
          const b = line[i]
          if (find(a.piece) === find(b.piece)) continue
          join(a, b, { bridge: true, x: X(a.x1), y: mid, w: X(b.x0) - X(a.x1), h: 0 })
          for (let x = a.x1; x < b.x0; x++) used[y * cols + x] = 1
        }
      }
    }

    // then down columns, without crossing the row bridges
    if (left > 1) {
      const byCol = Array.from({ length: cols }, () => [])
      for (const r of kept) for (let x = r.x0; x < r.x1; x++) byCol[x].push(r)
      for (let x = 0; x < cols && left > 1; x++) {
        const line = byCol[x].sort((p, q) => p.y0 - q.y0)
        const mid = X(x) + ((X(x + 1) - X(x)) >> 1)
        for (let i = 1; i < line.length; i++) {
          const a = line[i - 1]
          const b = line[i]
          if (find(a.piece) === find(b.piece)) continue
          let free = true
          for (let y = a.y1 + 1; y < b.y0 && free; y++) free = !used[y * cols + x]
          if (!free) continue
          join(a, b, { bridge: true, x: mid, y: Y(a.y1 + 1), w: 0, h: Y(b.y0) - Y(a.y1 + 1) })
          for (let y = a.y1 + 1; y < b.y0; y++) used[y * cols + x] = 1
        }
      }
    }

    const out = []
    const seen = new Set()
    for (const r of kept) {
      if (seen.has(r)) continue
      seen.add(r)
      r.parent = null
      const tree = [r]
      for (let i = 0; i < tree.length; i++) {
        for (const n of tree[i].links) {
          if (seen.has(n)) continue
          seen.add(n)
          n.parent = tree[i]
          tree.push(n)
        }
      }
      out.push(tree)
    }
    return out
  }

  // keeps packets a sane size. pieces have to stay connected, so whole subtrees get cut off
  function split(tree) {
    if (tree.length <= MAX_RECTS) return [tree]
    const index = new Map(tree.map((r, i) => [r, i]))
    const kids = tree.map(() => [])
    tree.forEach((r, i) => {
      if (i) kids[index.get(r.parent)].push(i)
    })
    const size = new Int32Array(tree.length)
    const cut = new Uint8Array(tree.length)
    cut[0] = 1
    for (let i = tree.length - 1; i >= 0; i--) {
      let total = 1
      for (const k of kids[i]) total += size[k]
      for (const k of [...kids[i]].sort((a, b) => size[b] - size[a])) {
        if (total <= MAX_RECTS) break
        cut[k] = 1
        total -= size[k]
      }
      size[i] = total
    }
    const parts = []
    tree.forEach((r, i) => {
      if (!cut[i]) return
      // a packet can't start with a bridge, drop it and start from what's behind it
      if (r.bridge) {
        i = kids[i].find(k => !cut[k])
        if (i === undefined) return
        r = tree[i]
      }
      const part = [r]
      for (let j = 0; j < part.length; j++) {
        for (const k of kids[index.get(part[j])]) if (!cut[k]) part.push(tree[k])
      }
      parts.push(part)
    })
    return parts
  }

  // x, y, w, h, then where the parent sits in the list (index * 5)
  function flatten(part, X, Y) {
    const at = new Map(part.map((r, i) => [r, i]))
    const out = []
    for (const r of part) {
      const parent = at.has(r.parent) ? at.get(r.parent) * 5 : 0
      if (r.bridge) {
        out.push(r.x, r.y, r.w, r.h, parent)
        continue
      }
      const x = X(r.x0)
      const y = Y(r.y0)
      out.push(x, y, X(r.x1) - x, Y(r.y1 + 1) - y, parent)
    }
    return out
  }

  function rgb(h) {
    const n = parseInt(h.slice(1), 16)
    return [n >> 16, (n >> 8) & 255, n & 255]
  }

  function hex([r, g, b]) {
    return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1).toUpperCase()
  }

  const CSS = `
    :host { all: initial; position: fixed; z-index: 2147483647; }
    * { box-sizing: border-box; }
    .panel {
      --paper: #fbf8f0; --ink: #1d1b18; --soft: #8d867a; --rule: #e2dbcc; --mark: #ffe15a; --on: #1d1b18; --well: #fff; --shade: #1d1b18;
      width: 226px; background: var(--paper); color: var(--ink);
      border: 2px solid var(--ink); border-radius: 3px; box-shadow: 3px 4px 0 var(--shade);
      font: 12px/1.3 "Segoe UI", system-ui, sans-serif;
    }
    .panel.dark { --paper: #211f1b; --ink: #f1ece2; --soft: #958d7f; --rule: #3e3a32; --mark: #f2cd3a; --well: #2b2823; --shade: #000; }
    button { font: inherit; color: inherit; }
    svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
    .icon { all: unset; display: grid; place-items: center; width: 22px; height: 22px; color: var(--soft); cursor: pointer; }
    .icon:hover { color: var(--ink); }
    mark { background: linear-gradient(transparent 30%, var(--mark) 30%, var(--mark) 88%, transparent 88%); color: var(--on); padding: 0 1px; }

    .bar { display: flex; align-items: center; gap: 1px; padding: 5px 5px 5px 9px; cursor: grab; user-select: none; touch-action: none; }
    .bar b { font-size: 14px; font-weight: 800; letter-spacing: -.2px; }
    .ver { flex: 1; margin-left: 5px; color: var(--soft); font-size: 10px; font-weight: 600; }
    .busy .bar b mark { animation: blink 1s steps(2) infinite; }
    @keyframes blink { 50% { background: none; } }
    .mini { all: unset; display: none; padding: 1px 8px; margin-right: 3px; background: var(--ink); color: var(--paper); font-weight: 700; cursor: pointer; }
    .folded.has .mini { display: block; }
    .folded .body { display: none; }
    .body { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 2px 9px 9px; }

    .stage { position: relative; }
    .drop {
      display: grid; place-items: center; aspect-ratio: 1516 / 848;
      border: 2px dashed var(--soft); background: var(--well); color: var(--soft);
      cursor: pointer; overflow: hidden; touch-action: none;
    }
    .drop span { display: grid; justify-items: center; gap: 4px; font-size: 11px; }
    .drop span svg { width: 22px; height: 22px; stroke-width: 1.6; }
    .drop:hover, .drop.over { border-color: var(--ink); color: var(--ink); }
    .drop canvas { display: none; width: 100%; height: 100%; }
    .has .drop { border: 2px solid var(--ink); cursor: grab; }
    .has .drop canvas { display: block; }
    .has .drop span { display: none; }
    .clear, .frames, .info { position: absolute; display: none; }
    .has .clear, .has .info, .gif .frames, .camming .clear { display: flex; }
    .cam { display: none; position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; transform: scaleX(-1); background: #000; border: 2px solid var(--ink); cursor: pointer; }
    .camming .cam { display: block; }
    .camming .info, .camming .frames { display: none; }
    .count { position: absolute; inset: 0; display: grid; place-items: center; font-size: 54px; font-weight: 800; color: #fff; text-shadow: 0 2px 8px rgba(0,0,0,.6); pointer-events: none; }
    .drop span i { font-style: normal; }
    .clear { top: 5px; right: 5px; width: 18px; height: 18px; background: var(--paper); color: var(--ink); border: 1.5px solid var(--ink); }
    .clear svg { width: 11px; height: 11px; stroke-width: 2.5; }
    .info, .frames { bottom: 5px; height: 18px; align-items: center; padding: 0 5px; background: var(--paper); border: 1.5px solid var(--ink); font-size: 10.5px; font-weight: 600; }
    .info { left: 5px; pointer-events: none; }
    .info:empty { display: none; }
    .frames { right: 5px; gap: 1px; padding: 0; user-select: none; }
    .frames b { min-width: 30px; text-align: center; }
    .frames button { all: unset; width: 14px; text-align: center; font-weight: 800; cursor: pointer; }
    .frames button:hover { background: var(--mark); color: var(--on); }

    .find { display: flex; align-items: center; border-bottom: 2px solid var(--ink); }
    .find input { all: unset; flex: 1; min-width: 0; padding: 3px 1px; font-size: 12px; color: var(--ink); }
    .find input::placeholder { color: var(--soft); }
    .results { display: none; grid-template-columns: repeat(4, 1fr); gap: 4px; position: relative; }
    .searching .results { display: grid; }
    .results button { all: unset; aspect-ratio: 1; background: var(--well); border: 1.5px solid var(--ink); overflow: hidden; cursor: pointer; }
    .results button:hover, .results button.on { box-shadow: 0 0 0 3px var(--mark); }
    .results img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .results p { grid-column: 1 / -1; margin: 0; color: var(--soft); }
    .results .close { position: absolute; top: -7px; right: -7px; width: 16px; height: 16px; aspect-ratio: auto; display: grid; place-items: center; border-radius: 50%; background: var(--ink); color: var(--paper); border: 0; box-shadow: none; }
    .results .close svg { width: 9px; height: 9px; stroke-width: 3; }

    .seg { display: flex; justify-content: space-between; }
    .seg[data-key=style] { display: grid; grid-template-columns: repeat(4, 1fr); row-gap: 3px; }
    .seg[data-key=style] button { justify-self: start; }
    .seg[data-key=move] { flex-wrap: wrap; row-gap: 3px; }
    .seg button { all: unset; padding: 1px 2px; font-size: 12px; color: var(--soft); cursor: pointer; white-space: nowrap; }
    .seg button:hover { color: var(--ink); }
    .seg button.on { color: var(--on); font-weight: 700; background: linear-gradient(transparent 35%, var(--mark) 35%, var(--mark) 90%, transparent 90%); }
    .dark mark, .dark .seg button.on { background: var(--mark); border-radius: 2px; padding: 0 3px; }
    .dark .bars button.on { background: none; padding: 0; }
    .row { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .row .flags { flex: 1; justify-content: flex-end; gap: 6px; }
    .bars { gap: 3px; align-items: flex-end; height: 16px; }
    .bars button { width: 6px; height: 100%; padding: 0; display: flex; align-items: flex-end; background: none !important; }
    .bars i { display: block; width: 100%; background: var(--rule); }
    .bars button:nth-child(1) i { height: 35%; }
    .bars button:nth-child(2) i { height: 55%; }
    .bars button:nth-child(3) i { height: 78%; }
    .bars button:nth-child(4) i { height: 100%; }
    .bars button.lit i { background: var(--ink); }
    .bars button:hover i { background: var(--soft); }
    .busy .seg, .busy .find, .busy .results { opacity: .4; pointer-events: none; }
    .panel:not([data-style=exact]) [data-key=colors],
    .panel:not([data-style=exact], [data-style=pixel]) [data-flag=dither],
    .panel[data-style=dots] [data-key=colors], .panel[data-style=mosaic] [data-key=colors],
    .panel[data-style=outline] [data-flag=over] { opacity: .35; pointer-events: none; }

    .more { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 5px 6px; align-items: center; padding-top: 7px; border-top: 1.5px dashed var(--rule); }
    .more > span { color: var(--soft); font-size: 11px; align-self: start; padding-top: 2px; }
    .more .seg { justify-content: flex-start; flex-wrap: wrap; gap: 3px 10px; }

    .act { display: flex; gap: 5px; }
    .go {
      all: unset; position: relative; flex: 1; padding: 7px; overflow: hidden;
      text-align: center; font-weight: 800; font-size: 13px; letter-spacing: .3px; white-space: pre;
      background: var(--ink); color: var(--paper); cursor: pointer;
    }
    .go:active { transform: translate(1px, 1px); }
    .go i { position: absolute; left: 0; bottom: 0; height: 4px; width: 0; background: var(--mark); transition: width .15s linear; }
    .paused .go { background: var(--mark); color: var(--on); }
    .stop { display: none; width: 31px; height: auto; border: 2px solid var(--ink); color: var(--ink); }
    .stop:hover { background: var(--mark); color: var(--on); }
    .busy .stop { display: grid; }
    .undo { display: none; width: 31px; height: auto; border: 2px solid var(--ink); color: var(--ink); }
    .undo:hover { background: var(--mark); color: var(--on); }
    .can-undo .undo { display: grid; }
    .undoing .go { background: var(--paper); color: var(--ink); box-shadow: inset 0 0 0 2px var(--ink); }
    .find .text svg { width: 16px; height: 16px; }
    .msg { font-size: 11px; color: var(--soft); }
    .msg:empty { display: none; }
    .rate { display: none; gap: 7px; padding: 8px 9px; border: 1.5px dashed var(--ink); }
    .ask .rate { display: grid; }
    .rate p { margin: 0; font-size: 11.5px; line-height: 1.4; color: var(--ink); }
    .rate div { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; }
    .rate-go { all: unset; padding: 3px 10px; background: var(--ink); color: var(--paper); font-size: 11.5px; font-weight: 700; cursor: pointer; }
    .rate-go:hover { background: var(--mark); color: var(--on); }
    .rate-later, .rate-did { all: unset; font-size: 11.5px; color: var(--soft); cursor: pointer; }
    .rate-later:hover, .rate-did:hover { color: var(--ink); }
    .rate-did { display: none; }
    .ask-again .rate-did { display: inline; }
    .links { display: flex; gap: 5px; }
    .links a { flex: 1 1 auto; padding: 3px 6px; text-align: center; font-size: 11px; font-weight: 600; white-space: nowrap; color: var(--ink); text-decoration: none; border: 1.5px solid var(--ink); }
    .links a:hover { background: var(--mark); color: var(--on); }
  `

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount)
  else mount()
})()
