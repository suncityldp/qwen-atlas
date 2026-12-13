import { plain, tr } from './i18n.js'
import { icon } from './icons.js'
import { stats as s, num, short, esc, clean, E, A, STAGES, two, sparse } from './model.js'

const weightGroups = () => ({
  routed: [
    tr('Routed experts'),
    s.routed,
    '#a187ff',
    tr(
      'Every layer has 256 independent feed-forward networks. A single expert contains gate, up and down matrices. Only eight are chosen per token in each layer.',
    ),
    '40 × 256 × 3 × 2,048 × 512',
    'mlp.switch_mlp.gate_proj',
    'Each layer has 256 helpers on call. Only eight are picked for each piece.',
  ],
  ple: [
    tr('N-gram lookup'),
    s.ple,
    '#55aefc',
    tr('Layer 2 has 16 hash tables. Together they hold') +
      ' ' +
      num(s.tables) +
      ' ' +
      tr(
        'weights. Each token reads just one 128-value row per table. This group includes the projections, scales and convolution that mix in the result.',
      ),
    tr('20.480B in tables + 21.029M to mix'),
    'ple.ple_embedding.ngram_embedding.0',
    'The tables are huge, but each lookup reads just one row from each table.',
  ],
  memory: [
    tr('Attention'),
    s.delta + s.sparse,
    '#41dac8',
    tr(
      'Thirty Gated DeltaNet layers update a compact memory. Ten Qwen Sparse Attention layers can read specific positions. The totals include projections, filters, gates, norms and sparse indexers.',
    ),
    '30 × 33,718,464 + 10 × 28,574,464',
    'linear_attn.in_proj_qkv',
    'Some layers update brief notes. Others can look back at specific words.',
  ],
  tokens: [
    tr('Embedding & head'),
    s.tokens,
    '#ffbd70',
    tr(
      'The input table fetches one 2,048-value vector per token ID. At the end, a separate matrix scores every padded vocabulary slot. Each has 508,559,360 weights.',
    ),
    '2 × 248,320 × 2,048',
    'embed_tokens',
    'One table turns text into numbers. Another turns numbers into scores for possible words.',
  ],
  vision: [
    tr('Vision encoder'),
    s.vision,
    '#f192b4',
    tr(
      'A 27-block transformer encodes image patches and merges them into tokens of width 2,048. The vision tower is included in this checkpoint, but idle for these text examples.',
    ),
    tr('27 blocks + embeddings + merger'),
    null,
    'This part reads pictures and sits idle when you give it only text.',
  ],
  mixers: [
    tr('Residual mixers'),
    s.mixers,
    '#d07fff',
    tr(
      'Two gated mixers per layer read four residual streams. A final mixer produces a single vector for the language model head. The hidden bottleneck in each has width 256.',
    ),
    '80 × 4,235,264 + 4,202,496',
    'attn_hyper_connection.input_mix_weight_down',
    'These parts decide how to combine four sets of notes at each step.',
  ],
  shared: [
    tr('Shared experts'),
    s.shared,
    '#90d889',
    tr(
      'One expert always runs in each layer. It has the same gate, up and down matrix shapes as a routed expert, plus a separately learned gate for its contribution.',
    ),
    '40 × (3,145,728 + 2,048)',
    'mlp.shared_expert_gate',
    'One regular helper joins every time, even when the eight others change.',
  ],
  routers: [
    tr('Routers'),
    s.routers,
    '#d9c99d',
    tr(
      'Each layer scores 256 experts with a dot product per expert. Taking the eight best scores makes the much larger expert bank sparse in use.',
    ),
    '40 × 256 × 2,048',
    'mlp.gate',
    'This part ranks the helpers and picks the eight best matches.',
  ],
})
const button = (key, label, active, attr) =>
  `<button data-${attr}="${key}" aria-pressed="${active}">${label}</button>`
