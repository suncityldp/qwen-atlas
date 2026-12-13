import { plain, tr } from './i18n.js'
import { clamp, clean, esc, parts, pct, num, N, two, K, sparse, layerName, expertSamples } from './model.js'
import { go, signed, miniStat, readout } from './probes.js'

export const layerChooser = cursor =>
  `<label class="select-label">${tr('Layer')}<select data-select="layer">${Array.from({ length: N }, (_, i) => `<option value="${i + 1}" ${cursor === i + 1 ? 'selected' : ''}>${two(i + 1)} · ${layerName(i + 1)}</option>`).join('')}</select></label>`
const context = (pass, layer) =>
  tr('Layer {0}  /  {1}  /  ID {2}', two(layer), esc(clean(pass.text)), pass.id)
const tabs = (layer, on) => `<div class="dialog-tools layer-tabs">${layerChooser(layer)}
  <div class="segmented">${[
    ['attention', tr('Attention')],
    ['experts', tr('Experts')],
    ['residual', tr('Streams')],
  ]
    .map(([key, label]) => `<button data-replace="${key}" aria-pressed="${on === key}">${label}</button>`)
    .join('')}</div></div>`

export function attentionPanel({ pass, frame, ex, layer }, opt) {
  const info = pass.layers[layer - 1]
  const values = info.memory
  const qsa = sparse(layer)
  let chart = ''
  if (qsa) {
    const n = frame.index + 1
    const chosen = clamp(opt.head ?? 0, 0, 15)
    const head = values.subarray(chosen * n, (chosen + 1) * n)
    const focus = head.indexOf(Math.max(...head))
    const tokens = ex.steps.slice(0, n)
    chart = `<p>${tr('Each query asks which earlier tokens matter here. Head {0} puts its largest weight on', chosen + 1)} <b>${esc(clean(tokens[focus].text))}</b> ${tr('({0}). The current token can attend to itself.', pct(head[focus]))}${plain('If a name gets the biggest share, this head is drawing most heavily on that name.')}</p>
    <div class="heat-header"><span class="ins-title">${tr('16 query heads × {0} position{1}', n, n !== 1 ? 's' : '')}</span><span class="heat-tip">${tr('Choose a row')}</span></div>
    <div class="attention-map" style="--tokens:${n}">
    ${Array.from({ length: 16 }, (_, h) => `<button class="head-row" aria-pressed="${h === chosen}" data-head="${h}"><b>${two(h + 1)}</b>${tokens.map((s, j) => `<i style="--weight:${Math.sqrt(values[h * n + j])}" title="${tr('Head {0} · {1} · {2}', h + 1, esc(parts(s.text)), pct(values[h * n + j]))}"></i>`).join('')}</button>`).join('')}</div>
    <div class="attn-tokens">${tokens.map((t, i) => `<span class="${i === focus ? 'top-pos' : ''}">${esc(clean(t.text))} <b>${pct(head[i])}</b></span>`).join('')}</div>
    <p>${tr('Each row sums to 100% before rounding. A weighted sum of the value vectors passes through an output gate and a 4,096 → 2,048 projection. These weights describe one step of computation. They cannot explain a whole prediction by themselves.')}${plain('Each row divides 100 points among the words. Other steps also shape the answer.')}</p>
    <details><summary>${tr('How does this scale to a million tokens?')}</summary><p>${tr('Sixteen 256-value query heads share two sets of keys and values. Rotary encoding adjusts 64 coordinates per head for position. An indexer with four query heads and one key head scores groups of four positions. It can select up to 512 complete groups, plus a trailing partial group. This short recording fits the budget, so all visible positions are used.')}${plain('For a long book, first find useful pages, then read those pages closely.')}</p></details>`
  } else {
    const h = clamp(opt.head ?? 0, 0, 31)
    chart = `<p>${tr('Each of 32 value heads keeps a 128 × 128 matrix of recent information. Every token updates that same matrix, keeping memory usage constant as the sequence grows.')}${plain('Each reader has a fixed-size notebook and updates it as new words arrive.')}</p>
      <div class="heat-header"><span class="ins-title">${tr('Memory gates by value head')}</span><span class="heat-tip">${tr('Choose a column')}</span></div>
      <div class="gate-chart">${Array.from({ length: 32 }, (_, j) => `<button data-head="${j}" aria-label="${tr('Value head {0}', j + 1)}" aria-pressed="${j === h}" title="${tr('Head {0} · keep {1} · update {2}', j + 1, pct(values[j]), pct(values[32 + j]))}"><span><i style="height:${100 * values[j]}%"></i></span><span><i style="height:${100 * values[32 + j]}%"></i></span><b>${j + 1}</b></button>`).join('')}</div>
      <div class="stat-grid three">${miniStat(tr('Value head'), two(h + 1))}${miniStat(tr('Keep old state α'), pct(values[h]), 'var(--teal)')}${miniStat(tr('Write strength β'), pct(values[h + 32]), 'var(--violet)')}</div>
      <p>${tr('The first gate retains {0} of the previous memory. The key reads a prediction from that decayed state. The second gate writes {1} of the error between the observed value and that prediction. These gates act independently.', pct(values[h]), pct(values[32 + h]))}${plain('One setting keeps old notes. The other controls how much to correct a wrong guess.')}</p>
      <details><summary>${tr('Follow the recurrent update')}</summary>
      <p>${tr('A four-position depthwise convolution and SiLU transform the projected queries, keys and values. A pair of value heads shares each of the 16 query/key heads. With normalized key k and scaled query q, the update in one head is')}${plain('Compare the guess with what arrived, then use the difference to fix the notes.')}</p>
      <div class="formula">S′ = αS<br>Δ = β(v − kᵀS′)<br>S ← S′ + kΔᵀ<br>read = qᵀS</div>
      <p>${tr('The model normalizes the result, multiplies it by a sigmoid output gate and projects all 4,096 components back to 2,048.')}${plain('Bring the answers to a similar scale before choosing which parts to pass along.')}</p></details>`
  }
  return {
    title: qsa ? tr('Qwen Sparse Attention') : 'Gated DeltaNet',
    kicker: context(pass, layer),
    body:
      tabs(layer, 'attention') +
      chart +
      `<div class="sub-actions">${layer === 2 ? go('ple', tr('N-gram lookup')) : ''}${go('matrices', tr('Inspect weight matrices'))}</div>`,
  }
}

