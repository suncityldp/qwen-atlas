import { plain, tr } from './i18n.js'
import { Vector3 } from 'three'
import { clamp, clean, count, layerName, N, num, pct, short, sparse, two } from './model.js'
import { mix, windowed } from './unfold.js'
import { titleFor } from './network.js'
import { icon } from './icons.js'

function callout(item) {
  return `${item.token ? '' : '<i></i>'}${tr(item.title)}${item.subtitle ? ' <b>' + item.subtitle + '</b>' : ''}`
}

function labelButton(item) {
  const btn = document.createElement('button')
  btn.className = 'annotation ' + (item.side > 0 ? 'above' : 'below') + (item.token ? ' word' : '')
  btn.style.setProperty('--tint', item.color)
  btn.dataset.part = item.id || item.target.id
  btn.innerHTML = `<span class="callout">${callout(item)}</span>${item.token ? '<strong></strong>' : ''}<span class="leader"></span>`
  return btn
}

export class Labels {
  constructor(el, view) {
    this.el = el
    this.view = view
    this.banks = []
  }
  mount(graph) {
    if (graph?.mode === 'model') {
      this.model = graph
      for (const item of graph.labels) {
        this.el.append((item.element = labelButton(item)))
        if (item.id === 'ngram') {
          this.lookupNote = document.createElement('small')
          this.lookupNote.setAttribute('aria-hidden', 'true')
          item.element.append(this.lookupNote)
        }
        if (item.id === 'stack') this.stack = item
      }
      for (const side of [-1, 1]) {
        const element = labelButton({
          id: 'bank',
          side: 1,
          title: '',
          color: side < 0 ? '#73c9fa' : '#bb9bff',
        })
        element.classList.add('bank-label')
        element.hidden = true
        this.banks.push({ element, side })
        this.el.append(element)
      }
      return
    }
    if (this.detail) for (const item of this.detail.labels) item.element.remove()
    this.detail = graph
    if (graph)
      for (const item of graph.labels) {
        if (!item.element) item.element = labelButton(item)
        this.el.append(item.element)
      }
  }
  translate(pass) {
    for (const graph of [this.model, ...this.view.variants.values()]) {
      for (const item of graph.labels) {
        if (item === this.stack) continue
        item.element.querySelector('.callout').innerHTML = callout(item)
      }
    }
    for (const { element } of this.banks) delete element.dataset.part
    delete this.stack.element.dataset.active
    this.token(pass)
    this.mark(this.view.current)
    this.view.invalidateLayout()
  }
  token(pass) {
    for (const label of this.model.labels) {
      if (!label.token) continue
      const t = label.token === 'input' ? pass.text : pass.choices[0][1]
      label.element.querySelector('strong').textContent = clean(t)
      label.element.setAttribute('aria-label', tr(label.title) + ' ' + clean(t))
    }
  }
  lookup(progress) {
    const text =
      progress < 0.32
        ? tr('Hash bigrams and trigrams')
        : progress < 0.54
          ? tr('Read 16 rows × 128 values')
          : progress < 0.98
            ? tr('Join 2,048 values → Layer 2')
            : tr('16 tables × 128 values')
    if (this.lookupNote.textContent !== text) this.lookupNote.textContent = text
  }
  mark(layer) {
    const btn = this.stack.element
    if (btn.dataset.active === String(layer)) return
    btn.dataset.active = layer
    this.active = layer ? this.model.byId.get('layer-' + layer) : null
    btn.style.setProperty('--tint', this.active?.color ?? '#a999ff')
    btn.querySelector('.callout').innerHTML = layer
      ? `<i></i> ${tr('Layer {0}', two(layer))} <b>/ 40</b>`
      : `<i></i>${tr('Decoder')} <b>× 40</b>`
    this.view.cameraDirty = true
  }
  avoid(card) {
    for (const { el, left, right, top, bottom } of this.boxes || []) {
      const blocked =
        card &&
        left < card.right + 8 &&
        right > card.left - 8 &&
        bottom > card.top - 3 &&
        top < card.bottom + 3
      el.classList.toggle('obscured', !!blocked && !el.matches(':hover,:focus-visible'))
    }
  }
  position() {
    const view = this.view
    if (!view.showLabels || !view.plan) return
    const { w, h, focus, plan, open, solo } = view
    const narrow = w < 650,
      micro = w < 490
    const boxes = (this.boxes = [])
    const helpers = [
      [this.model, 1 - windowed(open, 0.018, 0.25)],
      [this.detail, windowed(open, 0.53, 0.94)],
    ]
    const place = (el, point, side, width, size, length, opacity, bank = false) => {
      const { x, y } = point
      const px = clamp(x, width / 2 + 2, w - width / 2 - 2)
      const left = px - width / 2,
        right = px + width / 2
      const hits = py =>
        boxes.some(
          b =>
            left < b.right + 4 &&
            right > b.left - 4 &&
            py - size / 2 < b.bottom + 5 &&
            py + size / 2 > b.top - 5,
        )
      let py = clamp(y - side * length, size / 2 + 5, h - size / 2 - 5)
      if (bank && hits(py)) {
        // Tiny banks can sit directly beneath QKV or N-grams on a phone.
        // Switch the leader to the lower face if its first choice is crowded.
        side = -1
        py = clamp(point.bottom + length, size / 2 + 5, h - size / 2 - 5)
      }
      const anchor = bank && side < 0 ? point.bottom : y
      if (bank) {
        el.classList.toggle('below', side < 0)
        el.classList.toggle('above', side > 0)
      }
      el.hidden = hits(py) || Math.abs(x - px) > 50 || (anchor - py) * side < size / 2
      if (el.hidden) return
      boxes.push({ el, left, top: py - size / 2, right, bottom: py + size / 2 })
      el.classList.remove('obscured')
      el.style.opacity = String(opacity)
      el.style.transform = `translate3d(${px.toFixed(1)}px,${py.toFixed(1)}px,0) translate(-50%,-50%)`
      el.style.setProperty('--stem', Math.max(0, Math.abs(anchor - py) - size / 2 - 2) + 'px')
    }
    for (const [graph, groupOpacity] of helpers) {
      if (!graph) continue
      const inner = graph === this.detail
      const items = [...graph.labels].sort((a, b) => Number(!!b.token) - Number(!!a.token))
      for (const item of items) {
        const { target, element: el, side } = item
        const opacity = item.id === 'ngram' ? target.pose.opacity : groupOpacity
        const omit = inner && narrow && ['mix', 'moeMix', 'attnOut', 'shared', 'collect'].includes(target.id)
        if (opacity < 0.015 || omit) {
          el.hidden = true
          continue
        }
        const active = !narrow && item === this.stack && this.active
        const p = (active || target).pose
        let x = p.x
        if (item.id === 'ngram') {
          x = (p.x + graph.byId.get('ngram-8').pose.x) / 2
        } else if (item.x != null && !active) {
          x = inner ? mix(this.model.byId.get('layer-' + focus).x, plan.x(item.x), open) : item.x
        }
        const point = view.screen(x, p.y + (side * p.h) / 2, p.z)
        if (item.id === 'ngram') {
          place(el, point, side, micro ? 156 : 208, micro ? 36 : 44, micro ? 30 : 40, opacity)
          continue
        }
        const length = item.token && narrow ? 47 : (item.length || 32) * (micro ? 0.76 : narrow ? 0.84 : 1)
        const width = item.token ? (micro ? 72 : 112) : item.title.length * 7 + (item.subtitle ? 52 : 23)
        const size = (item.token ? 58 : 24) * (micro ? 0.82 : 1)
        place(el, point, side, width, size, length, opacity)
      }
    }
    const show = windowed(open, 0.6, 1) * (1 - windowed(solo, 0, 0.57))
    for (const { element: el, side } of this.banks) {
      const start = side < 0 ? 1 : focus + 1,
        end = side < 0 ? focus - 1 : N
      const neighbor = focus + side
      if (start > end || show < 0.02) {
        el.hidden = true
        continue
      }
      const a = this.model.byId.get('layer-' + start).pose
      const b = this.model.byId.get('layer-' + end).pose
      const slug = start === end ? two(start) : two(start) + '–' + two(end)
      if (el.dataset.part !== 'layer-' + neighbor) {
        el.dataset.part = 'layer-' + neighbor
        el.querySelector('.callout').innerHTML = icon('Layers', 13) + slug
        el.setAttribute(
          'aria-label',
          tr('{0} {1}. Open layer {2}', start === end ? tr('Layer') : tr('Layers'), slug, neighbor),
        )
      }
      const center = (a.x + b.x) / 2,
        radius = Math.max(a.h, b.h) * 0.5
      const point = view.screen(center, radius, 0)
      point.bottom = view.screen(center, -radius, 0).y
      place(el, point, 1, micro ? 47 : 66, 21, micro ? 23 : 32, show, true)
    }
  }
}

