import { plain, setupLanguage, tr } from './i18n.js'
import { scaleView } from './scale.js'
import { fillIcons, icon } from './icons.js'
import { SceneView } from './scene.js'
import {
  clean,
  esc,
  parts,
  clamp,
  two,
  examples,
  readPass,
  vectorFor,
  stageName,
  position,
  playbackTick,
  advance,
  maxTick,
  STAGES,
  FINAL,
  A,
  N,
  sparse,
  layerName,
} from './model.js'
import { wave, drawGrid, chanceRows } from './charts.js'

import { attachMenus } from './menus.js'
import { makeDialog } from './dialog.js'
import { layerInspector } from './inspect.js'
import { setupMusic } from './music.js'

const $ = s => document.querySelector(s)
const $$ = s => [...document.querySelectorAll(s)]
setupLanguage(() => {
  menus.reflectStep()
  reflectPlayback()
  reflectFormat()
  fullscreenState()
  scene.clearHover()
  scene.labels.translate(pass)
  if (state.view === 'scale') renderScale()
  update(true)
})
fillIcons()
const music = setupMusic()
const state = {
  example: 'fox',
  view: 'model',
  playing: false,
  tick: (examples.fox.count - 1) * STAGES,
  speed: 1,
  step: 'token',
  collapsed: false,
  plain: false,
  grid: false,
  cursor: 1,
}
const trace = () => examples[state.example]
const scene = new SceneView($('#viewport'), selectPart)
let pass, frame, stamp, lastInspectorLayer
const read = () => ({ pass, frame, ex: trace(), layer: state.cursor, scene, music })
const menus = attachMenus({
  state,
  playing,
  read,
  choose,
  seek,
  record: () => dialog.open('record'),
  join: () => {
    if (!state.plain) act('format')
  },
})
const dialog = makeDialog({ scene, playing, seek, read, navigate: changeView, choose })
const inspector = $('#inspector')

function tokenInspector() {
  const context = frame.index < trace().count
  return `<div class="ins-head"><h2>${tr('{0}Token inspector', icon('ScanSearch', 19))}</h2>
    <button data-action="panel" class="square" aria-label="${tr('Hide inspector')}" title="${tr('Hide inspector')}">${icon('PanelRightClose', 17)}</button></div>
    <div class="ins-block">
      <div class="ins-line"><span class="eyebrow">${tr('Current token')}</span><span class="note">${context ? tr('Prompt') : tr('Generated')}</span></div>
      <div class="current-row"><strong class="focus-token ${clean(pass.text).length > 9 ? 'long' : ''}" title="${esc(parts(pass.text))}">${esc(clean(pass.text))}</strong><span class="token-meta">ID ${pass.id}</span></div>
      <button class="vector-preview" data-action="vector" aria-label="${tr('Explore all 2,048 vector dimensions')}">
        <span class="ins-line"><span class="ins-title">${tr('Token vector')}</span><span class="mini-link">${tr('2,048 dims {0}', icon('Maximize2', 13))}</span></span>
        <span class="wave">${state.grid ? `<canvas width="64" height="32" role="img" aria-label="${tr('64 by 32 signed activation grid')}"></canvas>` : wave(vectorFor(pass, frame.stage))}</span>
      </button>
      <div class="vec-legend">
        <span><i class="key"></i>${tr('Positive')}</span><span><i class="key negative"></i>${tr('Negative')}</span>
        <button data-action="grid" aria-pressed="${state.grid}" aria-label="${tr('Show all 2,048 values as a grid')}" title="${state.grid ? tr('Switch to signed peaks') : tr('Switch to the full 64 × 32 vector')}">
          ${state.grid ? icon('AudioLines', 14) + tr('Peaks') : icon('Grid2x2', 13) + tr('Grid')}
        </button>
      </div>
    </div>
    <div class="ins-block">
      <div class="ins-line"><span class="ins-title">${tr('Next token probabilities')}</span>
      <button class="ins-row ins-action" data-action="probs" aria-label="${tr('Inspect the top 10 probabilities')}" title="${tr('Top 10 probabilities')}">${icon('ArrowUpRight', 16)}</button></div>
      <div class="predictions">${chanceRows(pass.choices.slice(0, 4))}</div>
      <div class="ins-bottom">${icon('Lightbulb', 15)}<span>${frame.index < trace().count - 1 ? tr('The next token comes from the prompt.') : frame.index === trace().steps.length - 1 ? tr('Recording complete. Scores preview a possible continuation.') : tr('Greedy decoding picks the top score.')}${plain(frame.index < trace().count - 1 ? 'The next piece is already written in the input.' : frame.index === trace().steps.length - 1 ? 'The top guess is not added to this example.' : 'The first item in the list gets added to the text.')}</span></div>
    </div>`
}

