import { plain, tr } from './i18n.js'
import { icon } from './icons.js'
import { shapes, two, num, N, sparse, clean, esc, pct } from './model.js'
import { layerChooser } from './layers.js'

// Each row is a parallel set of learned tensors. Text between rows describes
// operations and shortcuts, including branches that have no learned weights.
const mixer = prefix => [
  [[prefix + '.hc_norm', tr('Stream scales')]],
  tr('RMS-normalize each stream. Join 4 × 2,048 coordinates.') +
    plain('Put all four lists on a similar scale, then join them end to end.'),
  [[prefix + '.input_mix_weight_down', tr('Compress')]],
  prefix === 'hyper_connection_mixer'
    ? tr('Divide by 4. Apply SiLU to all 256 values.') +
      plain('The model adjusts 256 clues before using them to mix the notes.')
    : tr(
        'Divide by 4. Apply SiLU to the first 256 values. Save the last four as update factors after 2 × sigmoid.',
      ) + plain('The last four numbers tell each copy how big an edit to make.'),
  [[prefix + '.input_mix_weight_up', tr('Expand')]],
  tr('Multiply the normalized streams by 8,192 sigmoid gates. Average across streams to get 2,048 values.') +
    plain('Adjust each entry, then average the four entries in the same spot.'),
]
const expert = (prefix, name) => [
  [
    [prefix + '.gate_proj', name + ' ' + tr('gate')],
    [prefix + '.up_proj', name + ' ' + tr('up')],
  ],
  tr('Multiply SiLU(gate) by up, one coordinate at a time.') +
    plain('One list works like a volume control for the other.'),
  [[prefix + '.down_proj', name + ' ' + tr('down')]],
]

export function flowSections(layer, pass) {
  const info = pass.layers[layer - 1]
  const sections = []
  const add = (title, color, parts, link) => sections.push({ title, color, parts, link })
  if (layer === 1)
    add(
      tr('Look up the input'),
      'teal',
      [
        [['embed_tokens', tr('Embedding table')]],
        tr('Copy row {0} into four 2,048-value streams.', num(pass.id)) +
          plain('Make four identical copies of the starting list.'),
      ],
      ['embedVector', tr('Embedding')],
    )
  if (layer === 2)
    add(
      tr('Add local context'),
      'teal',
      [
        tr('The last two and three IDs choose 16 rows by hashing.') +
          plain('Turn the last two or three pieces into row numbers for the tables.'),
        Array.from({ length: 16 }, (_, i) => [
          'ple.ple_embedding.ngram_embedding.' + i,
          (i < 8 ? tr('Bigram') + ' ' : tr('Trigram') + ' ') + two((i % 8) + 1),
        ]),
        tr('Join 16 rows of 128 numbers into one vector.') +
          plain('Sixteen groups of 128 make one list of 2,048.'),
        [
          ['ple.key_proj', tr('Four keys')],
          ['ple.value_proj', tr('Shared value')],
        ],
        [
          ['ple.norm_key', tr('Key scales')],
          ['ple.norm_query', tr('Stream scales')],
        ],
        tr('Compare each normalized stream to its key. The score gates the shared value.') +
          plain('Each set of notes takes a different amount of the same clue.'),
        [['ple.norm_conv', tr('Gated value scales')]],
        [['ple.conv1d', tr('Dilated convolution')]],
        tr('Add the gated value and the SiLU-filtered result to each stream.') +
          plain('Add both the new clue and what it suggests together with earlier clues.'),
      ],
      ['ple', tr('Lookup rows')],
    )
  add(tr('Mix four streams for attention'), 'teal', mixer('attn_hyper_connection'), [
    'residual',
    tr('Streams'),
  ])
  if (sparse(layer)) {
    add(
      tr('Read from earlier tokens'),
      'sky',
      [
        [
          ['self_attn.q_proj', tr('Queries + gates')],
          ['self_attn.k_proj', tr('Keys')],
          ['self_attn.v_proj', tr('Values')],
        ],
        [
          ['self_attn.q_norm', tr('Query scales')],
          ['self_attn.k_norm', tr('Key scales')],
        ],
        tr(
          'Rotate 64 coordinates by position. Cache two keys and two values per token. Each set serves eight queries.',
        ) + plain('Keep a position marker so the same word in two places can be told apart.'),
        tr(
          'On long inputs only, a parallel indexer selects blocks of keys. This recording keeps every position.',
        ) + plain('A short text fits in full. A long text needs a shortlist of useful sections.'),
        [['self_attn.indexer.index_qk_proj', tr('Index queries + key')]],
        [
          ['self_attn.indexer.q_layernorm', tr('Index query scales')],
          ['self_attn.indexer.k_layernorm', tr('Index key scales')],
        ],
        tr(
          'For each head, use softmax(QKᵀ ÷ 16) to weight cached values. Apply sigmoid gates and join 16 heads of width 256.',
        ) + plain('Each reader takes more from the words that match its question better.'),
        [['self_attn.o_proj', tr('Attention output')]],
        tr('Add the 2,048-value update to each stream using its saved factor.') +
          plain('The same change can be small in one copy and large in another.'),
      ],
      ['attention', tr('Head weights')],
    )
  } else {
    add(
      tr('Update recurrent memory'),
      'sky',
      [
        [
          ['linear_attn.in_proj_qkv', tr('Queries, keys, values')],
          ['linear_attn.in_proj_a', tr('Decay')],
          ['linear_attn.in_proj_b', tr('Write')],
          ['linear_attn.in_proj_z', tr('Output gate')],
        ],
        tr(
          'Filter the QKV branch over four positions. A separate decay branch uses a learned bias and time scale.',
        ) + plain('Read four nearby pieces together and decide how much of the past to keep.'),
        [
          ['linear_attn.conv1d', tr('QKV convolution')],
          ['linear_attn.dt_bias', tr('Decay bias')],
          ['linear_attn.A_log', tr('Log time scales')],
        ],
        tr(
          'Each of 32 heads decays its memory, writes a gated prediction error, then reads with its query.',
        ) + plain('Each reader revises a guess using what the text actually says.'),
        [['linear_attn.norm', tr('Readout scales')]],
        tr('Gate the normalized results with sigmoid. Join 32 heads of width 128.') +
          plain('Each of 32 readers passes on 128 numbers, making 4,096 in all.'),
        [['linear_attn.out_proj', tr('Memory output')]],
        tr('Add the 2,048-value update to each stream using its saved factor.') +
          plain('Each copy uses its own setting to decide how much to add.'),
      ],
      ['attention', tr('Memory gates')],
    )
  }
  add(tr('Mix the updated streams'), 'violet', mixer('mlp_hyper_connection'), ['residual', tr('Streams')])
  add(
    tr('Choose the experts'),
    'violet',
    [
      [
        ['mlp.gate', tr('Router')],
        ['mlp.shared_expert_gate', tr('Shared gate')],
      ],
      tr(
        'Softmax the eight highest router scores. Expert #{0} takes {1} of that mix. A separate sigmoid weights the shared branch at {2}.',
        info.ids[0],
        pct(info.scores[0]),
        pct(info.shared),
      ) + plain('The top eight split 100% between them. The regular helper is counted separately.'),
    ],
    ['experts', tr('Router scores')],
  )
  add(
    tr('Run eight routed experts'),
    'violet',
    [
      tr('The leading axis counts 256 experts. Only eight slices of each bank are used.') +
        plain('There are 256 sets of tools, but only eight are used this time.'),
      ...expert('mlp.switch_mlp', tr('Routed')),
      tr('Multiply each result by its routing weight and sum.') +
        plain('A helper with twice the share has twice the influence for the same answer.'),
    ],
    ['experts', tr('Selected experts')],
  )
  add(
    tr('Run the shared expert in parallel'),
    'gold',
    [
      ...expert('mlp.shared_expert', tr('Shared')),
      tr(
        'Multiply by the shared gate. Combine with the routed sum, then add the result to each stream using the second mixer’s factors.',
      ) + plain('Combine the regular helper’s answer with the other eight before editing the notes.'),
    ],
    ['shared', tr('Shared values')],
  )
  if (layer === N)
    add(
      tr('Predict the next token'),
      'gold',
      [
        ...mixer('hyper_connection_mixer'),
        [['lm_head', tr('Vocabulary projection')]],
        tr(
          'One dot product per row gives 248,320 logits. The highest score belongs to “{0}”.',
          esc(clean(pass.choices[0][1])),
        ) + plain('The model gives every possible next piece a score and finds the highest one.'),
      ],
      ['math', tr('Full dot product')],
    )
  return sections
}

