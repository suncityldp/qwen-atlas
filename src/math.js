import { plain, tr } from './i18n.js'
import { icon } from './icons.js'
import { clean, esc, matrixCrop, num, pct, projectionKeys, sparse, two } from './model.js'
import { attachHeat, csv, download, go, heatmap, miniStat, signed, tokenSelect } from './probes.js'

// A complete dot product, including every partial sum, uses the same rounded
// inputs a reader can inspect and export. No fitted or invented numbers.
export function measureRow(pass, layer, kind, data) {
  const info = pass.layers[layer - 1]
  const isHead = kind === 'output'
  const key = projectionKeys(layer)[kind]
  const row = isHead ? pass.winningRow : matrixCrop(key + '[0]', layer, data).values
  const input = isHead ? pass.output : kind === 'query' ? info.attention : info.moe
  const terms = Float64Array.from(row, (w, i) => w * input[i])
  const sums = new Float64Array(terms.length)
  let largest = 0,
    total = 0,
    positive = 0,
    negative = 0
  terms.forEach((value, i) => {
    sums[i] = total += value
    if (value > 0) positive += value
    else negative += value
    if (Math.abs(value) > Math.abs(terms[largest])) largest = i
  })
  return { input, row, terms, sums, total, positive, negative, largest }
}

export function mathPanel({ pass, frame, ex, layer }, opt) {
  const kind = opt.product || 'output'
  const { input, row, terms, sums, largest, total, positive, negative } = measureRow(pass, layer, kind)
  const [id, txt, , actual] = pass.choices[0]
  const info = pass.layers[layer - 1]
  const descriptions = {
    output: {
      title: tr('Next-token logit'),
      input: tr('Final vector'),
      summary: 'Pair up the numbers, multiply each pair, then add the results to get one score.',
      label: '“' + esc(clean(txt)) + '”',
      score: actual.toFixed(4),
      text: `${tr('Multiply each value of the final vector for')} <b>${esc(clean(pass.text))}</b> ${tr('by the matching weight in the output row for')} <b>${esc(clean(txt))}</b>${tr('. Add all 2,048 products to get one logit. The model does this for every row.')}`,
      reference: miniStat(tr('Original logit'), actual.toFixed(4), 'var(--gold)'),
      note: tr(
        'Rounding changed the sum by {0}. Probabilities use the original 32-bit score.',
        Math.abs(total - actual).toPrecision(3),
      ),
    },
    query: {
      title: tr('Query · L') + two(layer),
      input: tr('Attention input'),
      summary: 'This sum gives the first clue about what to look for in the text.',
      label: tr('Query 0'),
      score: total.toFixed(4),
      text: tr(
        'Multiply the attention input by the first row of {0}. The sum is the first query coordinate before {1}.',
        sparse(layer) ? tr('the combined query and gate projection') : tr('the QKV projection'),
        sparse(layer) ? tr('normalization and rotary encoding') : tr('the four-position convolution'),
      ),
      reference: miniStat(tr('Largest term'), signed(terms[largest], 4), 'var(--gold)'),
      note: tr(
        'This projection is recomputed from the retained row. The next operation uses all query coordinates.',
      ),
    },
    router: {
      title: tr('Router · L') + two(layer),
      input: tr('Expert input'),
      summary: 'This score tells us where helper 0 ranks for this piece of text.',
      label: tr('Expert #0'),
      score: info.router[0].toFixed(4),
      text: tr(
        'Each router row scores one expert. Row 0 scores expert #0. Its score ranks {0} of 256 using the rounded logits. The router {1} this expert for the current token.',
        1 + info.router.filter(v => v > info.router[0]).length,
        info.ids.includes(0) ? tr('selected') : tr('skipped'),
      ),
      reference: miniStat(tr('Router logit'), info.router[0].toFixed(4), 'var(--gold)'),
      note: tr(
        'The router score was rounded separately. Small differences from the replayed sum are expected.',
      ),
    },
    shared: {
      title: tr('Shared gate · L') + two(layer),
      input: tr('Expert input'),
      summary: 'A value near 1 lets almost the whole answer through. Near 0, very little gets through.',
      label: tr('Gate'),
      score: pct(info.shared),
      text: `${tr('The shared expert has one gate. Apply sigmoid to the dot product to get a fraction between 0 and 1. Here sigmoid({0}) ≈', signed(total, 4))} <b>${pct(1 / (1 + Math.exp(-total)))}</b>.`,
      reference: miniStat(tr('Recorded gate'), pct(info.shared), 'var(--gold)'),
      note: tr(
        'The shared gate controls a separate path and is independent of the softmax over the eight routed experts.',
      ),
    },
  }
  const spec = descriptions[kind]
  const isHead = kind === 'output'
  const number = isHead ? id : 0
  const lo = Math.min(0, ...sums)
  const hi = Math.max(0, ...sums)
  const y = n => 51 - (48 * (n - lo)) / (hi - lo || 1)
  const line = Array.from(sums, (n, i) => `${((i * 600) / 2047).toFixed(2)},${y(n).toFixed(2)}`).join(' ')
  let request
  return {
    kicker: tr('Matrix multiplication'),
    title: tr('One row, one score'),
    body: `<div class="dialog-tools math-tools">${tokenSelect(ex, frame.index)}
      <label class="select-label">${tr('Projection')}<select data-select="product">
        ${Object.entries(descriptions)
          .map(([key, d]) => `<option value="${key}" ${kind === key ? 'selected' : ''}>${d.title}</option>`)
          .join('')}
      </select></label>${csv('CSV')}</div>
    <div class="equation"><span>${spec.input}<b>2,048</b></span>×<span>${tr('Row {0}', num(number))}<b>2,048</b></span>→<span>${spec.label}<b>${spec.score}</b></span></div>
    <p>${spec.text}${plain(spec.summary)}</p>
    <div class="heat-header"><span class="ins-title">${tr('All 2,048 products')}</span><button class="inline-button" data-do="largest">${tr('Largest term {0}', icon('Crosshair', 14))}</button></div>
    ${heatmap(terms, 64, tr('Dot product terms'))}
    <div class="math-probe" id="expression"></div>
    <div class="running">
      <div class="ins-line"><button data-do="animate-sum" type="button" class="inline-button">${tr('{0}Run sum', icon('Play', 14))}</button>
      <span id="running-value"></span></div>
      <svg viewBox="0 0 600 54" aria-hidden="true" preserveAspectRatio="none">
        <line x1="0" x2="600" y1="${y(0)}" y2="${y(0)}" stroke="#38495e"/>
        <polyline points="${line}" fill="none" stroke="#607596" stroke-width="1.25"/>
        <polyline points="${line}" fill="none" stroke="var(--teal)" stroke-width="1.5" id="trail"/>
        <line y1="0" y2="54" stroke="var(--gold)" id="trace-cursor"/>
      </svg>
      <input type="range" min="0" max="2047" step="1" aria-label="${tr('Include products through this index')}" id="sum-scrub">
    </div>
    <div class="stat-grid">${miniStat(tr('Positive sum'), signed(positive, 3), 'var(--teal)')}${miniStat(tr('Negative sum'), signed(negative, 3), 'var(--violet)')}${miniStat(tr('Replayed sum'), total.toFixed(4))}${spec.reference}</div>
    <p class="fine">${tr('Run the sum or drag along the curve to accumulate products in coordinate order. Inputs and weights are stored as 16-bit floats. {0}', spec.note)}${plain('Drag to the right to see each new term raise or lower the total.')}</p>
    <div class="sub-actions">${go(isHead ? 'probs' : kind === 'query' ? 'attention' : 'experts', isHead ? tr('See the probabilities') : kind === 'query' ? tr('See the attention data') : tr('Inspect routing'))}${go('flow', tr('Trace matrix flow'))}</div>`,
    mount(root) {
      const slider = root.querySelector('#sum-scrub')
      const run = root.querySelector('[data-do=animate-sum]')
      const expression = root.querySelector('#expression')
      const counter = root.querySelector('#running-value')
      const cursor = root.querySelector('#trace-cursor')
      const trail = root.querySelector('#trail')
      const set = attachHeat(root, terms, opt.dim ?? largest, i => {
        opt.dim = i
        expression.innerHTML = `<span>${tr('Index {0}', i)}</span><code>${signed(input[i], 5)} × ${signed(row[i], 5)} = <b>${signed(terms[i], 6)}</b></code>`
        counter.textContent = `Σ ${num(i + 1)} / 2,048 = ${signed(sums[i], 5)}`
        cursor.setAttribute('transform', `translate(${(600 * i) / 2047} 0)`)
        trail.style.clipPath = `inset(0 ${100 * (1 - i / 2047)}% 0 0)`
        slider.value = i
        slider.setAttribute('aria-valuetext', counter.textContent)
      })
      let paused = false
      function stop() {
        cancelAnimationFrame(request)
        request = undefined
        run.innerHTML = icon('Play', 14) + (paused ? tr('Resume') : tr('Run sum'))
      }
      function manual() {
        paused = false
        stop()
      }
      slider.oninput = () => {
        manual()
        set(+slider.value)
      }
      const heat = root.querySelector('#heat')
      heat.addEventListener('pointermove', manual, { passive: true })
      heat.addEventListener('pointerdown', manual)
      heat.addEventListener('keydown', manual)
      root.querySelector('[data-do=largest]').onclick = () => {
        manual()
        set(largest)
      }
      run.onclick = () => {
        if (request != null) {
          paused = true
          stop()
          return
        }
        const start = paused ? opt.dim : 0
        const clock = performance.now()
        paused = false
        run.innerHTML = icon('Pause', 14) + tr('Pause')
        function play(now) {
          const i = Math.min(2047, start + Math.floor(Math.max(0, now - clock) * 0.16))
          set(i)
          if (i < 2047) request = requestAnimationFrame(play)
          else stop()
        }
        request = requestAnimationFrame(play)
      }
    },
    dispose() {
      cancelAnimationFrame(request)
    },
    csv() {
      download(`Qwen4-${pass.id}-${kind}-${isHead ? '' : 'L' + two(layer) + '-'}row-${number}`, [
        'dimension,input,weight,product,running_sum',
        ...Array.from(terms, (v, i) => [i, input[i], row[i], v, sums[i]].join(',')),
      ])
    },
  }
}
