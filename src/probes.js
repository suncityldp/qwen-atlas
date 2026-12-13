import { plain, tr } from './i18n.js'
import { icon } from './icons.js'
import {
  num,
  clean,
  parts,
  esc,
  two,
  clamp,
  STAGES,
  FINAL,
  stageName,
  vectorFor,
  sum,
  VOCAB,
} from './model.js'

export const signed = (n, d = 5) => (n < 0 ? '−' : '+') + Math.abs(n).toFixed(d)
const option = (value, label, on) => `<option value="${value}" ${on ? 'selected' : ''}>${label}</option>`
const text = t => esc(clean(t))
export const tokenSelect = (ex, index) => `<label class="select-label">${tr('Token')}
  <select data-select="token">${ex.steps.map((step, i) => option(i, two(i + 1) + ' · ' + text(step.text), index === i)).join('')}</select></label>`
export const miniStat = (title, value, color = '') =>
  `<div class="stat"><span>${title}</span><strong style="color:${color}">${value}</strong></div>`
export const readout = (label, value) => `<div class="readout"><span>${label}</span><b>${value}</b></div>`
export const go = (page, label, ico = 'ArrowRight') =>
  `<button class="inline-button" data-open="${page}">${label} ${icon(ico, 15)}</button>`
export const csv = label =>
  `<button class="outline-button" data-do="csv">${icon('Download', 15)} ${label}</button>`
