const cgUrls = import.meta.glob('./assets/cgs/*.{png,jpg,jpeg,webp}', {
  eager: true,
  query: '?url',
  import: 'default'
})

const decodedCgCache = []

export function getCutsceneCgCount() {
  return Object.keys(cgUrls).length
}

export async function preloadCutsceneCgs(onItemDone) {
  const entries = Object.entries(cgUrls)
  await Promise.all(entries.map(async ([key, url]) => {
    if (!url) {
      if (typeof onItemDone === 'function') onItemDone()
      return
    }
    const img = new Image()
    img.src = url
    try {
      await img.decode()
      decodedCgCache.push(img)
    } catch (error) {
      console.warn('Could not decode cutscene CG:', key, error)
    } finally {
      if (typeof onItemDone === 'function') onItemDone()
    }
  }))
}

function resolveCgUrl(cg) {
  if (!cg || typeof cg !== 'string') return ''
  const trimmed = cg.trim()
  if (!trimmed) return ''
  const directKey = trimmed.startsWith('./') ? trimmed : `./assets/cgs/${trimmed}`
  if (cgUrls[directKey]) return cgUrls[directKey]
  for (const [key, url] of Object.entries(cgUrls)) {
    if (key.endsWith(`/${trimmed}`)) return url
  }
  if (/^(data:|blob:|https?:\/\/|\/|\.\/)/i.test(trimmed)) return trimmed
  return ''
}

export const CUTSCENES = {
  opening: {
    id: 'opening',
    beats: [
      {
        cg: '01.png',
        mood: 'deep-blizzard',
        kenBurns: 'zoom-in',
        speaker: 'Narrator',
        text: 'One winter evening, a sparrow lay in the snow. He had only one chirp left in him.'
      },
      {
        cg: '02.png',
        mood: 'warm-twilight',
        kenBurns: 'pan-right',
        speaker: 'Narrator',
        text: 'Little Flame heard it and hurried over.'
      },
      {
        cg: '02.png',
        mood: 'warm-twilight',
        kenBurns: 'zoom-in',
        speaker: 'Little Flame',
        text: '“Hello? Was that you?”'
      },
      {
        cg: '03.png',
        mood: 'warm-twilight',
        kenBurns: 'zoom-in',
        speaker: 'Narrator',
        text: 'She lifted him in both mittens and held him close.'
      },
      {
        cg: '03.png',
        mood: 'warm-twilight',
        kenBurns: 'pan-left',
        speaker: 'Little Flame',
        text: '“Oh! You’re so tiny!”'
      },
      {
        cg: '04.png',
        mood: 'warm-twilight',
        kenBurns: 'zoom-out',
        speaker: 'Narrator',
        text: 'She tucked him beneath her collar.'
      },
      {
        cg: '04.png',
        mood: 'warm-twilight',
        kenBurns: 'zoom-in',
        speaker: 'Little Flame',
        text: '“There! You can stay with me. I’m really warm!”'
      },
      {
        cg: '04.png',
        mood: 'violet-frost',
        kenBurns: 'pan-right',
        speaker: 'Narrator',
        text: 'Just then the North Wind drew a long, deep breath.'
      }
    ]
  },
  defeat: {
    id: 'defeat',
    beats: [
      {
        cg: '05.png',
        mood: 'deep-blizzard',
        kenBurns: 'zoom-in',
        speaker: 'Narrator',
        text: 'Out went the flame.'
      },
      {
        cg: '05.png',
        mood: 'deep-blizzard',
        kenBurns: 'pan-left',
        speaker: 'Narrator',
        text: 'Little Flame shivered, and the sparrow laid a wing against her cheek.'
      },
      {
        cg: '05.png',
        mood: 'deep-blizzard',
        kenBurns: 'zoom-out',
        speaker: 'Narrator',
        text: 'It was so cold... that winter.'
      }
    ]
  },
  victory: {
    id: 'victory',
    beats: [
      {
        cg: '06.png',
        mood: 'golden-dawn',
        kenBurns: 'zoom-out',
        speaker: 'Narrator',
        text: 'Twenty times the North Wind blew. Then up came the sun, and still her wick was burning.'
      },
      {
        cg: '06.png',
        mood: 'golden-dawn',
        kenBurns: 'zoom-in',
        speaker: 'Narrator',
        text: 'Little Flame set off for home. The sparrow flew after her, singing all the way.'
      }
    ]
  }
}

const LETTER_INTERVAL_MS = 30

function normalizeBeats(idOrScript) {
  if (!idOrScript) return []
  if (typeof idOrScript === 'string') return CUTSCENES[idOrScript]?.beats || []
  if (Array.isArray(idOrScript)) return idOrScript
  if (Array.isArray(idOrScript.beats)) return idOrScript.beats
  return []
}