const nameOf = text => {
  const label = clean(text)
  return label.length > 21 ? label.slice(0, 20) + '…' : label
}
export function explain(id, pass, layer, example) {
  const token = '“' + nameOf(pass.text) + '”'
  if (id === 'ngram' || id.startsWith('ngram-')) {
    const group = id === 'ngram'
    const i = Number(id.slice(6))
    return {
      eyebrow: tr('N-gram tables'),
      meta: tr('Layer {0}', '02'),
      title: group
        ? tr('8 bigram and 8 trigram tables')
        : tr('{0} · Table {1}', i < 8 ? tr('Bigram') : tr('Trigram'), two(i)),
      body: tr(
        'For {0}, each sheet shows the 128 values read from one table. The 16 rows join into a vector that feeds layer 2.',
        token,
      ),
      summary: 'The last few pieces of text tell each table which row to read.',
      stat: group ? tr('Click to see all 16 row IDs') : tr('Selected row') + ' · ' + num(pass.rows[i]),
    }
  }
  if (id.startsWith('layer-')) {
    const n = +id.slice(6)
    const info = pass.layers[n - 1]
    const weights = count('common') + count(sparse(n) ? 'sparse' : 'delta') + (n === 2 ? count('ple') : 0)
    let body
    if (n === 1)
      body = tr(
        'Starts a running memory of the text. It updates that memory with {0} and passes the result to the next layer.',
        token,
      )
    else if (n === 2)
      body = tr(
        'Looks up pairs and triples of recent tokens, then adds those short phrase patterns to the running memory.',
      )
    else if (sparse(n)) {
      const seen = pass.index + 1
      const head = info.memory.subarray(0, seen)
      const best = head.indexOf(Math.max(...head))
      const lead = example?.steps[best]?.text
      body =
        seen === 1
          ? tr('Looks back at individual tokens. At the start of the text it can only read the first token.')
          : tr(
              'Reads {0} tokens, including {1}. The first attention head focuses most on {2} ({3}).',
              seen,
              token,
              lead == null ? tr('position') + ' ' + (best + 1) : '“' + nameOf(lead) + '”',
              pct(head[best]),
            )
      if (n === 40)
        body = tr(
          'Makes the final check of earlier tokens. After its experts update the result, the output head scores possible next tokens.',
        )
    } else {
      const retention = info.memory.subarray(0, 32).reduce((sum, gate) => sum + gate, 0) / 32
      body =
        pass.index === 0
          ? tr(
              'Starts a running memory for {0}. Each of the 32 heads writes its own summary for later tokens.',
              token,
            )
          : tr(
              'Updates a running memory for {0}. On average, its 32 heads keep {1} of their previous state before writing.',
              token,
              pct(retention),
            )
    }
    return {
      eyebrow: tr('Layer') + ' ' + two(n) + ' / 40',
      meta: short(weights) + ' ' + tr('weights'),
      title: n === 2 ? tr('Gated DeltaNet + n-grams') : layerName(n),
      body,
      summary:
        n === 1
          ? 'This layer starts a short set of notes for the rest of the model.'
          : n === 2
            ? '“Hot” and “dog” together can mean a snack. This step checks combinations like that.'
            : n === 40
              ? 'This is the last chance to check the text before scoring possible endings.'
              : sparse(n)
                ? pass.index === 0
                  ? 'There is only one piece of text to look at so far.'
                  : 'When reading “she”, it helps to look back for a name.'
                : pass.index === 0
                  ? 'Each of the 32 readers starts its own set of notes.'
                  : 'Keep some old notes and add what the new text changes.',
      stat: tr('8 experts chosen · #{0} leads at {1}', info.ids[0], pct(info.scores[0])),
      weights,
    }
  }
  const info = pass.layers[layer - 1]
  if (id.startsWith('expert-') || id === 'shared') {
    const shared = id === 'shared'
    const rank = Number(id.slice(7))
    return {
      eyebrow: tr('Layer') + ' ' + two(layer),
      meta: tr('3.15M weights'),
      title: shared ? tr('Shared expert') : titleFor(id, pass, layer),
      body: shared
        ? tr('This network runs for every token. Its own gate decides how much of the result to add.')
        : tr(
            'One of eight small networks chosen for {0}. It expands features through two projections, then sends a weighted update back.',
            token,
          ),
      summary: shared
        ? 'This helper always works, but its answer can count more or less.'
        : 'This helper works on one part of the problem. Its vote has a weight.',
      stat: shared
        ? tr('Shared gate ·') + ' ' + pct(info.shared)
        : tr('Rank {0} of 8 · {1} of the routed mix', rank + 1, pct(info.scores[rank])),
    }
  }
  const qsa = sparse(layer)
  const descriptions = {
    token: [
      tr(
        'The text is split into small pieces. This piece, {0}, has its own number in the vocabulary.',
        token,
      ),
      tr('Token ID') + ' ' + num(pass.id),
      'A word can arrive in pieces. Each piece has its own number.',
    ],
    next: [
      tr(
        'The model gives {0} a possible continuation. The highest score belongs to “{1}”.',
        token,
        nameOf(pass.choices[0][1]),
      ),
      tr('Probability ·') + ' ' + pct(pass.choices[0][2]),
      'This is the model’s first choice for what comes next.',
    ],
    embed: [
      tr(
        'Finds the row for this token and turns it into a list of numbers. These are the starting values for the four streams.',
      ),
      tr('1 token ID → 2,048 numbers'),
      'Look up a number in a table to get the starting clues for this piece.',
    ],
    output: [
      tr('Compares the final vector with every vocabulary row to score possible next tokens.'),
      tr('2,048 numbers → 248,320 scores'),
      'Every possible next piece gets a score, like entries in a contest.',
    ],
    stack: [
      tr(
        'Each layer reads the context, asks a few small networks for updates and passes the result onward. Zoom in on a sheet to open it.',
      ),
      tr('30 memory layers · 10 attention layers'),
      'Each layer adds to or revises the notes left by the one before it.',
    ],
    mix: [
      tr(
        'Four copies of the token’s running state travel through the model. A gate blends them into one input for attention.',
      ),
      tr('4 streams → 2,048 numbers'),
      'Combine four versions of the notes before looking back at the text.',
    ],
    ple: [
      tr('Checks the last two and three token IDs together so common patterns can contribute to this layer.'),
      tr('16 rows × 128 numbers'),
      'Pairs and triples of text pieces can give clues that a single piece misses.',
    ],
    'projection-0': qsa
      ? [
          tr(
            'Builds questions about what earlier tokens matter and gates that control how much of each answer passes through.',
          ),
          tr('16 queries and 16 output gates'),
          'Decide what to look for and how much of the answer to use.',
        ]
      : [
          tr('Prepares what to look for, how to find it and the information to write into memory.'),
          tr('16 queries · 16 keys · 32 values'),
          'Prepare a question, a search label and the information under that label.',
        ],
    'projection-1': qsa
      ? [
          tr('Gives this position a searchable key so future tokens can find it.'),
          tr('2 keys × 256 numbers'),
          'Give this piece a label so it can be found later.',
        ]
      : [
          tr('Controls how much of the existing memory each head keeps before writing new information.'),
          tr('32 retention gates'),
          'A higher setting keeps more of the old notes.',
        ],
    'projection-2': qsa
      ? [
          tr('Stores information from this token for later positions to read.'),
          tr('2 values × 256 numbers'),
          'This is the actual information filed under the label.',
        ]
      : [
          tr(
            'Controls how strongly each head corrects its memory when the new value differs from its prediction.',
          ),
          tr('32 update gates'),
          'A bigger setting makes a larger correction when a guess is wrong.',
        ],
    'projection-3': [
      tr('Lets the model choose which parts of the memory readout to pass on.'),
      tr('4,096 output gates'),
      'Choose which parts of the notes to share with the next step.',
    ],
    memory: qsa
      ? [
          tr(
            'Compares questions with cached keys, then blends the matching values. Each head can focus on different tokens.',
          ),
          tr('16 heads · {0} visible positions', pass.index + 1),
          'Different readers can focus on different words in the same sentence.',
        ]
      : [
          tr('Reads and updates a compact memory. The memory stays the same size even as more words arrive.'),
          tr('32 memory matrices · 128 × 128 each'),
          'The notes fit on the same page even as the story gets longer.',
        ],
    attnOut: [
      tr('Combines the heads and brings their answer back to the width used by the residual streams.'),
      tr('4,096 → 2,048 numbers'),
      'Combine many answers into one list that fits the next step.',
    ],
    moeMix: [
      tr(
        'Blends the four streams again after attention. The result goes to the router and the active experts.',
      ),
      tr('4 streams → 2,048 numbers'),
      'Give the chosen helpers the same updated set of notes.',
    ],
    router: [
      tr(
        'Scores 256 small networks for {0}. The top eight share the work, while one shared expert always runs.',
        token,
      ),
      tr('Expert #{0} leads at {1}', info.ids[0], pct(info.scores[0])),
      'Pick eight helpers from 256 for this piece of text.',
    ],
    collect: [
      tr(
        'Adds together the eight weighted answers and the shared expert’s answer. Each stream gets its own scaled copy.',
      ),
      layer === N ? tr('Next · Final readout') : tr('Next · Layer') + ' ' + two(layer + 1),
      'Add the helpers’ answers to the four sets of notes in different amounts.',
    ],
  }
  const [body, stat, summary] = descriptions[id] || [tr('Choose this operation to inspect it.'), '']
  return {
    title: titleFor(id, pass, layer),
    body,
    summary,
    stat,
    eyebrow: ['next', 'token', 'output', 'embed', 'stack'].includes(id)
      ? tr('Model view')
      : tr('Layer') + ' ' + two(layer),
    meta: '',
  }
}