export function download(filename, rows) {
  const url = URL.createObjectURL(new Blob([rows.join('\n') + '\n'], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

export function colorValue(x, max) {
  const color = x < 0 ? [168, 134, 255] : [75, 241, 218]
  const base = [27, 36, 52]
  const t = clamp(Math.abs(x) / (max || 1), 0, 1) ** 0.7
  return 'rgb(' + base.map((v, i) => Math.round(v + t * (color[i] - v))).join(',') + ')'
}
export function heatLegend(clip) {
  return `<div class="heat-legend"><span>−${clip.toPrecision(3)}</span><i></i><span>+${clip.toPrecision(3)}</span></div>`
}
export function heatmap(data, cols, label, id = 'heat') {
  const rows = Math.ceil(data.length / cols)
  const sorted = Array.from(data, Math.abs).sort((a, b) => a - b)
  const clip = sorted[Math.floor(0.98 * sorted.length)] || sorted.at(-1) || 1
  return `<div class="heat-wrap" style="--cols:${cols};--rows:${rows}">
    <canvas id="${id}" tabindex="0" role="slider" aria-valuemin="0" aria-valuemax="${data.length - 1}" aria-valuenow="0" aria-label="${tr('{0}. Arrow keys change the selected cell.', label)}" data-clip="${clip}" data-cols="${cols}"></canvas>
    <span class="heat-focus"></span></div>`
}
export function attachHeat(panel, data, selected, onPick, id = 'heat') {
  const canvas = panel.querySelector('#' + id)
  const cols = Number(canvas.dataset.cols)
  const rows = Math.ceil(data.length / cols)
  const unit = 24
  const clip = Number(canvas.dataset.clip)
  const g = canvas.getContext('2d')
  canvas.width = cols * unit
  canvas.height = rows * unit
  for (let i = 0; i < data.length; i++) {
    g.fillStyle = colorValue(data[i], clip)
    g.fillRect((i % cols) * unit + 1, Math.floor(i / cols) * unit + 1, unit - 2, unit - 2)
  }
  const box = canvas.nextElementSibling
  let cursor = -1
  function pick(n) {
    const i = clamp(n, 0, data.length - 1)
    if (i === cursor) return
    cursor = i
    canvas.setAttribute('aria-valuenow', i)
    canvas.setAttribute('aria-valuetext', `${i}, ${data[i]}`)
    box.style.transform = `translate(${(i % cols) * 100}%,${Math.floor(i / cols) * 100}%)`
    onPick(i)
  }
  const update = e => {
    const r = canvas.getBoundingClientRect()
    const x = clamp(Math.floor((cols * (e.clientX - r.left)) / r.width), 0, cols - 1)
    const y = clamp(Math.floor((rows * (e.clientY - r.top)) / r.height), 0, rows - 1)
    pick(y * cols + x)
  }
  canvas.addEventListener('pointermove', update)
  canvas.addEventListener('pointerdown', update)
  canvas.addEventListener('keydown', e => {
    const delta = {
      ArrowUp: -cols,
      ArrowDown: cols,
      ArrowLeft: -1,
      ArrowRight: 1,
      Home: -data.length,
      End: data.length,
    }[e.key]
    if (delta) {
      e.preventDefault()
      pick(cursor + delta)
    }
  })
  pick(selected)
  return pick
}

function historyChart(pass, dim, stage, experts) {
  const series = [
    pass.embed[dim],
    ...pass.layers.map(l => (experts ? l.moe[dim] : l.attention[dim])),
    pass.output[dim],
  ]
  const mx = Math.max(...series.map(Math.abs)) || 1
  const marks = series
    .map((v, i) => {
      const y = (Math.abs(v) / mx) * 32
      const focus =
        (i === 0 && stage === 0) ||
        (i === 41 && stage === FINAL) ||
        (stage !== FINAL && stage > 0 && i === Math.ceil(stage / 2))
      return `<rect x="${i * 10 + 1}" y="${v >= 0 ? 34 - y : 36}" width="8" height="${Math.max(0.6, y)}" rx="1.4" fill="${v >= 0 ? '#5be9d6' : '#ad96ff'}" opacity="${focus ? 1 : 0.62}" ${focus ? 'stroke="white"' : ''}><title>${i === 0 ? tr('Embedding') : i === 41 ? tr('Readout') : tr('Layer') + ' ' + i} · ${signed(v)}</title></rect>`
    })
    .join('')
  return `<svg class="history" viewBox="0 0 420 70" preserveAspectRatio="none" role="img" aria-label="${tr('Dimension {0} at the embedding, 40 {1} inputs and final readout', dim, experts ? tr('expert') : tr('attention'))}"><path d="M0 35H420" stroke="#39475c"/>${marks}</svg>`
}

export function vectorPanel(ctx, opt) {
  const { pass, frame, ex } = ctx
  const { index, stage } = frame
  const vec = opt.ple ? pass.ple : vectorFor(pass, stage)
  const experts = !opt.ple && frame.kind === 'moe'
  const mean = sum(vec) / vec.length
  const norm = Math.sqrt(vec.reduce((a, b) => a + b * b, 0))
  const selected = opt.dim ?? 0
  return {
    title: tr('Inside the token vector'),
    kicker: text(pass.text) + '  /  ID ' + pass.id,
    body: `<div class="dialog-tools">
      ${tokenSelect(ex, index)}
      ${
        opt.ple
          ? `<strong>${tr('Combined n-gram lookup')}</strong>`
          : `<label class="select-label">${tr('Stage')}
        <select data-select="stage">${Array.from({ length: STAGES }, (_, i) => option(i, stageName(i), stage === i)).join('')}</select></label>
      <div class="button-pair"><button class="square" data-do="earlier" aria-label="${tr('Previous operation')}" ${!stage ? 'disabled' : ''}>${icon('ChevronLeft')}</button><button class="square" data-do="later" aria-label="${tr('Next operation')}" ${stage === FINAL ? 'disabled' : ''}>${icon('ChevronRight')}</button></div>`
      }
      ${csv('CSV')}
    </div>
    <p>${opt.ple ? tr('Sixteen 128-value rows join end to end. The model uses this vector to update four residual streams.') : stage === 0 ? tr('The token ID selects a row of the embedding table. The same ID always starts with the same vector, before context changes it.') : stage === FINAL ? tr('A learned gate mixes four residual streams into this vector. A dot product with each output row produces the next-token scores.') : stage % 2 ? tr('This is the 2,048-value input to attention after the four residual streams have been normalized and mixed.') : tr('After the attention update, a second mixer produces this input for the router and all nine active experts.')}${plain(opt.ple ? 'Sixteen groups of 128 make one list of 2,048.' : stage === 0 ? 'The same piece starts with the same list of numbers in every sentence.' : stage === FINAL ? 'The model has combined its notes and can now score possible next words.' : stage % 2 ? 'This is the information the model has before it looks back at the text.' : 'The chosen helpers all start with this same list of clues.')}</p>
    <div class="heat-header"><span class="ins-title">${tr('64 × 32 · All 2,048 values')}</span><span class="heat-tip">${tr('Point or tap to inspect')}</span></div>
    ${heatmap(vec, 64, tr('Token vector'))}
    <div class="heat-header"><label class="probe-index">${tr('Dimension')} <input id="dim" type="number" min="0" max="2047" value="${selected}"><b id="read-value"></b></label><span id="vector-legend"></span></div>
    <div class="stat-grid">${miniStat(tr('Minimum'), signed(Math.min(...vec), 4), 'var(--violet)')}${miniStat(tr('Mean'), signed(mean, 5))}${miniStat(tr('Maximum'), signed(Math.max(...vec), 4), 'var(--teal)')}${miniStat(tr('L₂ norm'), norm.toFixed(4))}</div>
    <section class="sub-section"><h3>${tr('Follow dimension')} <span id="coordinate"></span> ${tr('through the model')}</h3>
      <div id="history"></div>
      <div class="axis"><span>${tr('Embedding')}</span><span>${tr('40 {0} inputs', experts ? tr('expert') : tr('attention'))}</span><span>${tr('Readout')}</span></div></section>
    <p class="fine">${tr('Dimensions are numbered 0–2,047, from left to right in each row. Color saturates at the 98th percentile of absolute values. Numbers are rounded to half precision for replay.')}${plain('Numbering starts at 0. The first square is 0 and the last is 2,047.')}</p>
    <div class="sub-actions">${go('matrices', tr('Explore the weights'))}${go('math', tr('Compute a logit'))}</div>`,
    mount(root) {
      const input = root.querySelector('#dim')
      const pick = attachHeat(root, vec, selected, i => {
        opt.dim = i
        input.value = i
        root.querySelector('#read-value').textContent = signed(vec[i], 7)
        root.querySelector('#read-value').style.color = vec[i] < 0 ? 'var(--violet)' : 'var(--teal)'
        root.querySelector('#coordinate').textContent = i
        root.querySelector('#history').innerHTML = historyChart(pass, i, opt.ple ? -1 : stage, experts)
      })
      input.onchange = () => {
        pick(Math.round(+input.value))
        input.value = opt.dim
      }
      root.querySelector('#vector-legend').innerHTML = heatLegend(+root.querySelector('#heat').dataset.clip)
    },
    csv() {
      download(`Qwen4-token-${index + 1}-${pass.id}-${opt.ple ? 'ple' : stage}`, [
        'dimension,value',
        ...Array.from(vec, (v, i) => i + ',' + v),
      ])
    },
  }
}

export function temperatureChoices(pass, index) {
  const t = [0.5, 1, 1.5, 2][index]
  return pass.choices.map(([id, txt, prob, logit]) => [
    id,
    txt,
    Math.exp((logit - pass.choices[0][3]) / t) / pass.partition[index],
    logit,
  ])
}
export function probabilitiesPanel({ pass, frame, ex }, opt) {
  const temp = opt.temp ?? 1
  const choices = temperatureChoices(pass, temp)
  const rest = clamp(1 - sum(choices.map(x => x[2])), 0, 1)
  const [id, picked] = choices[0]
  const prompt = frame.index < ex.count - 1
  const last = frame.index === ex.steps.length - 1
  return {
    title: tr('Which token comes next?'),
    kicker: tr('Prediction after “') + text(pass.text) + '”',
    body: `<p>${tr('The output matrix scores {0} vocabulary slots. Softmax turns these raw scores, called logits, into probabilities that sum to one.', num(VOCAB))}${plain('The model turns its scores into shares that add up to 100%.')}</p>
      <div class="dialog-tools temperature">${tokenSelect(ex, frame.index)}
      <div class="choice-group"><span>${tr('Temperature')}</span><div class="segmented">${[0.5, 1, 1.5, 2].map((n, i) => `<button data-temp="${i}" aria-pressed="${temp === i}">${n.toFixed(1)}</button>`).join('')}</div></div></div>
      <div class="score-table"><div class="score-row score-header"><span>${tr('Token')}</span><span>ID</span><span>Logit</span><span>${tr('Probability')}</span></div>
      ${choices.map(([k, txt, p, l], i) => `<div class="score-row ${i === 0 ? 'best' : ''}"><strong title="${esc(parts(txt))}">${esc(parts(txt))}</strong><span>${k}</span><span>${l.toFixed(3)}</span><div><i style="--v:${p * 100}%"></i><b>${(p * 100).toFixed(2)}%</b></div></div>`).join('')}
      <div class="score-row other"><span>${tr('All other slots')}</span><div><i style="--v:${rest * 100}%"></i><b>${(rest * 100).toFixed(2)}%</b></div></div></div>
      <p class="callout-note">${prompt ? `${tr('The prompt supplies')} <b>${text(ex.steps[frame.index + 1].text)}</b> ${tr('next. During prompt processing the model’s best guess can differ from the text it reads.')}` : last ? `${tr('The example ends here.')} <b>${text(picked)}</b> ${tr('is the model’s top guess for a further token.')}` : `${tr('Greedy decoding selects')} <b>${text(picked)}</b> ${tr('(ID {0}). This token is appended to the text and becomes the next input.', id)}`}${plain(prompt ? 'The next piece is already written in the input.' : last ? 'The top guess is not added to this example.' : 'The first item in the list gets added to the text.')}</p>
      <p class="fine">${tr('A lower temperature concentrates probability on high scores. Here you can change the distribution while the recorded greedy sequence stays fixed. The chart in Model view uses 1.0. The symbol ␣ represents a space.')}${plain('Lower the temperature and the leading choice gets a bigger share of the pie.')}</p>
      <div class="sub-actions">${go('output', tr('Inspect the LM head'))}${go('math', tr('Calculate the top logit'))}</div>`,
  }
}