function updateSentence() {
  const ex = trace()
  const n = Math.max(ex.count, frame.index + 1)
  let content = ''
  for (let i = 0; i < n; i++) {
    const s = ex.steps[i],
      active = i === frame.index
    if (!state.plain && i === ex.count) content += icon('ArrowRight', 18)
    content += `<button class="token ${i >= ex.count ? 'gen' : ''} ${i > frame.index ? 'after' : ''}" data-token="${i}" ${active ? 'aria-current="true"' : ''} title="${esc(parts(s.text))} · ID ${s.id}">${esc(state.plain ? s.text.replaceAll('\n', '↵') : clean(s.text))}</button>`
  }
  if (!state.plain && n === ex.count && n < ex.steps.length) content += icon('ArrowRight', 18)
  if (n < ex.steps.length) content += '<i class="caret"></i>'
  const sentence = $('#sentence')
  sentence.classList.toggle('plain', state.plain)
  sentence.innerHTML = content
  revealToken()
  $('#token-count').textContent = `${frame.index + 1} / ${ex.steps.length}`
  $('#marks').innerHTML = ex.steps
    .map(
      (_, i) =>
        `<i style="left:${(100 * i * STAGES) / maxTick(ex)}%" class="${i <= frame.index ? 'before' : ''}"></i>`,
    )
    .join('')
  $('#announce').textContent = ex.steps
    .slice(0, n)
    .map(s => s.text)
    .join('')
}

function revealToken() {
  const sentence = $('#sentence')
  const current = sentence.querySelector('button[aria-current]')
  if (!current || !sentence.offsetWidth) return
  const container = sentence.getBoundingClientRect(),
    cell = current.getBoundingClientRect()
  if (cell.right > container.right - 16) sentence.scrollLeft += cell.right - container.right + 40
  if (cell.left < container.left + 8) sentence.scrollLeft -= container.left - cell.left + 20
}
new ResizeObserver(revealToken).observe($('#sentence'))