export class HoverLabel {
  constructor(el, view) {
    this.el = el
    this.view = view
    this.screenPoint = new Vector3()
  }
  hide() {
    this.id = null
    this.el.hidden = true
    this.el.removeAttribute('data-part')
    this.view.labels.avoid(null)
  }
  show(id) {
    const now = performance.now()
    // Let a settled card fly out, while a quick sweep through neighboring
    // sheets keeps the text readable without restarting at zero opacity.
    const fresh = !this.id || now - this.shownAt > 180
    this.id = id
    this.shownAt = now
    this.refresh(fresh)
  }
  refresh(fresh = false) {
    if (!this.id) return
    const v = this.view
    const id = this.id === 'stack' && v.current ? 'layer-' + v.current : this.id
    const expanded = v.detail && id === 'layer-' + v.focus
    const primary = expanded ? v.detail.byId.get('mix') : v.model.byId.get(id === 'ngram' ? 'ngram-7' : id)
    const part = primary || (id === 'stack' ? v.model.byId.get('layer-20') : v.detail?.byId.get(id))
    if (!part) return this.hide()
    this.target = part
    const detail = explain(id, v.pass, v.focus, v.example)
    const card = this.el
    card.dataset.part = id
    card.style.setProperty('--tone', part.color)
    card.classList.toggle('instant', v.reduce)
    if (fresh || !this.panel) {
      card.innerHTML = `<svg class="tether" aria-hidden="true">
          <path pathLength="1"></path><circle r="7" class="pin-halo"></circle><circle r="3" class="pin"></circle>
        </svg>
        <div class="tip-card">
          <div class="tip-meta"><span></span><span></span></div>
          <strong></strong><p></p><div class="tip-summary"></div>
          <div class="tip-fact"></div>
        </div>`
      this.panel = card.querySelector('.tip-card')
      this.path = card.querySelector('path')
      this.pins = card.querySelectorAll('circle')
    }
    // Keep the same animated box when sweeping across a stack of thin faces.
    // Updating its content in place preserves the progress of the transition.
    const field = s => this.panel.querySelector(s)
    field('.tip-meta span:first-child').textContent = detail.eyebrow
    field('.tip-meta span:last-child').textContent = detail.meta
    field('strong').textContent = detail.title
    field('p').textContent = detail.body
    field('.tip-summary').innerHTML = detail.summary ? plain(detail.summary) : ''
    const stat = field('.tip-fact')
    stat.innerHTML = icon(detail.weights ? 'Grid2x2' : 'Activity', 14)
    stat.append(detail.stat)
    card.hidden = false
    this.position()
  }
  position() {
    if (!this.id || !this.panel) return
    const { w, h, scale, camera, labels } = this.view
    const pose = this.target.pose
    // The pin is a point on the actual animated sheet. Extend a camera-facing
    // label from it in world space, then project both to the overlay. Clamp
    // the readable text independently at the edge of a small screen.
    const center = this.view.screen(pose.x, pose.y, pose.z)
    const card = this.panel
    const width = card.offsetWidth,
      height = card.offsetHeight
    const side = center.x >= w / 2 ? -1 : 1
    const sideRoom = (side > 0 ? w - center.x : center.x) - width
    const horizontal = sideRoom >= 40
    const below = !horizontal && center.y < h / 2
    const up = horizontal || below ? 1 : -1
    const anchor = new Vector3(pose.x, pose.y + up * pose.h * 0.43, pose.z)
    // At high magnification the nominal pin may be off screen. Move it along
    // the face's own depth and height axes to a visible point on that sheet.
    const pxPerDepth = this.view.screen(pose.x, pose.y, pose.z + 1).x - center.x
    if (Math.abs(pxPerDepth) > 0.001) {
      const dz = (clamp(center.x, 14, w - 14) - center.x) / pxPerDepth
      anchor.z += clamp(dz, -pose.d * 0.49, pose.d * 0.49)
    }
    const topY = this.view.screen(anchor.x, anchor.y, anchor.z).y
    const pxPerHeight = this.view.screen(pose.x, pose.y + 1, pose.z).y - center.y
    const dy = (clamp(topY, 16, h - 16) - topY) / pxPerHeight
    anchor.y = clamp(anchor.y + dy, pose.y - pose.h * 0.49, pose.y + pose.h * 0.49)
    const pin = this.view.screen(anchor.x, anchor.y, anchor.z)
    const reach = horizontal ? Math.min(74, Math.max(26, sideRoom * 0.53)) : 0
    const endpoint = anchor
      .clone()
      .addScaledVector(
        this.screenPoint.setFromMatrixColumn(camera.matrixWorld, 0),
        horizontal ? (side * (reach + width / 2)) / scale : 0,
      )
    const lift = horizontal ? 44 : (below ? -1 : 1) * (height / 2 + 40)
    endpoint.addScaledVector(this.screenPoint.setFromMatrixColumn(camera.matrixWorld, 1), lift / scale)
    const pos = this.view.screen(endpoint.x, endpoint.y, endpoint.z)
    const x = clamp(pos.x - width / 2, 7, w - width - 7)
    const y = clamp(pos.y - height / 2, 7, h - height - 7)
    const endX = horizontal ? (side > 0 ? x : x + width) : clamp(pin.x, x + 16, x + width - 16)
    const endY = horizontal ? y + height * 0.54 : below ? y : y + height
    const midX = horizontal ? mix(pin.x, endX, 0.48) : endX
    const midY = horizontal ? endY : mix(pin.y, endY, 0.5)
    this.path.setAttribute('d', `M ${pin.x} ${pin.y} L ${midX} ${midY} L ${endX} ${endY}`)
    for (const c of this.pins) {
      c.setAttribute('cx', pin.x)
      c.setAttribute('cy', pin.y)
    }
    card.style.left = x + 'px'
    card.style.top = y + 'px'
    card.style.transformOrigin = `${endX - x}px ${endY - y}px`
    card.style.setProperty('--fly', pin.x - endX + 'px')
    card.style.setProperty('--rise', pin.y - endY + 'px')
    card.style.setProperty('--tilt', side * 19 + 'deg')
    labels.avoid({ left: x, right: x + width, top: y, bottom: y + height })
  }
}