export function flowPanel({ layer, pass }) {
  const dims = {
    ...shapes.bookends,
    ...shapes.common,
    ...(sparse(layer) ? shapes.sparse : shapes.delta),
    ...shapes.ple,
  }
  const nodes = row =>
    row
      .map(
        ([key, title]) => `<button data-matrix="${key}" title="${key}">
    <span>${title} ${icon('ArrowUpRight', 13)}</span><code>${dims[key].map(num).join(' × ')}</code></button>`,
      )
      .join('')
  const sections = flowSections(layer, pass)
  const content = sections
    .map(
      ({ title, color, parts, link }, i) => `
    <section style="--tone:var(--${color})"><b>${two(i + 1)}</b>
      <div><h3>${title}</h3><button class="inline-button" data-open="${link[0]}">${link[1]} ${icon('ArrowUpRight', 14)}</button></div>
      ${parts
        .map(row =>
          typeof row === 'string' ? `<p>${row}</p>` : `<div class="flow-nodes">${nodes(row)}</div>`,
        )
        .join('')}
    </section>`,
    )
    .join('')
  return {
    title: tr('Matrix flow'),
    kicker: tr('Layer {0}  /  {1}  /  ID {2}', two(layer), esc(clean(pass.text)), pass.id),
    body: `<div class="dialog-tools flow-tools">${layerChooser(layer)}
      <p class="fine">${tr('Follow the arrows down. Open any tensor to inspect its weights. Projection shapes list outputs × inputs.')}${plain('A 3 × 2 table takes two numbers in and gives three numbers back.')}</p></div>
      <div class="flow-path">
        ${layer === 1 ? '' : `<div class="flow-edge">${tr('Four streams from layer {0}', two(layer - 1))}</div>`}
        ${content}
        ${layer === N ? '' : `<button class="flow-edge" data-follow="${layer + 1}">${tr('Continue to layer {0} {1}', two(layer + 1), icon('ArrowRight', 15))}</button>`}
      </div>`,
  }
}
