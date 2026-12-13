import { tr } from './i18n.js'
import { icon } from './icons.js'
import { esc, clean, parts, pct } from './model.js'
import { go } from './probes.js'
const sources = [
  ['Qwen model card', 'https://huggingface.co/Qwen/Qwen4-35B-A3B#model-overview'],
  ['Model configuration', 'https://huggingface.co/Qwen/Qwen4-35B-A3B/blob/main/config.json'],
  ['Architecture notes', 'https://huggingface.co/blog/qwen4#what-is-new-with-qwen4'],
  ['MLX 4-bit checkpoint', 'https://huggingface.co/mlx-community/Qwen4-35B-A3B-4bit'],
  [
    'Transformers implementation',
    'https://github.com/huggingface/transformers/blob/main/src/transformers/models/qwen4_moe/modeling_qwen4_moe.py',
  ],
]
const links = () =>
  sources
    .map(
      ([label, href]) =>
        `<a href="${href}" rel="noopener noreferrer" target="_blank">${tr(label)} ${icon('ExternalLink', 13)}</a>`,
    )
    .join('')

export function aboutPanel() {
  return {
    kicker: tr('About the recording'),
    title: 'Qwen4-35B-A3B',
    body: `<p>${tr('Neural Atlas replays four completions calculated locally from the MLX Community 4-bit Qwen4 checkpoint. Each example is a plain text prefix without a chat template. The page runs offline and contains the measurements, plus small samples of weights. The four examples cover 51 token positions and 4,182 full vectors.')}</p>
    <section class="sub-section"><h3>${tr('What the model name counts')}</h3>
      <p>${tr('Qwen describes a 35B core with roughly 3B active per token. Adding the large n-gram tables, lookup projections and vision encoder brings this conversion to about 56B logical parameters. The original release also includes a multi-token prediction module. This conversion omits it.')}</p>
      <button class="inline-button" data-navigate="scale">${tr('See the full breakdown {0}', icon('ArrowRight', 15))}</button>
    </section>
    <section class="sub-section"><h3>${tr('What was measured')}</h3>
      <p>${tr('The recorder used 32-bit arithmetic for a forward pass through the quantized text weights. It kept the input embeddings, both mixed input vectors in each layer, router scores, active experts, memory gates, attention weights, final readouts and the ten highest logits. The prompts fit the sparse attention budget, so every preceding position is available.')}</p>
      <p>${tr('For a compact download, vector and matrix samples use 16-bit floats. Predictions use the original scores. Other runtimes, precision choices and chat formatting can change them.')}</p>
    </section>
    <section class="sub-section"><h3>${tr('How to read the drawing')}</h3>
      <p>${tr('The model view groups 40 decoder layers into ten sets of four. Each sheet has 2,048 cells. Brightness reflects activation magnitude on that sheet. Decoder sheets show the attention input, switching to the expert input when that stage is active. The embedding and LM head show the input row and final vector.')}</p>
      <p>${tr('Layer view uses samples of weights and activations. The curved paths illustrate data flow. The pulse marks playback progress. For exact shapes and connections, open Matrix flow. For relative size, choose Parameters.')}</p>
      <p>${tr('“Next token” previews the highest-scoring continuation. Before the last prompt token, the supplied text determines the next input. After that, the highest-scoring token is appended at each step. Each example stops at a preset length.')}</p>
    </section>
    <div class="sub-section"><h3>${tr('Sources')}</h3><p class="fine">${tr('Recorded with MLX checkpoint revision')} <code>8f55c0174e</code>${tr('. The repository contains SHA-256 checksums for all seven weight files and the tokenizer.')}</p><div class="source-links">${links()}</div></div>
    <details><summary>${tr('Licenses and credits')}</summary><pre class="licenses">${esc(document.getElementById('licenses').textContent)}</pre></details>`,
  }
}