export function expertPanel({ pass, layer }, opt) {
  const info = pass.layers[layer - 1]
  const rank = opt.rank ?? 0,
    shared = rank === K
  const id = info.ids[rank]
  const scale = shared ? info.shared : info.scores[rank]
  const samples = expertSamples(info, rank)
  const bin = opt.channel ?? 0
  const x = samples.gate[bin],
    y = samples.up[bin]
  const act = (x / (1 + Math.exp(-x))) * y
  const weights = Array.from(info.scores)
  const contribution = samples.down[0] * scale
  const selected = Array.from(info.ids)
  const lo = Math.min(...info.router),
    hi = Math.max(...info.router)
  const tile = (logit, i) => {
    const r = selected.indexOf(i)
    const intensity = (logit - lo) / Math.max(0.0001, hi - lo)
    const title = tr(
      'Expert {0} · {1}{2}',
      i,
      signed(logit, 3),
      r < 0 ? ' ' + tr('· inactive') : ' · ' + pct(weights[r]),
    )
    const attrs = `style="--int:${intensity.toFixed(2)}" title="${title}" data-expert="${i}"`
    return r >= 0
      ? `<button ${attrs} data-rank="${r}" aria-label="${title}" aria-pressed="${r === rank}"></button>`
      : `<i ${attrs}></i>`
  }
  return {
    title: tr('Mixture of experts'),
    kicker: context(pass, layer),
    body:
      tabs(layer, 'experts') +
      `<p>${tr('A 256 × 2,048 router scores the token. The top eight experts share 100% of the routed weight. A separate sigmoid gate controls one shared expert.')}${plain('The eight chosen helpers share one vote. The regular helper gets a separate vote.')}</p>
    <div class="expert-board">
      <div class="route-grid">${Array.from(info.router, tile).join('')}</div>
      <div class="ranks">
      ${selected.map((k, i) => `<button class="rank" data-rank="${i}" aria-pressed="${i === rank}"><span>#${k}</span><i><b style="width:${(100 * weights[i]) / weights[0]}%"></b></i><strong>${pct(weights[i])}</strong></button>`).join('')}
      <button class="rank" data-rank="8" aria-pressed="${shared}"><span>${tr('Shared')}</span><small>${tr('Gate')}</small><strong>${pct(info.shared)}</strong></button>
      </div>
    </div>
    <span class="fine" id="expert-readout">${tr('{0} · IDs start at zero', shared ? tr('The shared expert is always active.') : tr('Expert {0} · router logit {1}', id, signed(info.router[id], 4)))}</span>
    <section class="sub-section">
      <h3>${shared ? tr('Shared expert') : tr('Expert') + ' ' + id} <span class="muted">${tr('· 3,145,728 weights')}</span></h3>
      <p>${tr('Two 2,048 → 512 projections produce a gate and an “up” vector. The gate passes through SiLU and multiplies the up vector element by element. A third matrix maps those 512 products back to 2,048 values.')}${plain('One list holds possible clues. A second list turns each clue up or down.')}</p>
      <div class="sample-tabs">
        <span>${tr('First eight hidden coordinates')}</span><div class="segmented">${Array.from({ length: 8 }, (_, i) => `<button data-coordinate="${i}" aria-pressed="${bin === i}">${i}</button>`).join('')}</div>
      </div>
      <div class="formula">SiLU(${signed(x, 4)}) × ${signed(y, 4)} ≈ ${signed(act, 5)}</div>
      <p>${tr('For output coordinate 0, this expert contributes {0} × {1} ≈', signed(samples.down[0], 5), scale.toFixed(4))} <b>${signed(contribution, 5)}</b>${tr('. Adding all nine contributions gives')} <b>${signed(info.moeUpdate, 5)}</b> ${tr('before the residual update.')}${plain('Multiply each answer by its share, then add the nine results.')}</p>
    </section>
    <div class="sub-actions">${go('residual', tr('Where the sum goes'))}${go('matrices', tr('Explore matrices'))}</div>`,
    mount(root) {
      function describe(target) {
        if (target.dataset.expert) root.querySelector('#expert-readout').textContent = target.title
      }
      root.querySelector('.route-grid').onpointerover = e => describe(e.target)
      root.querySelector('.route-grid').onpointerdown = e => describe(e.target)
    },
  }
}

export function residualPanel({ pass, layer }, opt) {
  const info = pass.layers[layer - 1]
  const r = opt.stream ?? 0
  const one = i => info.initial[i] + info.attnUpdate * info.injectA[i]
  const twoUpdates = i => one(i) + info.moeUpdate * info.injectM[i]
  return {
    title: tr('Four residual streams'),
    kicker: context(pass, layer),
    body:
      tabs(layer, 'residual') +
      `<p>${tr('The token starts with four copies of its embedding. Each block reads a gated mixture of the streams, then writes a different amount of its result back to each one.')}${plain('Four copies start alike. They change as different amounts get added to each one.')}</p>
    <div class="stream-table">
      <div><span>${tr('Stream')}</span><span>${tr('Input')}</span><span>${tr('After attention')}</span><span>${tr('After experts')}</span></div>
      ${Array.from({ length: 4 }, (_, i) => `<button data-stream="${i}" aria-pressed="${r === i}"><strong>${two(i + 1)}</strong><span>${signed(info.initial[i], 4)}</span><span>${signed(one(i), 4)}</span><span>${signed(twoUpdates(i), 4)}</span></button>`).join('')}
    </div>
    <p class="fine">${tr('Coordinate 0 of each 2,048-value stream. Values after each update are reconstructed from rounded measurements.')}${plain('Follow the first number in each list to see how it changes.')}</p>
    <section class="sub-section"><h3>${tr('Stream {0}', r + 1)}</h3>
      <p>${tr('The attention result adds one scaled update. The combined expert output adds another. Both injection factors range from 0 to 2.')}${plain('A factor of 0 adds nothing, 1 adds the whole change and 2 adds it twice.')}</p>
      <div class="formula">${signed(info.initial[r], 5)} + ${info.injectA[r].toFixed(4)} × (${signed(info.attnUpdate, 5)}) ≈ ${signed(one(r), 5)}<br>${signed(one(r), 5)} + ${info.injectM[r].toFixed(4)} × (${signed(info.moeUpdate, 5)}) ≈ ${signed(twoUpdates(r), 5)}</div>
    </section>
    <details><summary>${tr('How is a mixed input formed?')}</summary><p>${tr('Normalize each stream by its root mean square, then apply learned scales. Concatenate 4 × 2,048 values. One projection compresses these to 256, and another expands them into 8,192 sigmoid gates. Gate each coordinate, then average across four streams. The result is the input vector shown by the inspector.')}${plain('For each spot in the list, choose how much to take from each of the four copies.')}</p><p>${tr('In the MLX checkpoint the first projection also produces four injection coefficients, giving it 260 rows. The final mixer has no injection and uses just 256 rows.')}${plain('All four extra numbers say how much to write back. The last step only reads.')}</p></details>
    <div class="sub-actions">${go('vector', tr('Explore the vector'))}${go('matrices', tr('Inspect mixer weights'))}</div>`,
  }
}

export function plePanel({ pass, ex, frame }) {
  const prefixes = [
    tr('⟨start⟩'),
    tr('⟨start⟩'),
    ...ex.steps.slice(0, frame.index + 1).map(s => esc(parts(s.text))),
  ]
  return {
    title: tr('An extra lookup at layer 2'),
    kicker: tr('N-gram embeddings'),
    body: `<p>${tr('Short token patterns have their own learned table. Just before layer 2’s attention mixer, the current token and its two neighbors select 16 rows from more than 20 billion weights.')}${plain('A pair like “ice cream” gives a clue you might miss if you read only “cream”.')}</p>
    <div class="gram-tables">
      ${[2, 3]
        .map(
          (n, k) => `<div><h3>${k === 0 ? tr('Bigram') : tr('Trigram')}</h3>
        <div class="gram-tokens">${prefixes
          .slice(-n)
          .map(t => `<b>${t}</b>`)
          .join('')}</div>
        <div class="axis"><span>${tr('Table')}</span><span>${tr('Selected row')}</span></div>
        ${pass.rows
          .slice(k * 8, k * 8 + 8)
          .map((row, i) => readout(two(k * 8 + i), num(row)))
          .join('')}</div>`,
        )
        .join('')}
    </div>
    <p>${tr('Each table uses a different prime row count. Hashing the same pattern into several tables gives it several representations. Row IDs are zero-based. Positions before the sequence use the end-of-text ID.')}${plain('Each table has its own rule for turning the same text into a row number.')}</p>
    <div class="formula">${tr('16 rows × 128 values = 2,048 values read')}</div>
    <p>${tr('The 16 vectors join into one. Projections create a shared value and a key for each stream. The keys control how much to add, and a short convolution mixes in earlier positions.')}${plain('Line up 16 strips of 128 numbers to make one long list of 2,048.')}</p>
    <div class="sub-actions">${go('ngramVector', tr('See lookup vector'))}${go('matrices', tr('Explore weight tables'))}</div>`,
  }
}
