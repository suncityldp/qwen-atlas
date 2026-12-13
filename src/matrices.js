import { tr } from './i18n.js'
import { icon } from './icons.js'
import {
  num,
  bytes,
  projectionKeys,
  shapes,
  product,
  matrixCrop,
  two,
  sparse,
  esc,
  clean,
  clamp,
  E,
} from './model.js'
import { go, signed, miniStat, heatmap, heatLegend, attachHeat } from './probes.js'
import { layerChooser } from './layers.js'

const catalog = {
  embed_tokens: [
    'Token embedding',
    'One input ID selects one row. Every occurrence of this token starts from the same 2,048 numbers. The following layers add context.',
  ],
  lm_head: [
    'Language model head',
    'Multiply the final mixed vector by this matrix to get a logit for each of 248,320 padded vocabulary slots. This table is learned separately from the input embeddings.',
  ],
  'linear_attn.in_proj_qkv': [
    'Queries, keys and values',
    'One matrix produces 2,048 query values, 2,048 key values and 4,096 value coordinates. A four-position convolution combines recent tokens before the recurrent update.',
  ],
  'linear_attn.in_proj_a': [
    'Decay projection',
    'One output per value head controls how much of the prior recurrent state survives. A learned offset and time scale turn these numbers into decay factors.',
  ],
  'linear_attn.in_proj_b': [
    'Write projection',
    'A sigmoid turns each of the 32 outputs into the fraction of the value prediction error written into memory.',
  ],
  'linear_attn.in_proj_z': [
    'Output gate',
    'This projection controls how much of each normalized memory readout reaches the result. Qwen4 uses a sigmoid gate here.',
  ],
  'linear_attn.A_log': [
    'Memory time scales',
    'These 32 learned log scales set the sensitivity of memory decay to the decay projection.',
  ],
  'linear_attn.dt_bias': [
    'Decay bias',
    'An offset for each value head shifts its decay input before the softplus operation.',
  ],
  'linear_attn.conv1d': [
    'Local convolution',
    'Each of the 8,192 projected channels mixes four neighboring positions with its own four learned coefficients. SiLU then adds a nonlinearity.',
  ],
  'linear_attn.norm': [
    'Readout normalization',
    'Each head’s 128 values are normalized using their root mean square, scaled by this vector, then gated.',
  ],
  'linear_attn.out_proj': [
    'Memory output projection',
    'The 32 gated readouts each have 128 components. This matrix maps their concatenation back to 2,048 for the residual update.',
  ],
  'self_attn.q_proj': [
    'Query and output gate',
    'The projection packs 16 queries of width 256 with a second set of 16 × 256 output gates. The gates control the attention result after reading the values.',
  ],
  'self_attn.k_proj': [
    'Key projection',
    'Two keys of 256 values describe the current position to future queries. Each key is shared by eight query heads.',
  ],
  'self_attn.v_proj': [
    'Value projection',
    'Two 256-value content vectors enter the cache for this position. The attention weights decide how much each query receives.',
  ],
  'self_attn.q_norm': [
    'Query normalization',
    'Learned scales set the amplitude of each normalized query coordinate before rotary position encoding.',
  ],
  'self_attn.k_norm': [
    'Key normalization',
    'The same 256 learned key scales are used in each key head before rotary position encoding.',
  ],
  'self_attn.o_proj': [
    'Attention output projection',
    'After weighting cached values and applying the output gate, the 16 heads join into 4,096 values. This matrix returns them to the 2,048-wide stream.',
  ],
  'self_attn.indexer.index_qk_proj': [
    'Sparse indexer',
    'Four 128-value index queries and one 128-value index key score blocks of four tokens. Short sequences fit the entire selection budget and skip pruning.',
  ],
  'self_attn.indexer.k_layernorm': [
    'Indexer key norm',
    'Scales the normalized key that helps rank groups of four tokens for sparse attention.',
  ],
  'self_attn.indexer.q_layernorm': [
    'Indexer query norm',
    'Scales normalized index queries used to decide which groups of cached positions to examine.',
  ],
  'mlp.gate': [
    'Expert router',
    'Each row scores one of the 256 routed experts. The eight best logits pass through a softmax to determine their share of the routed output.',
  ],
  'mlp.shared_expert_gate': [
    'Shared expert gate',
    'One dot product passes through a sigmoid. This gate weights the shared expert separately from the top-eight mixture.',
  ],
  'ple.conv1d': [
    'N-gram convolution',
    'One four-tap filter per stream coordinate blends the gated lookup with positions three, six and nine tokens earlier.',
  ],
  'ple.norm_conv': [
    'N-gram input normalization',
    'Normalizes the gated lookup before the short convolution.',
  ],
  'ple.norm_key': ['N-gram key normalization', 'Rescales lookup keys within each of the four streams.'],
  'ple.norm_query': [
    'N-gram query normalization',
    'Rescales the four streams before comparing them to the lookup keys.',
  ],
  'ple.key_proj': [
    'N-gram keys',
    'The 16 joined lookup rows produce four keys of 2,048 values, one for each residual stream.',
  ],
  'ple.value_proj': [
    'N-gram value',
    'A single value vector from the lookup can be written into each stream with its own gate.',
  ],
}