export function createCutscenePlayer() {
  const overlay = typeof document !== 'undefined' ? document.querySelector('#cutscene-overlay') : null
  const stage = overlay?.querySelector('.cutscene-stage') || null
  const cgA = overlay?.querySelector('#cutscene-cg-a') || null
  const cgB = overlay?.querySelector('#cutscene-cg-b') || null
  const skipBtn = overlay?.querySelector('#cutscene-skip') || null
  const speakerEl = overlay?.querySelector('#cutscene-speaker') || null
  const textEl = overlay?.querySelector('#cutscene-text') || null
  const dotsEl = overlay?.querySelector('#cutscene-dots') || null
  const nextEl = overlay?.querySelector('#cutscene-next') || null

  let playing = false
  let beats = []
  let beatIndex = 0
  let onCompleteCb = null
  let activeLayer = 0
  let currentCgSrc = ''
  let fullText = ''
  let revealedChars = 0
  let typeTimer = 0

  function cancelTypewriter() {
    if (typeTimer) {
      clearTimeout(typeTimer)
      typeTimer = 0
    }
  }

  function setNextReady(ready) {
    if (nextEl) nextEl.classList.toggle('is-ready', ready)
  }

  function renderDots() {
    if (dotsEl) dotsEl.replaceChildren()
  }

  function showCg(cg, mood) {
    if (stage) stage.dataset.mood = mood || 'warm-twilight'
    const url = resolveCgUrl(cg)
    if (!cgA || !cgB) return

    if (!url) {
      currentCgSrc = ''
      cgA.classList.remove('is-visible')
      cgB.classList.remove('is-visible')
      return
    }

    const activeImg = activeLayer === 0 ? cgA : cgB
    const standbyImg = activeLayer === 0 ? cgB : cgA

    if (url === currentCgSrc && activeImg.classList.contains('is-visible')) {
      return
    }

    currentCgSrc = url
    standbyImg.src = url
    standbyImg.classList.add('is-visible')
    activeImg.classList.remove('is-visible')
    activeLayer = activeLayer === 0 ? 1 : 0
  }

  function tickTypewriter() {
    if (!playing) return
    revealedChars = Math.min(fullText.length, revealedChars + 1)
    if (textEl) textEl.textContent = fullText.slice(0, revealedChars)
    if (revealedChars >= fullText.length) {
      typeTimer = 0
      setNextReady(true)
      return
    }
    typeTimer = window.setTimeout(tickTypewriter, LETTER_INTERVAL_MS)
  }

  function showBeat(index) {
    beatIndex = index
    const beat = beats[beatIndex]
    if (!beat) {
      finish(true)
      return
    }
    cancelTypewriter()
    showCg(beat.cg, beat.mood)

    if (speakerEl) {
      const speaker = (beat.speaker || '').trim()
      const showSpeaker = Boolean(speaker && speaker.toLowerCase() !== 'narrator')
      speakerEl.textContent = showSpeaker ? speaker : ''
      speakerEl.hidden = !showSpeaker
    }

    fullText = String(beat.text || '')
    revealedChars = 0
    if (textEl) textEl.textContent = ''
    setNextReady(false)
    renderDots()

    if (!fullText.length) {
      setNextReady(true)
      return
    }
    typeTimer = window.setTimeout(tickTypewriter, LETTER_INTERVAL_MS)
  }

  function finish(fireCallback) {
    cancelTypewriter()
    const cb = onCompleteCb
    playing = false
    beats = []
    beatIndex = 0
    onCompleteCb = null
    currentCgSrc = ''
    if (overlay) overlay.hidden = true
    if (cgA) {
      cgA.classList.remove('is-visible')
      cgA.removeAttribute('src')
    }
    if (cgB) {
      cgB.classList.remove('is-visible')
      cgB.removeAttribute('src')
    }
    if (fireCallback && typeof cb === 'function') cb()
  }

  function play(idOrScript, onComplete) {
    const nextBeats = normalizeBeats(idOrScript)
    if (!nextBeats.length || !overlay) {
      if (typeof onComplete === 'function') onComplete()
      return
    }
    cancelTypewriter()
    beats = nextBeats
    onCompleteCb = typeof onComplete === 'function' ? onComplete : null
    playing = true
    currentCgSrc = ''
    overlay.hidden = false
    showBeat(0)
  }

  function advance() {
    if (!playing) return
    if (Math.floor(revealedChars) < fullText.length) {
      cancelTypewriter()
      revealedChars = fullText.length
      if (textEl) textEl.textContent = fullText
      setNextReady(true)
      return
    }
    if (beatIndex + 1 < beats.length) {
      showBeat(beatIndex + 1)
    } else {
      finish(true)
    }
  }

  function skip() {
    if (!playing) return
    finish(true)
  }

  function stop() {
    if (!playing && (!overlay || overlay.hidden)) return
    finish(false)
  }

  function isPlaying() {
    return playing
  }

  if (overlay) {
    overlay.addEventListener('pointerdown', e => {
      if (!playing) return
      if (skipBtn && (e.target === skipBtn || skipBtn.contains(e.target))) return
      e.preventDefault()
      advance()
    })
  }

  if (skipBtn) {
    skipBtn.addEventListener('click', e => {
      e.stopPropagation()
      skip()
    })
  }

  return { play, advance, skip, isPlaying, stop }
}
