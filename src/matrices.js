import { plain, tr } from './i18n.js'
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
    'Use the piece’s ID like a seat number to find the right row.',
  ],
  lm_head: [
    'Language model head',
    'Multiply the final mixed vector by this matrix to get a logit for each of 248,320 padded vocabulary slots. This table is learned separately from the input embeddings.',
    'Each row checks how well one possible next piece fits the text.',
  ],
  'linear_attn.in_proj_qkv': [
    'Queries, keys and values',
    'One matrix produces 2,048 query values, 2,048 key values and 4,096 value coordinates. A four-position convolution combines recent tokens before the recurrent update.',
    'This makes a question, labels to search and information to keep.',
  ],
  'linear_attn.in_proj_a': [
    'Decay projection',
    'One output per value head controls how much of the prior recurrent state survives. A learned offset and time scale turn these numbers into decay factors.',
    'Decide how much of the previous notes to keep.',
  ],
  'linear_attn.in_proj_b': [
    'Write projection',
    'A sigmoid turns each of the 32 outputs into the fraction of the value prediction error written into memory.',
    'Decide how much of a mistake to correct this time.',
  ],
  'linear_attn.in_proj_z': [
    'Output gate',
    'This projection controls how much of each normalized memory readout reaches the result. Qwen4 uses a sigmoid gate here.',
    'Pick which parts of the notes to use now.',
  ],
  'linear_attn.A_log': [
    'Memory time scales',
    'These 32 learned log scales set the sensitivity of memory decay to the decay projection.',
    'Some notes can fade quickly while others stay useful for longer.',
  ],
  'linear_attn.dt_bias': [
    'Decay bias',
    'An offset for each value head shifts its decay input before the softplus operation.',
    'This gives each reader its own starting setting for forgetting.',
  ],
  'linear_attn.conv1d': [
    'Local convolution',
    'Each of the 8,192 projected channels mixes four neighboring positions with its own four learned coefficients. SiLU then adds a nonlinearity.',
    'Read four neighboring pieces together to pick up short patterns.',
  ],
  'linear_attn.norm': [
    'Readout normalization',
    'Each head’s 128 values are normalized using their root mean square, scaled by this vector, then gated.',
    'Adjust the scale so one reader’s large numbers do not drown out the others.',
  ],
  'linear_attn.out_proj': [
    'Memory output projection',
    'The 32 gated readouts each have 128 components. This matrix maps their concatenation back to 2,048 for the residual update.',
    'Fit the answers from 32 readers back into a list of 2,048 numbers.',
  ],
  'self_attn.q_proj': [
    'Query and output gate',
    'The projection packs 16 queries of width 256 with a second set of 16 × 256 output gates. The gates control the attention result after reading the values.',
    'Ask 16 questions and decide how much of each answer to keep.',
  ],
  'self_attn.k_proj': [
    'Key projection',
    'Two keys of 256 values describe the current position to future queries. Each key is shared by eight query heads.',
    'Give this piece two labels so later questions can find it.',
  ],
  'self_attn.v_proj': [
    'Value projection',
    'Two 256-value content vectors enter the cache for this position. The attention weights decide how much each query receives.',
    'Store the information that can be read once the right label is found.',
  ],
  'self_attn.q_norm': [
    'Query normalization',
    'Learned scales set the amplitude of each normalized query coordinate before rotary position encoding.',
    'Put questions on a similar scale before comparing them with the labels.',
  ],
  'self_attn.k_norm': [
    'Key normalization',
    'The same 256 learned key scales are used in each key head before rotary position encoding.',
    'Adjust the labels in the same way so they can be compared fairly.',
  ],
  'self_attn.o_proj': [
    'Attention output projection',
    'After weighting cached values and applying the output gate, the 16 heads join into 4,096 values. This matrix returns them to the 2,048-wide stream.',
    'Turn the results from 16 readers into a single list of the right length.',
  ],
  'self_attn.indexer.index_qk_proj': [
    'Sparse indexer',
    'Four 128-value index queries and one 128-value index key score blocks of four tokens. Short sequences fit the entire selection budget and skip pruning.',
    'In a long text, first pick the sections worth a closer look.',
  ],
  'self_attn.indexer.k_layernorm': [
    'Indexer key norm',
    'Scales the normalized key that helps rank groups of four tokens for sparse attention.',
    'Put the labels for groups of words on the same scale.',
  ],
  'self_attn.indexer.q_layernorm': [
    'Indexer query norm',
    'Scales normalized index queries used to decide which groups of cached positions to examine.',
    'Adjust the search clues before choosing which groups to read.',
  ],
  'mlp.gate': [
    'Expert router',
    'Each row scores one of the 256 routed experts. The eight best logits pass through a softmax to determine their share of the routed output.',
    'A higher score gives a helper a better chance of joining the team.',
  ],
  'mlp.shared_expert_gate': [
    'Shared expert gate',
    'One dot product passes through a sigmoid. This gate weights the shared expert separately from the top-eight mixture.',
    'This sets the volume of the regular helper’s voice.',
  ],
  'ple.conv1d': [
    'N-gram convolution',
    'One four-tap filter per stream coordinate blends the gated lookup with positions three, six and nine tokens earlier.',
    'Combine this clue with clues from 3, 6 and 9 pieces back.',
  ],
  'ple.norm_conv': [
    'N-gram input normalization',
    'Normalizes the gated lookup before the short convolution.',
    'Adjust the new clue before mixing it with earlier clues.',
  ],
  'ple.norm_key': [
    'N-gram key normalization',
    'Rescales lookup keys within each of the four streams.',
    'Adjust the labels that came from the phrase tables.',
  ],
  'ple.norm_query': [
    'N-gram query normalization',
    'Rescales the four streams before comparing them to the lookup keys.',
    'Get each set of notes ready to compare with its label.',
  ],
  'ple.key_proj': [
    'N-gram keys',
    'The 16 joined lookup rows produce four keys of 2,048 values, one for each residual stream.',
    'Make one label for each set of notes from the same lookup.',
  ],
  'ple.value_proj': [
    'N-gram value',
    'A single value vector from the lookup can be written into each stream with its own gate.',
    'The same clue is available to all four copies, but each can take a different amount.',
  ],
}