function update(force = false) {
  const ex = trace()
  const next = position(state.tick, ex)
  const changed = !frame || next.index !== frame.index || stamp !== state.example
  const newStage = force || changed || next.stage !== frame.stage
  frame = next
  if (changed) {
    pass = readPass(state.example, frame.index)
    stamp = state.example
    updateSentence()
  }
  const atLayer = frame.stage > 0 && frame.stage < FINAL
  state.cursor = frame.layer
  const scrub = $('#scrub')
  scrub.max = maxTick(ex)
  scrub.value = Math.floor(state.tick)
  $('.timeline').style.setProperty('--pct', (state.tick / maxTick(ex)) * 100 + '%')
  if (newStage) {
    scrub.setAttribute(
      'aria-valuetext',
      tr('Token {0}, {1}, {2}', frame.index + 1, clean(pass.text), stageName(frame.stage)),
    )
    const ended = state.tick >= maxTick(ex)
    $('#now-text').textContent = ended ? tr('Example complete') : stageName(frame.stage)
    if (!state.playing) reflectPlayback()
    $('#now-dot').style.background = ['var(--teal)', 'var(--sky)', 'var(--violet)', 'var(--gold)'][
      ['embed', 'attention', 'moe', 'output'].indexOf(frame.kind)
    ]
    if (state.view !== 'scale') {
      scene.set(state.view, pass, state.cursor, frame.kind === 'moe', state.playing, ex)
      if (!state.collapsed) {
        if (
          force ||
          changed ||
          !inspector.querySelector('.wave') ||
          (state.view === 'layer' && state.cursor !== lastInspectorLayer)
        ) {
          inspector.innerHTML =
            state.view === 'layer' ? layerInspector(pass, frame, state.cursor) : tokenInspector()
          lastInspectorLayer = state.cursor
        } else {
          if (!state.grid || state.view === 'layer')
            inspector.querySelector('.wave').innerHTML = wave(
              vectorFor(pass, frame.stage),
              state.view === 'layer' ? 96 : 116,
            )
          const text = inspector.querySelector('.layer-vector .mini-link')
          if (text)
            text.innerHTML =
              (frame.kind === 'moe'
                ? tr('Experts')
                : frame.kind === 'attention'
                  ? tr('Attention')
                  : stageName(frame.stage)) +
              ' · 2,048 ' +
              icon('Maximize2', 12)
        }
        if (state.grid && state.view === 'model')
          drawGrid(inspector.querySelector('.wave canvas'), vectorFor(pass, frame.stage))
      }
    }
    $('#layer-name').textContent = tr('Layer {0} · {1}', two(state.cursor), layerName(state.cursor))
    $('#layer-stats').innerHTML =
      `<span>16 ${sparse(state.cursor) ? tr('query') : 'QK'}<span class="layer-extra"> ${tr('heads')}</span> · ${sparse(state.cursor) ? '2 KV' : '32 V'}<span class="layer-extra"> ${tr('heads')}</span></span><i></i><span>8 <span class="layer-extra">${tr('routed')} </span>${tr('experts + 1 shared')}</span>`
    $('[data-action=back]').disabled = state.tick <= 0
    $('[data-action=next]').disabled = state.tick >= maxTick(ex)
    scene.dirty = true
  }
  scene.current = atLayer ? frame.layer : 0
  scene.lookupProgress = Math.min(1, (state.tick % STAGES) / A(2))
  if (newStage && state.view === 'model') scene.mark(atLayer ? frame.layer : 0)
  const local = ((state.tick % 1) + (frame.kind === 'moe' ? 1 : 0)) * 0.5
  scene.phase =
    state.view === 'model'
      ? frame.stage === 0
        ? 0.02
        : frame.stage === FINAL
          ? 0.98
          : 0.08 + ((frame.layer - 1 + local) * 0.84) / N
      : frame.stage === 0
        ? 0
        : frame.stage === FINAL
          ? 1
          : local
}
function reflectPlayback() {
  const label = state.playing ? 'Pause' : state.tick >= maxTick(trace()) ? 'Replay' : 'Play'
  const node = $('.play')
  if (node.dataset.playback === tr(label)) return
  node.dataset.playback = tr(label)
  node.innerHTML = icon(label === 'Replay' ? 'RefreshCw' : label, 20)
  node.setAttribute('aria-label', tr(label))
  node.title = tr(label) + ' ' + tr('(Space)')
}
function playing(flag) {
  state.playing = flag
  reflectPlayback()
  scene.dirty = true
}
function seek(tick) {
  playing(false)
  state.tick = clamp(tick, 0, maxTick(trace()))
  update(true)
}
function choose(key) {
  if (key === 'custom') stamp = null
  state.example = key
  state.cursor = 1
  seek((trace().count - 1) * STAGES + (state.view === 'layer' ? 1 : 0))
}
function stepBy(dir, unit = state.step) {
  const dest = advance(state.tick, trace(), unit, dir)
  if (
    ['token', 'word'].includes(unit) &&
    state.view === 'layer' &&
    dest < maxTick(trace()) &&
    Math.floor(dest / STAGES) !== frame.index
  )
    return seek(dest + frame.stage)
  seek(dest)
}
function selectPart(id) {
  playing(false)
  if (id === 'overview') {
    changeView('model')
  } else if (id.startsWith('layer-')) {
    const n = +id.slice(6)
    if (frame.layer !== n || frame.stage === 0 || frame.stage === FINAL) seek(frame.index * STAGES + A(n))
    if (state.view !== 'layer') changeView('layer')
  } else if (id === 'token') {
    seek(frame.index * STAGES)
    dialog.open('vector')
  } else if (id === 'stack') {
    changeView('layer')
  } else if (id.startsWith('expert-')) {
    dialog.open('experts', { rank: +id.slice(7) })
  } else if (id.startsWith('projection-')) {
    const i = +id.slice(-1)
    const key = sparse(state.cursor)
      ? ['self_attn.q_proj', 'self_attn.k_proj', 'self_attn.v_proj'][i]
      : [
          'linear_attn.in_proj_qkv',
          'linear_attn.in_proj_a',
          'linear_attn.in_proj_b',
          'linear_attn.in_proj_z',
        ][i]
    dialog.open('matrices', { key })
  } else if (id === 'ple' || id === 'ngram' || id.startsWith('ngram-')) {
    seek(frame.index * STAGES + A(2))
    dialog.open('ple')
  } else if (id === 'attnOut') {
    dialog.open('matrices', { key: sparse(state.cursor) ? 'self_attn.o_proj' : 'linear_attn.out_proj' })
  } else {
    dialog.open(id)
  }
}
function changeView(view) {
  const previous = state.view
  state.view = view
  playing(false)
  for (const button of $$('[data-view]')) {
    if (button.dataset.view === view) button.setAttribute('aria-current', 'page')
    else button.removeAttribute('aria-current')
  }
  const scale = view === 'scale',
    layer = view === 'layer'
  $('#explorer').hidden = scale
  $('#parameters').hidden = !scale
  $('#player').hidden = scale
  $('#app').classList.toggle('scale-view', scale)
  $('#explorer').classList.toggle('is-layer', layer)
  if (scale) renderScale()
  $('#model-title').hidden = layer
  $('#layer-title').hidden = !layer
  $('#layers-menu').hidden = !layer
  $('#layer-alone').hidden = !layer
  scene.clearHover()
  if (state.view !== 'scale') revealToken()
  if (layer && (frame.stage === 0 || frame.stage === FINAL))
    state.tick = frame.index * STAGES + A(state.cursor)
  update(true)
  scene.resize()
  if (!scene.reduce && previous !== view && previous !== 'scale' && !scale) {
    for (const target of [layer ? $('#layer-title') : $('#model-title'), inspector]) {
      target.animate(
        [
          { opacity: 0.48, transform: 'translateY(5px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        { duration: 290, easing: 'cubic-bezier(.2,.75,.24,1)' },
      )
    }
  }
}

const renderScale = scaleView($('#parameters'), { read, seek, navigate: changeView, open: dialog.open })
function reflectFormat() {
  const format = $('[data-action=format]')
  format.title = state.plain ? tr('Show individual tokens') : tr('Show joined text')
  format.setAttribute('aria-label', format.title)
}
function fullscreenState() {
  const full = !!document.fullscreenElement || document.body.classList.contains('focus-mode')
  const btn = $('[data-action=fullscreen]')
  btn.title = full ? tr('Exit full screen (F)') : tr('Full screen (F)')
  btn.setAttribute('aria-label', full ? tr('Exit full screen') : tr('Full screen'))
  btn.innerHTML = icon(full ? 'Minimize' : 'Maximize', 17)
  scene.resize()
}
document.addEventListener('fullscreenchange', fullscreenState)
async function fullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else if (document.body.classList.contains('focus-mode')) document.body.classList.remove('focus-mode')
    else await document.documentElement.requestFullscreen()
  } catch {
    document.body.classList.toggle('focus-mode')
  }
  fullscreenState()
}
function act(action) {
  switch (action) {
    case 'isolate':
      scene.isolate(!scene.isolated)
      $('#layer-alone').setAttribute('aria-checked', scene.isolated)
      break
    case 'plus':
      scene.zoom(1.23)
      break
    case 'minus':
      scene.zoom(0.812)
      break
    case 'resetView':
      scene.reset()
      break
    case 'play':
      if (state.tick >= maxTick(trace())) seek(0)
      playing(!state.playing)
      break
    case 'grid': {
      state.grid = !state.grid
      update(true)
      inspector.querySelector('[data-action=grid]').focus({ preventScroll: true })
      break
    }
    case 'format': {
      state.plain = !state.plain
      const format = $('[data-action=format]')
      format.innerHTML = icon(state.plain ? 'Braces' : 'Type', 16)
      reflectFormat()
      format.setAttribute('aria-pressed', state.plain)
      updateSentence()
      break
    }
    case 'restart':
      seek(0)
      break
    case 'back':
    case 'next':
      stepBy(action === 'next' ? 1 : -1)
      break
    case 'prevLayer':
    case 'nextLayer':
      seek(frame.index * STAGES + A(state.cursor + (action === 'nextLayer' ? 1 : -1)))
      break
    case 'fullscreen':
      fullscreen()
      break
    case 'guide':
    case 'settings':
    case 'about':
    case 'attention':
    case 'experts':
    case 'flow':
    case 'layerHelp':
    case 'vector':
    case 'probs':
    case 'matrices':
    case 'ple':
      dialog.open(action)
      break
    case 'panel':
      state.collapsed = !state.collapsed
      $('#show-panel').hidden = !state.collapsed
      inspector.hidden = state.collapsed
      $('#explorer').classList.toggle('wide', state.collapsed)
      update(true)
      break
  }
}
document.addEventListener('click', e => {
  const button = e.target.closest('button')
  if (!button) return
  const { action, view, token, popup } = button.dataset
  if (popup) return menus.open(button)
  if (action) act(action)
  if (view) changeView(view)
  if (token != null) seek(+token * STAGES + (state.view === 'layer' ? frame.stage : 0))
})
$('#scrub').addEventListener('input', e => seek(+e.target.value))

