import { plain, tr } from './i18n.js'
import { icon } from './icons.js'
import { sparse, clean, esc, two, pct, vectorFor, stageName, A, M } from './model.js'
import { wave } from './charts.js'

export function miniRouter(info) {
  const selected = new Map(Array.from(info.ids, (id, i) => [id, i]))
  const dots = Array.from(info.router, (logit, i) => {
    const rank = selected.get(i)
    const active = rank !== undefined
    const color = active ? (rank === 0 ? '#ffd991' : '#bd9bff') : '#364056'
    const x = (i % 16) * 6,
      y = Math.floor(i / 16) * 6
    return `<rect x="${x}" y="${y}" width="4.3" height="4.3" rx="1.1" fill="${color}"/>`
  })
  return `<svg viewBox="0 0 95 95" class="mini-router" role="img" aria-label="${tr('Eight highlighted entries in a 16 by 16 expert map')}">${dots.join('')}</svg>`
}

export function layerInspector(pass, frame, cursor) {
  const info = pass.layers[cursor - 1]
  const qsa = sparse(cursor),
    ple = cursor === 2
  const title = qsa ? tr('Sparse attention') : 'Gated DeltaNet'
  const blurb = qsa
    ? tr('16 heads read') + ' ' + (frame.index + 1) + tr(frame.index ? ' tokens' : ' token')
    : tr('32 memory updates')
  const focusStage =
    frame.stage === A(cursor) ? tr('Attention') : frame.stage === M(cursor) ? tr('Experts') : null
  return `<div class="ins-head"><h2>${tr('{0}Layer inspector', icon('Layers', 18))}</h2>
    <button data-action="panel" class="square" aria-label="${tr('Hide inspector')}" title="${tr('Hide inspector')}">${icon('PanelRightClose', 17)}</button></div>
    <div class="ins-block layer-block">
      <div class="layer-step">
        <button data-action="prevLayer" aria-label="${tr('Previous layer')}" class="square" ${cursor === 1 ? 'disabled' : ''}>${icon('ChevronLeft', 16)}</button>
        <button data-popup="layers" class="layer-index" aria-label="${tr('Choose layer')}" aria-expanded="false">${tr('Layer {0}', two(cursor))} <span>/ 40</span> ${icon('ChevronDown', 15)}</button>
        <button data-action="nextLayer" aria-label="${tr('Next layer')}" class="square" ${cursor === 40 ? 'disabled' : ''}>${icon('ChevronRight', 16)}</button>
      </div>
      <button class="vector-preview layer-vector" data-action="vector" aria-label="${tr('Open layer vector')}">
        <span class="ins-line"><span class="ins-title">${esc(clean(pass.text))}</span><span class="mini-link">${focusStage || stageName(frame.stage)} · 2,048 ${icon('Maximize2', 12)}</span></span>
        <span class="wave">${wave(vectorFor(pass, frame.stage), 96)}</span>
      </button>
    </div>
    <div class="ins-block layer-info">
      ${ple ? `<button data-action="ple" class="detail-link"><span>${tr('{0}N-gram lookup', icon('Hash', 17))}</span><b>${tr('16 rows {0}', icon('ArrowUpRight', 15))}</b></button>` : ''}
      <button class="detail-link" data-action="attention"><span>${icon('Waypoints', 17)}${title}</span><b>${icon('ArrowUpRight', 16)}</b></button>
      <span class="note">${blurb}</span>${plain(qsa ? 'Imagine 16 readers each noticing different words.' : 'Imagine 32 readers each updating their own notes.')}
    </div>
    <div class="ins-block layer-info">
      <button class="detail-link" data-action="experts"><span>${tr('{0}Expert routing', icon('Grid2x2', 16))}</span><b>${icon('ArrowUpRight', 16)}</b></button>
      <button data-action="experts" class="expert-thumb">
        ${miniRouter(info)}
        <span><strong>8 <span class="muted">/ 256</span></strong><small>${tr('routed + 1 shared')}</small><small class="winner">#${info.ids[0]} · ${pct(info.scores[0])}</small></span>
      </button>${plain('Eight are picked. One always joins in.')}
    </div>
    <div class="layer-actions">
      <button class="wide-action" data-action="flow">${tr('{0}Matrix flow', icon('Workflow', 16))}</button>
      <button class="outline-button" data-action="matrices" aria-label="${tr('Explore matrices')}">${tr('{0}Matrices', icon('Grid3x3', 15))}</button>
    </div>`
}