export function describe(key) {
  if (catalog[key]) return [tr(catalog[key][0]), tr(catalog[key][1]), catalog[key][2]]
  if (key.startsWith('ple.ple_embedding')) {
    const i = Number(key.split('.').at(-1))
    return [
      (i < 8 ? tr('Bigram') : tr('Trigram')) + ' ' + tr('table') + ' ' + two((i % 8) + 1),
      tr(
        'A hash of the current and preceding token IDs selects a single 128-value row in this table. The 16 lookups concatenate into one 2,048-value vector.',
      ),
      'Turn a short word pattern into a row number, then read just that row.',
    ]
  }
  if (key.includes('hyper_connection')) {
    const final = key.startsWith('hyper_connection_mixer')
    const pre = final ? tr('Readout') : key.startsWith('attn_') ? tr('Attention mixer') : tr('Expert mixer')
    if (key.endsWith('hc_norm'))
      return [
        pre + ' ' + tr('· RMS scale'),
        tr('Each stream is normalized independently, then scaled by its own 2,048 learned values.'),
        'First bring the four lists to a similar scale, then adjust individual entries.',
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
        'Summarize four long lists in 256 numbers to decide how to combine them.',
      ]
    return [
      pre + ' ' + tr('· expand'),
      tr(
        'A 256-dimensional bottleneck feeds 8,192 individual sigmoid gates. Multiply each stream coordinate by its gate and average the four streams.',
      ),
      'Use the short summary to adjust each entry in the four long lists.',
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
  const summary = {
    gate_proj: 'Each setting makes one clue stronger or weaker.',
    up_proj: 'Produce 512 possible clues to choose from.',
    down_proj: 'Turn the chosen clues into an answer the model can add to its notes.',
  }[projection]
  return [type + ' ' + tr('expert ·') + ' ' + title, meaning, summary]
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
  const [name, explanation, summary] = describe(key)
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
       <p>${tr('One learned vector, arranged in rows of {0} for inspection. The first coordinate is zero.', crop.cols)}${plain('Read left to right, then continue on the next line. It is still one list.')}</p>`
    : `<h3>${tr('{0} × {1} sample', crop.rows, crop.cols)}</h3>
       <p>${tr('{0}Top-left corner of the learned {1}. {2}', isRouted ? tr('Expert 0 is a fixed sample from the bank of 256.') + ' ' : '', key.includes('conv1d') ? tr('filter bank') : tr('matrix'), isRouted ? tr('Each expert uses') + ' ' + num(size / E) + ' ' + tr('weights in this projection.') : '')}${plain('You are seeing a small corner of a much larger number table.')}</p>`
  return {
    title: name,
    kicker: one ? tr('Model weights') : tr('Layer') + ' ' + two(layer) + '  /  ' + id,
    body: `<div class="dialog-tools matrix-tools">${layerChooser(layer)}<label class="select-label">${tr('Tensor')}<select data-select="matrix">${options}</select></label></div>
      <code class="tensor-path">${path}${key.endsWith('A_log') || key.endsWith('dt_bias') ? '' : '.weight'}</code>
      <p>${explanation}${plain(summary)}</p>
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
      <p class="fine">${tr('{0}The samples come from the local 4-bit conversion, with some tensors retained in BF16. Storage above assumes two bytes per parameter.', shape.length >= 2 ? tr('Projection shapes use output rows × input columns. Embeddings use table rows × vector width.') + ' ' : '')}${plain('The size above is what the numbers would take if each used two bytes.')}</p>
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