const terms = [
  [
    'Token',
    'A piece of text assigned an integer ID. It can be a full word, part of a word, a space or punctuation.',
  ],
  ['Parameter', 'One number learned during training. The weights stay fixed during this recording.'],
  [
    'Vector',
    'An ordered list of numbers. Here, 2,048 values describe the current token at each main stage. The values change with context.',
  ],
  [
    'Matrix',
    'A grid of weights. A linear projection multiplies the input by each row and adds the products to make one output value per row.',
  ],
  [
    'Activation',
    'A value computed when a particular input moves through the model. A different sentence can give the same word different activations.',
  ],
  [
    'Head',
    'One of several parallel ways to mix information. Different heads have their own query patterns or recurrent states.',
  ],
  [
    'Expert',
    'A small neural network inside a layer. A router selects eight for each token, while one shared expert always runs. Expert IDs are local to their layer.',
  ],
  [
    'Residual stream',
    'A running representation that carries the input forward and accumulates scaled updates. Qwen4 uses four streams.',
  ],
  [
    'Logit',
    'A raw score for a possible next token. Subtracting two logits gives the log ratio of their probabilities at temperature 1.',
  ],
  ['Softmax', 'Exponential scoring followed by division by the sum. The resulting probabilities add to one.'],
  [
    'Greedy decoding',
    'Choosing the single highest-scoring token at each step. This makes the recorded path easy to follow.',
  ],
  [
    'Context window',
    'The maximum number of positions the model can consider. Qwen4 supports 1,048,576 positions natively. A position corresponds to one token, which can be part of a word.',
  ],
]
export function guidePanel({ pass, frame, ex }, opt) {
  const page = opt.page ?? 0
  const continuation = frame.index >= ex.count - 1
  const tour = [
    [
      tr('Start with one piece of text'),
      `${tr('The tokenizer assigns')} <b>${esc(parts(pass.text))}</b> ${tr('the ID')} <b>${pass.id}</b>${tr('. The symbol ␣ marks a space. A row of the embedding table turns this ID into 2,048 numbers. The four streams start from copies of that row.')}`,
      'embedVector',
      tr('Inspect the vector'),
    ],
    [
      tr('Read the context'),
      tr(
        'In each set of four layers, the first three update compact memory in Gated DeltaNet. The fourth uses sparse attention to read individual positions. A special lookup in layer 2 also brings in two-token and three-token patterns.',
      ),
      'attention',
      tr('See attention'),
    ],
    [
      tr('Select the experts'),
      tr(
        'Every layer ranks 256 experts. Eight selected networks work in parallel and their outputs are weighted and added. A ninth, shared network always runs. This lets a token use only a small part of the model’s parameters.',
      ),
      'experts',
      tr('Inspect routing'),
    ],
    [
      tr('Keep a running representation'),
      tr(
        'Four residual streams carry information through the stack. A learned mixer combines them before each operation. Afterward, each stream receives its own scaled copy of the update.',
      ),
      'residual',
      tr('Follow the streams'),
    ],
    [
      tr('Choose the next token'),
      `${tr('The output head scores each vocabulary slot. The leading prediction after')} <b>${esc(clean(pass.text))}</b> ${tr('is')} <b>${esc(clean(pass.choices[0][1]))}</b> ${tr('at {0}. {1}', pct(pass.choices[0][2]), continuation ? tr('In these examples, the model appends its top choice until the recording ends.') : tr('The supplied prompt takes precedence until all its tokens have been read.'))}`,
      'math',
      tr('Calculate a score'),
    ],
  ]
  const cards = [
    `<p>${tr('Press')} <b>${tr('Play')}</b> ${tr('to continue the prompt. Each pass updates the current vector, scores the next token and feeds it back into the network. Use')} <b>${tr('Step by')}</b> ${tr('to move with the arrows by token, word, layer or operation. Try')} <b>${tr('Split word')}</b> ${tr('under Example. The model writes “Rayleigh” in two tokens. Switch between pieces and joined text with the T button.')}</p>
      <div class="tour">${tour.map(([heading, body, key, link], i) => `<section><b>${i + 1}</b><div><h3>${heading}</h3><p>${body}</p>${go(key, link, 'ArrowUpRight')}</div></section>`).join('')}</div>`,
    `<p><b>${tr('Hover over a sheet')}</b> ${tr('or hold a finger on it for a short explanation and measurements from the current token.')} <b>${tr('Zoom in')}</b> ${tr('with the wheel or pinch outward over that sheet to unfold it. You can also click or tap.')}</p>
      <p>${tr('Earlier layers stay to the left and later ones to the right in the starting view. Pick one of them to follow it. Turn on')} <b>${tr('Only this layer')}</b> ${tr('for more room. Zoom out past the starting scale or press')} <b>Esc</b> ${tr('to fold the layer back. Drag to orbit and Shift-drag to pan.')}</p>
      <div class="reading-list">
        ${[
          [
            '#48eada',
            tr('Input and embedding'),
            tr('The first point is a token ID. The teal matrix looks up one learned row.'),
          ],
          [
            '#59ede0',
            tr('Token vector'),
            tr(
              'The peak chart shows the strongest positive and negative values in consecutive groups of coordinates. Switch to Grid for all 2,048 cells, then open the chart to read exact recorded values.',
            ),
          ],
          [
            '#669dff',
            tr('Decoder stack'),
            tr(
              'Ten groups of four sheets show 40 layers. In Layer view, blue marks memory or attention and violet marks the expert path.',
            ),
          ],
          [
            '#b092ff',
            tr('Expert routes'),
            tr(
              'The eight purple groups are the chosen experts. Each group shows the gate, up and down projections. The lower gold group is the shared expert.',
            ),
          ],
          [
            '#ffc578',
            tr('Output'),
            tr(
              'The final projection maps a vector to vocabulary scores. The gold token previews the top result.',
            ),
          ],
          [
            '#a6b4ce',
            tr('Dots and paths'),
            tr(
              'Brightness samples the magnitude of weights or activations. Paths show representative connections. Use the matrix viewer for dimensions and the parameter map for relative size.',
            ),
          ],
        ]
          .map(
            ([color, title, body]) =>
              `<section style="--t:${color}"><i></i><div><h3>${title}</h3><p>${body}</p></div></section>`,
          )
          .join('')}
      </div>
      <div class="sub-actions">${go('flow', tr('Trace matrix flow'))}${go('settings', tr('Controls and shortcuts'))}${go('about', tr('About the data'))}</div>`,
    `<dl class="glossary">${terms.map(([k, v]) => `<dt>${tr(k)}</dt><dd>${tr(v)}</dd>`).join('')}</dl>`,
  ]
  return {
    title: tr('Field guide'),
    kicker: 'Neural Atlas',
    body: `<div class="segmented guide-tabs">${[tr('Token journey'), tr('Read the 3D view'), tr('Glossary')].map((name, i) => `<button data-tab="${i}" aria-pressed="${i === page}">${name}</button>`).join('')}</div>${cards[page]}`,
  }
}