export function describe(key) {
  if (catalog[key]) return catalog[key].map(message => tr(message))
  if (key.startsWith('ple.ple_embedding')) {
    const i = Number(key.split('.').at(-1))
    return [
      (i < 8 ? tr('Bigram') : tr('Trigram')) + ' ' + tr('table') + ' ' + two((i % 8) + 1),
      tr(
        'A hash of the current and preceding token IDs selects a single 128-value row in this table. The 16 lookups concatenate into one 2,048-value vector.',
      ),
    ]
  }
  if (key.includes('hyper_connection')) {
    const final = key.startsWith('hyper_connection_mixer')
    const pre = final ? tr('Readout') : key.startsWith('attn_') ? tr('Attention mixer') : tr('Expert mixer')
    if (key.endsWith('hc_norm'))
      return [
        pre + ' ' + tr('· RMS scale'),
        tr('Each stream is normalized independently, then scaled by its own 2,048 learned values.'),
      ]
    if (key.endsWith('weight_down'))
      return [
        pre + ' ' + tr('· compress'),
        final
          ? tr(
              'Compress the four normalized streams to 256 features for the last readout. No injection factors are needed after this point.',
            )
          : tr(
              'Compress four normalized streams to 256 features for the mixer. The MLX format combines four additional rows here for the residual injection factors.',
            ),
      ]
    return [
      pre + ' ' + tr('· expand'),
      tr(
        'A 256-dimensional bottleneck feeds 8,192 individual sigmoid gates. Multiply each stream coordinate by its gate and average the four streams.',
      ),
    ]
  }
  const type = key.includes('switch_mlp') ? tr('Routed') : tr('Shared')
  const projection = key.split('.').at(-1)
  const title = { gate_proj: tr('gate'), up_proj: tr('up'), down_proj: tr('down') }[projection]
  const meaning = {
    gate_proj: tr(
      'A learned projection makes 512 gates. SiLU transforms them before multiplying the up projection element by element.',
    ),
    up_proj: tr(
      'A parallel projection of the same input gives 512 features. The gate projection controls which of them pass through.',
    ),
    down_proj: tr(
      'Map the 512 gated values back to 2,048. The result is scaled by the expert’s routing weight or shared gate.',
    ),
  }[projection]
  return [type + ' ' + tr('expert ·') + ' ' + title, meaning]
}