const q = n => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export function scaleView(root, { read, seek, navigate, open }) {
  let full = false,
    selected = 'routed',
    highlight = true,
    bits = 16
  const total = () => (full ? s.total : s.core)
  function render() {
    const { pass, ex, frame } = read()
    if (!full && ['ple', 'vision'].includes(selected)) selected = 'routed'
    const specs = weightGroups()
    const rows = Object.entries(specs).filter(([k]) => full || (k !== 'ple' && k !== 'vision')),
      t = total()
    const big = rows.filter(([k]) => k === 'routed' || k === 'ple')
    const small = rows.filter(([k]) => k !== 'routed' && k !== 'ple')
    const largeTotal = big.reduce((v, [, spec]) => v + spec[1], 0)
    const [title, n, tint, description, formula, matrix, summary] = specs[selected]
    const layers = pass.layers
      .map(
        (l, i) =>
          `<button class="layer-tile" data-level="${i + 1}" title="${tr('Layer {0} · open in 3D', i + 1)}" aria-label="${tr('Explore layer {0} in 3D', i + 1)}"><canvas width="96" height="96"></canvas></button>`,
      )
      .join('')
    root.innerHTML = `<div class="scale-inner">
      <div class="scale-heading">
        <div><h1>${tr('Parameter map')}</h1>
        <p>Qwen4-35B-A3B <span>·</span> ${tr('Area represents the number of learned values.')}${plain('A box twice as large represents twice as many numbers.')}</p></div>
        <div class="segmented">${button('core', tr('35B core'), !full, 'size')}${button('full', tr('Full checkpoint'), full, 'size')}</div>
      </div>
      <div class="scale-layout">
        <section class="panel map-panel">
          <div class="map-top"><div><span class="eyebrow">${tr('{0} parameters', full ? tr('MLX checkpoint') : tr('Core model'))}</span><h2>${num(t)}</h2></div>
          <button class="map-toggle" role="switch" aria-checked="${highlight}" data-highlight><i></i>${tr('Highlight active experts')}</button></div>
          <div class="mass-map" aria-label="${tr('Area chart of parameter groups')}">
            <div class="map-major" style="height:${(largeTotal / t) * 100}%">
              <div class="routed-mass ${highlight ? 'highlight' : ''}" style="width:${(s.routed / largeTotal) * 100}%">
                ${layers}
              </div>
              ${full ? `<button data-category="ple" class="gram-mass" title="${tr('N-gram lookup · {0}', short(s.ple))}"><b>${short(s.ple)}</b><span>${tr('N-gram lookup')}</span></button>` : ''}
            </div>
            <div class="map-minor" style="height:${(1 - largeTotal / t) * 100}%">${small.map(([k, [name, v, c]]) => `<button style="flex:${v};--mass:${c}" data-category="${k}" title="${name} · ${num(v)}" aria-label="${name}"></button>`).join('')}</div>
          </div>
          <div class="map-caption">
            <span><i></i>${tr('1 tile = 1 expert')} <b>·</b> ${tr('{0} weights', num(s.expert))}</span>
            <span class="kind-key"><i style="background:hsl(212 64% 55%)"></i>${tr('Gated DeltaNet layer')}</span>
            <span class="kind-key"><i style="background:hsl(292 64% 55%)"></i>${tr('Sparse attention layer')}</span>
            <span>${tr('{0}Select a layer for 3D', icon('MousePointer2', 14))}</span>
          </div>
          <div class="token-compare">
            <div class="token-select">
              <label for="scale-token">${tr('Token')}</label>
              <select id="scale-token" aria-label="${tr('Token for the expert map')}">${ex.steps.map((x, i) => `<option value="${i}" ${i === frame.index ? 'selected' : ''}>${two(i + 1)} · ${esc(clean(x.text))}</option>`).join('')}</select>
            </div>
            <div><strong>320 <span>${tr('of 10,240')}</span></strong><small>${tr('Routed experts used')}</small></div>
            <div><strong>${short(s.routedUsed, 3)}</strong><small>${tr('Routed weights used')}</small></div>
            <div><strong>3.125%</strong><small>${tr('Of the expert bank')}</small></div>
          </div>
        </section>
        <aside class="panel breakdown">
          <div class="break-title"><h2>${tr('Weight groups')}</h2><button class="info" data-explain title="${tr('How parameters are counted')}" aria-label="${tr('How parameters are counted')}">${icon('Info', 16)}</button></div>
          <div class="groups">${rows.map(([k, [name, size, color]]) => `<button data-category="${k}" aria-pressed="${k === selected}" style="--mass:${color}"><i></i><span>${name}</span><b>${short(size)}</b><small>${((size / t) * 100).toFixed(size / t < 0.001 ? 2 : 1)}%</small></button>`).join('')}</div>
          <section class="group-info" style="--mass:${tint}">
            <h3>${title}</h3><span class="exact-count">${tr('{0} weights', num(n))}</span>
            <p>${description}${plain(summary)}</p><div class="group-formula">${formula}</div>
            <button class="inline-button" data-more>${matrix ? tr('Inspect a matrix') : tr('About the checkpoint')} ${icon('ArrowUpRight', 15)}</button>
          </section>
        </aside>
      </div>
      <section class="storage panel">
        <div class="storage-total"><i>${icon('MemoryStick', 23)}</i><div><span class="eyebrow">${tr('Raw weight storage')}</span><h2>${q((t * bits) / 8e9)} GB</h2></div></div>
        <div class="segmented">${[
          [16, 'BF16'],
          [8, tr('8-bit')],
          [4, tr('4-bit')],
        ]
          .map(([n, label]) => button(n, label, n === bits, 'bits'))
          .join('')}</div>
        <p>${tr('{0} values × {1} bits ÷ 8. This ideal estimate excludes quantization metadata, caches and runtime memory. The actual mixed-precision 4-bit MLX checkpoint occupies 32.15 GB.', num(t), bits)}${plain('Storing each number with fewer bits saves space. The file also needs extra information.')}</p>
      </section>
      <div class="scale-questions">
        <details><summary>${tr('How does 35B become roughly 56B?')}</summary><p>${tr('The 35.02B core includes the embedding, all 40 decoder layers apart from the special n-gram module, and the output head. The MLX conversion adds 20.50B n-gram and 446.57M vision parameters. The separate multi-token prediction module in the original release is absent. This inventory counts unpacked tensor shapes.')}${plain('Count the phrase tables and image reader too, and the total rises from 35 to about 56 billion.')}</p></details>
        <details><summary>${tr('Why does the model say 3B active?')}</summary><p>${tr('Only 8 of each layer’s 256 routed experts run. Counting the remaining core tensors in full gives about 3.81B. Counting just the input embedding row actually read brings that to about 3.30B before the extra lookup module. Qwen’s model card rounds to 3B. The map highlights routed experts only. Shared experts and attention also run.')}${plain('A library can hold millions of books even if you open only a few for one question.')}</p></details>
      </div>
    </div>`
    const canvases = root.querySelectorAll('.layer-tile canvas')
    canvases.forEach((canvas, i) => {
      const g = canvas.getContext('2d')
      const group = pass.layers[i]
      g.fillStyle = '#0b1020'
      g.fillRect(0, 0, 96, 96)
      for (let j = 0; j < E; j++) {
        const active = group.ids.includes(j)
        const lightness = 45 + ((i * 67 + j * 13) % 21)
        const strength = highlight ? 0.58 : 1
        g.fillStyle =
          active && highlight ? '#56f8df' : `hsl(${sparse(i + 1) ? 292 : 212} 64% ${strength * lightness}%)`
        g.fillRect((j % 16) * 6, Math.floor(j / 16) * 6, 5, 5)
      }
    })
    root.querySelector('#scale-token').onchange = e => {
      seek(+e.target.value * STAGES)
      render()
      root.querySelector('#scale-token').focus({ preventScroll: true })
    }
    root.querySelector('[data-more]').onclick = () => {
      if (!matrix) return open('about')
      if (selected === 'ple') seek(read().frame.index * STAGES + A(2))
      if (selected === 'memory' && read().layer % 4 === 0)
        return open('matrices', { key: 'self_attn.q_proj' })
      open('matrices', { key: matrix })
    }
  }
  root.addEventListener('click', e => {
    const node = e.target.closest('button')
    if (!node) return
    const { size, category, level, bits: newBits, explain } = node.dataset
    if (level) {
      seek(read().frame.index * STAGES + A(+level))
      navigate('layer')
      return
    }
    if (explain != null) return open('about')
    let selector
    if (size) {
      full = size === 'full'
      selector = '[data-size="' + size + '"]'
    } else if (category) {
      selected = category
      selector = '.groups [data-category="' + category + '"]'
    } else if (newBits) {
      bits = +newBits
      selector = '[data-bits="' + bits + '"]'
    } else if ('highlight' in node.dataset) {
      highlight = !highlight
      selector = '[data-highlight]'
    } else return
    render()
    root.querySelector(selector).focus({ preventScroll: true })
  })
  return render
}