document.addEventListener('keydown', e => {
  if (dialog.isOpen() || !$('#popover').hidden || e.metaKey || e.altKey || e.ctrlKey) return
  if (e.target.matches('select,textarea,input:not(#scrub),[contenteditable]')) return
  if (e.key === '?' && !e.repeat) {
    e.preventDefault()
    return dialog.open('guide')
  }
  if (state.view === 'scale') return
  if (
    e.key === ' ' &&
    e.target.closest('button') &&
    e.target.matches(':focus-visible') &&
    e.target !== $('.play')
  )
    return
  const key = e.key.toLowerCase()
  const action = {
    ' ': 'play',
    home: 'restart',
    '+': 'plus',
    '=': 'plus',
    '-': 'minus',
    r: 'resetView',
    i: 'panel',
    f: 'fullscreen',
  }[key]
  if (action) {
    if (!e.repeat || ['plus', 'minus'].includes(action)) act(action)
  } else if (key === 'arrowleft' || key === 'arrowright') {
    stepBy(key === 'arrowleft' ? -1 : 1, e.shiftKey ? 'layer' : state.step)
  } else if (key === 'o' && state.view === 'layer') act('isolate')
  else if (
    key === 'escape' &&
    state.view === 'layer' &&
    !document.body.classList.contains('focus-mode') &&
    !document.fullscreenElement
  )
    changeView('model')
  else if (key === 'l') scene.setLabels(!scene.showLabels)
  else if (key === 'escape' && document.body.classList.contains('focus-mode')) fullscreen()
  else if (key === 'end') seek(maxTick(trace()))
  else return
  e.preventDefault()
})
let prev = performance.now()
function loop(now) {
  const dt = Math.min(0.12, (now - prev) / 1000)
  prev = now
  if (state.view !== 'scale' && !dialog.isOpen()) {
    if (state.playing) {
      state.tick = Math.min(
        maxTick(trace()),
        playbackTick(state.tick, dt * state.speed, state.view === 'model'),
      )
      if (state.tick >= maxTick(trace())) playing(false)
      update()
    }
    scene.tick(dt, now, state.playing, state.speed)
  }
  requestAnimationFrame(loop)
}
update()
requestAnimationFrame(loop)