function groups(layer) {
  const layers = Object.entries(shapes.common)
  const names = obj => Object.keys(obj)
  const entries = {
    [tr('Input and output')]: names(shapes.bookends),
    [tr('Residual mixers')]: layers.filter(([k]) => k.includes('hyper_connection')).map(([k]) => k),
    [sparse(layer) ? tr('Sparse attention') : 'Gated DeltaNet']: names(
      sparse(layer) ? shapes.sparse : shapes.delta,
    ),
    [tr('Mixture of experts')]: layers.filter(([k]) => k.startsWith('mlp.')).map(([k]) => k),
  }
  if (layer === 2)
    entries[tr('N-gram lookup')] = names(shapes.ple).sort((a, b) =>
      a.localeCompare(b, 'en', { numeric: true }),
    )
  return entries
}
export function matrixPanel({ pass, layer }, opt) {
  const collections = groups(layer)
  const dims = Object.assign(
    {},
    shapes.bookends,
    shapes.common,
    sparse(layer) ? shapes.sparse : shapes.delta,
    layer === 2 ? shapes.ple : {},
  )
  const key = opt.key in dims ? opt.key : sparse(layer) ? 'self_attn.q_proj' : 'linear_attn.in_proj_qkv'
  if (key !== opt.key) {
    opt.key = key
    opt.cell = 0
  }
  const math = Object.entries(projectionKeys(layer)).find(([, tensor]) => key === tensor)?.[0]
  const shape = dims[key]
  const [name, explanation] = describe(key)
  const crop = matrixCrop(key, layer)
  const size = product(shape)
  const isRouted = key.includes('switch_mlp')
  const vector = shape.length === 1
  const id = vector ? tr('Learned vector') : isRouted ? tr('Expert bank') : tr('Weight matrix')
  const embed = key === 'embed_tokens',
    output = key === 'lm_head'
  const one = embed || output || key.startsWith('hyper_connection_mixer')
  const path = (one ? '' : `layers.${layer - 1}.`) + key
  const options = Object.entries(collections)
    .map(
      ([label, keys]) =>
        `<optgroup label="${label}">${keys.map(k => `<option value="${k}" ${k === key ? 'selected' : ''}>${describe(k)[0]}</option>`).join('')}</optgroup>`,
    )
    .join('')
  const follow = embed
    ? 'embedVector'
    : output
      ? 'math'
      : key.includes('mlp.')
        ? 'experts'
        : key.startsWith('ple.')
          ? 'ple'
          : key.includes('hyper_connection')
            ? 'residual'
            : 'attention'
  const jump = {
    embedVector: tr('Read the token vector'),
    math: tr('Multiply a full row'),
    experts: tr('See the expert weights'),
    ple: tr('Read the n-grams'),
    residual: tr('Inspect four streams'),
    attention: tr('See the attention data'),
  }
  const lookup = key.startsWith('ple.ple_embedding')
  const row = embed
    ? pass.id
    : lookup
      ? pass.rows[+key.split('.').at(-1)]
      : output
        ? pass.choices[0][0]
        : null
  const preview =
    row != null
      ? `<div class="callout-note">${embed ? tr('Input ID') : output ? tr('Winning row') : tr('Selected row')} <b>${num(row)}</b> · ${embed ? esc(clean(pass.text)) : output ? esc(clean(pass.choices[0][1])) : tr('128 values')}</div>`
      : ''
  const caption = vector
    ? `<h3>${tr('{0} values', crop.values.length === size ? tr('All') + ' ' + size : tr('First') + ' ' + crop.values.length)}</h3>
       <p>${tr('One learned vector, arranged in rows of {0} for inspection. The first coordinate is zero.', crop.cols)}</p>`
    : `<h3>${tr('{0} × {1} sample', crop.rows, crop.cols)}</h3>
       <p>${tr('{0}Top-left corner of the learned {1}. {2}', isRouted ? tr('Expert 0 is a fixed sample from the bank of 256.') + ' ' : '', key.includes('conv1d') ? tr('filter bank') : tr('matrix'), isRouted ? tr('Each expert uses') + ' ' + num(size / E) + ' ' + tr('weights in this projection.') : '')}</p>`
  return {
    title: name,
    kicker: one ? tr('Model weights') : tr('Layer') + ' ' + two(layer) + '  /  ' + id,
    body: `<div class="dialog-tools matrix-tools">${layerChooser(layer)}<label class="select-label">${tr('Tensor')}<select data-select="matrix">${options}</select></label></div>
      <code class="tensor-path">${path}${key.endsWith('A_log') || key.endsWith('dt_bias') ? '' : '.weight'}</code>
      <p>${explanation}</p>
      <div class="stat-grid matrix-stats">
        ${miniStat(tr('Shape'), shape.map(num).join(' × '), 'var(--teal)')}
        ${miniStat(tr('Parameters'), num(size))}
        ${miniStat(tr('BF16 size'), bytes(size * 2))}
      </div>
      ${preview}
      <div class="matrix-sample"><div>${heatmap(crop.values, crop.cols, tr('Weight sample'))}</div><div class="sample-copy">
        ${caption}
        <div class="sample-value" id="matrix-value"></div>
        <div id="matrix-legend"></div>
        <span class="note">${tr('Point or tap to read a weight')}</span></div></div>
      <p class="fine">${tr('{0}The samples come from the local 4-bit conversion, with some tensors retained in BF16. Storage above assumes two bytes per parameter.', shape.length >= 2 ? tr('Projection shapes use output rows × input columns. Embeddings use table rows × vector width.') + ' ' : '')}</p>
      <div class="sub-actions">${math ? `<button class="inline-button" data-product="${math}">${tr('Multiply row 0 {0}', icon('ArrowRight', 15))}</button>` : ''}${go('flow', tr('Trace matrix flow'))}${go(follow, jump[follow])}${output ? go('probs', tr('Top predictions')) : ''}</div>`,
    mount(root) {
      attachHeat(root, crop.values, clamp(opt.cell ?? 0, 0, crop.values.length - 1), i => {
        opt.cell = i
        root.querySelector('#matrix-value').innerHTML =
          `<span>[${vector ? i : Math.floor(i / crop.cols) + ', ' + (i % crop.cols)}]</span> <b>${signed(crop.values[i], 6)}</b>`
      })
      root.querySelector('#matrix-legend').innerHTML = heatLegend(+root.querySelector('#heat').dataset.clip)
    },
  }
}