export function settingsPanel({ scene }) {
  const keys = [
    [tr('Play or pause'), 'Space'],
    [tr('Step backward or forward'), '← →'],
    [tr('Move one layer'), 'Shift + ← →'],
    [tr('Replay from first prompt token'), 'Home'],
    [tr('Zoom in or out'), '+ −'],
    [tr('Explore layers after tabbing to the canvas'), '← →'],
    [tr('Open the highlighted layer'), 'Enter'],
    [tr('Show only this layer or restore neighbors'), 'O'],
    [tr('Reset camera'), 'R'],
    [tr('Hide or show the inspector'), 'I'],
    [tr('Toggle labels'), 'L'],
    [tr('Full screen'), 'F'],
    [tr('Field guide'), '?'],
    [tr('Close details or fold the layer back'), 'Esc'],
  ]
  return {
    title: tr('Display & shortcuts'),
    kicker: 'Neural Atlas',
    body: `<div class="switches">
      <button role="switch" data-toggle="labels" aria-checked="${scene.showLabels}"><span>${tr('3D labels')}<small>${tr('Show names and callouts')}</small></span><i></i></button>
      <button role="switch" data-toggle="reduce" aria-checked="${scene.reduce}"><span>${tr('Reduce motion')}<small>${tr('Freeze ambient flow and skip view animations')}</small></span><i></i></button>
      </div>
      <section class="sub-section"><h3>${tr('Keyboard shortcuts')}</h3><div class="shortcuts">${keys.map(([feature, key]) => `<div><span>${feature}</span><kbd>${key}</kbd></div>`).join('')}</div></section>
      <p class="fine">${tr('Hover or touch and hold for a quick explanation. Pinch or scroll on a sheet to open it. Drag to rotate. Shift-drag or right-drag to pan. {0}', scene.lowPower ? tr('The browser is using the Canvas fallback because WebGL2 is unavailable.') : tr('The 3D view uses Three.js and WebGL2.'))}</p>
      ${go('about', tr('About this recording'))}`,
  }
}
