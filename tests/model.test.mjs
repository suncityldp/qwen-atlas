import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  examples,
  readPass,
  model,
  stats,
  count,
  decodeHalf,
  unpack,
  position,
  playbackTick,
  advance,
  A,
  M,
  STAGES,
  FINAL,
  maxTick,
  sparse,
  vectorFor,
  N,
  D,
  K,
  E,
  sum,
  expertSamples,
  matrixCrop,
  shapes,
  bytes,
} from '../src/model.js'
import { temperatureChoices } from '../src/probes.js'
import { describe } from '../src/matrices.js'
import { flowSections } from '../src/flow.js'
import { measureRow } from '../src/math.js'
import { makeNetwork, surfaceData } from '../src/network.js'

const raw = key => readFileSync(new URL('../data/' + key + '.bin', import.meta.url))
const near = (n, target, epsilon) =>
  assert.ok(Math.abs(n - target) <= epsilon, `${n} ≉ ${target} ±${epsilon}`)
test('checkpoint inventory reconciles the Qwen4 model, expert banks and extra modules', () => {
  assert.equal(model.num_hidden_layers, 40)
  assert.equal(model.hidden_size, 2048)
  assert.deepEqual(model.ple_layer_ids, [2])
  assert.equal(model.num_experts, 256)
  assert.equal(model.num_experts_per_tok, 8)
  assert.equal(model.max_position_embeddings, 1048576)
  assert.equal(stats.linearLayers, 30)
  assert.equal(stats.expert, 3145728)
  assert.equal(stats.routedUsed, 1006632960)
  assert.equal(stats.core, 35016578176)
  assert.equal(stats.total, 55964573296)
  assert.equal(stats.vision, 446571248)
  assert.equal(stats.ple, 20501423872)
  assert.equal(stats.tables, 20480395008)
  assert.equal(stats.routedUsed / stats.routed, 1 / 32)
  const fromHeaderShapes =
    count('bookends') + N * count('common') + 30 * count('delta') + 10 * count('sparse')
  assert.equal(fromHeaderShapes, stats.core)
  for (let l = 1; l <= N; l++) assert.equal(sparse(l), l % 4 === 0)
})

test('IEEE half values preserve signs, subnormals and exceptional numbers', () => {
  const data = new Uint16Array([0, 0x8000, 1, 0x3c00, 0xc000, 0x7bff, 0x7c00, 0xfc00, 0x7e00])
  const actual = decodeHalf(new Uint8Array(data.buffer))
  assert.deepEqual([...actual], [0, -0, 2 ** -24, 1, -2, 65504, Infinity, -Infinity, NaN])
})

const texts = {
  fox: 'The quick brown fox jumps over the lazy dog.',
  sky: 'The sky is blue because of Rayleigh scattering',
  france: 'The capital of France is Paris, and the capital of England is London.',
  network:
    'A neural network is a computational model inspired by the structure and function of the human brain',
}
for (const [name, ex] of Object.entries(examples)) {
  test(name + ' · every token, output row, attention head and expert mix', () => {
    assert.equal(ex.steps.map(s => s.text).join(''), texts[name])
    assert.equal(
      ex.steps
        .slice(0, ex.count)
        .map(s => s.text)
        .join(''),
      ex.prompt,
    )
    const data = decodeHalf(raw(name))
    assert.ok(data.every(Number.isFinite))
    const rows = new Map()
    for (let i = 0; i < ex.steps.length; i++) {
      const pass = readPass(name, i, data)
      assert.equal(pass.layers.length, N)
      assert.equal(pass.choices.length, 10)
      assert.equal(pass.rows.length, 16)
      for (let h = 0; h < 16; h++) {
        const size = shapes.ple['ple.ple_embedding.ngram_embedding.' + h][0]
        assert.ok(pass.rows[h] >= 0 && pass.rows[h] < size)
      }
      if (rows.has(pass.id)) assert.deepEqual(rows.get(pass.id), pass.embed)
      rows.set(pass.id, pass.embed)
      for (let stage = 0; stage < STAGES; stage++) assert.equal(vectorFor(pass, stage).length, D)
      if (i >= ex.count - 1 && i < ex.steps.length - 1) {
        assert.equal(pass.choices[0][0], ex.steps[i + 1].id)
        assert.equal(pass.choices[0][1], ex.steps[i + 1].text)
      }
      for (const [j, choice] of pass.choices.entries()) {
        assert.ok(choice[2] > 0 && choice[2] <= 1)
        if (j) assert.ok(choice[3] <= pass.choices[j - 1][3])
        near(temperatureChoices(pass, 1)[j][2], choice[2], 2e-6)
      }
      for (let t = 0; t < 4; t++) {
        const a = temperatureChoices(pass, t)
        assert.ok(sum(a.map(c => c[2])) <= 1.000001)
        if (t) assert.ok(a[0][2] <= temperatureChoices(pass, t - 1)[0][2])
      }
      const dot = pass.output.reduce((v, x, k) => v + x * pass.winningRow[k], 0)
      near(dot, pass.choices[0][3], 0.025)
      pass.layers.forEach((l, layer) => {
        assert.equal(l.ids.length, K)
        assert.equal(new Set(l.ids).size, K)
        assert.ok(l.ids.every(x => Number.isInteger(x) && x >= 0 && x < E))
        assert.ok(l.shared >= 0 && l.shared <= 1)
        assert.ok(l.injectA.every(x => x >= 0 && x <= 2))
        assert.ok(l.injectM.every(x => x >= 0 && x <= 2))
        const low = Math.min(...l.ids.map(id => l.router[id]))
        assert.equal(l.router.filter(x => x > low).length <= 7, true)
        near(sum(l.scores), 1, 0.001)
        let rebuilt = l.shared * expertSamples(l, K).down[0]
        for (let r = 0; r < K; r++) {
          if (r > 0) assert.ok(l.scores[r] <= l.scores[r - 1])
          rebuilt += l.scores[r] * expertSamples(l, r).down[0]
        }
        near(rebuilt, l.moeUpdate, 0.002 + Math.abs(rebuilt) * 0.001)
        if (layer !== 0 && layer < N - 1) {
          const next = pass.layers[layer + 1]
          for (let j = 0; j < 4; j++) {
            const final = l.initial[j] + l.attnUpdate * l.injectA[j] + l.moeUpdate * l.injectM[j]
            near(final, next.initial[j], 0.005 + 0.003 * (Math.abs(final) + Math.abs(l.initial[j])))
          }
        }
        assert.ok(l.memory.every(x => x >= 0 && x <= 1))
        if (sparse(layer + 1)) {
          const n = i + 1
          assert.equal(l.memory.length, 16 * n)
          for (let h = 0; h < 16; h++) near(sum(l.memory.subarray(n * h, n * (h + 1))), 1, 0.001)
        } else assert.equal(l.memory.length, 64)
      })
    }
  })
}
test('every projection has a description and matrix crop in every layer', () => {
  const data = decodeHalf(raw('crops'))
  assert.ok(data.every(Number.isFinite))
  for (let l = 1; l <= N; l++) {
    const merged = {
      ...shapes.common,
      ...shapes.bookends,
      ...(sparse(l) ? shapes.sparse : shapes.delta),
      ...(l === 2 ? shapes.ple : {}),
    }
    for (const [key, dims] of Object.entries(merged)) {
      const [name, caption, summary] = describe(key)
      assert.ok(name && !name.includes('undefined') && caption && summary, key)
      const crop = matrixCrop(key, l, data)
      assert.ok(crop && crop.values.length === crop.rows * crop.cols, key)
      assert.ok(crop.values.length <= 256)
      if (dims.length === 1) assert.equal(crop.values.length, Math.min(256, dims[0]))
    }
  }
  assert.notDeepEqual(matrixCrop('mlp.gate', 5, data).values, matrixCrop('mlp.gate', 20, data).values)
})
test('replay all 120 retained layer rows against every recorded token', () => {
  const crops = decodeHalf(raw('crops'))
  for (const [name, example] of Object.entries(examples)) {
    const data = decodeHalf(raw(name))
    for (let i = 0; i < example.steps.length; i++) {
      const pass = readPass(name, i, data)
      for (let l = 1; l <= N; l++) {
        const info = pass.layers[l - 1]
        const router = measureRow(pass, l, 'router', crops)
        const shared = measureRow(pass, l, 'shared', crops)
        const query = measureRow(pass, l, 'query', crops)
        for (const result of [router, shared, query]) {
          assert.equal(result.row.length, D)
          near(result.sums[0], result.input[0] * result.row[0], 0)
          assert.equal(result.sums.at(-1), result.total)
          near(result.positive + result.negative, result.total, 1e-8)
        }
        near(router.total, info.router[0], 0.007)
        near(1 / (1 + Math.exp(-shared.total)), info.shared, 0.0005)
        assert.equal(query.input, info.attention)
      }
      const out = measureRow(pass, N, 'output', crops)
      near(out.total, pass.choices[0][3], 0.025)
    }
  }
})
test('matrix flow visits every recorded text tensor exactly once across 40 layers', () => {
  const pass = readPass('fox', 3, decodeHalf(raw('fox')))
  const all = []
  for (let l = 1; l <= N; l++) {
    const expected = {
      ...shapes.common,
      ...(sparse(l) ? shapes.sparse : shapes.delta),
      ...(l === 2 ? shapes.ple : {}),
    }
    const keys = flowSections(l, pass).flatMap(s =>
      s.parts.filter(Array.isArray).flatMap(row => row.map(([key]) => key)),
    )
    all.push(...keys.filter(key => key in shapes.bookends))
    assert.deepEqual(keys.filter(key => !(key in shapes.bookends)).sort(), Object.keys(expected).sort())
  }
  assert.deepEqual(all.sort(), Object.keys(shapes.bookends).sort())
  assert.equal(bytes(1017118720), '1.02 GB')
  assert.equal(bytes(2 ** 20), '1.05 MB')
  assert.equal(bytes(1024), '1.02 kB')
  assert.equal(bytes(512), '512 B')
})

test('forward/back stepping visits all 82 operations and wraps across tokens', () => {
  const ex = examples.fox
  assert.equal(STAGES, 82)
  assert.equal(advance(0, ex, 'token', -1), 0)
  assert.equal(advance(maxTick(ex), ex, 'operation', 1), maxTick(ex))
  for (let i = 0; i < ex.steps.length; i++) {
    const start = i * STAGES
    assert.equal(position(start, ex).kind, 'embed')
    for (let l = 1; l <= N; l++) {
      assert.equal(position(start + A(l), ex).layer, l)
      assert.equal(position(start + A(l), ex).kind, 'attention')
      assert.equal(position(start + M(l), ex).kind, 'moe')
      assert.equal(advance(start + A(l), ex, 'operation', 1), start + M(l))
      assert.equal(advance(start + M(l), ex, 'layer', 1), start + A(l + 1))
      assert.equal(advance(start + A(l), ex, 'layer', -1), start + (l === 1 ? 0 : A(l - 1)))
    }
    assert.equal(position(start + FINAL, ex).kind, 'output')
    if (i < ex.steps.length - 1) {
      assert.equal(advance(start, ex, 'token', 1), start + STAGES)
      assert.equal(advance(start + FINAL, ex, 'layer', 1), start + STAGES)
      assert.equal(advance(start + STAGES, ex, 'layer', -1), start + FINAL)
    }
  }
})
test('word steps combine subwords and punctuation and respect prompt boundaries', () => {
  const sky = examples.sky
  assert.equal(advance(5 * STAGES, sky, 'word', 1), 7 * STAGES)
  assert.equal(advance(7 * STAGES, sky, 'word', -1), 5 * STAGES)
  assert.equal(advance(7 * STAGES, sky, 'word', 1), 8 * STAGES)
  assert.equal(advance(7 * STAGES, examples.fox, 'word', 1), 9 * STAGES)
  assert.equal(advance(9 * STAGES, examples.fox, 'word', 1), maxTick(examples.fox))
  assert.equal(advance(8 * STAGES, examples.fox, 'word', -1), 7 * STAGES)
  assert.equal(advance(0, sky, 'word', -1), 0)
})
test('overview looks up 16 recorded rows in parallel and routes them into layer 2', () => {
  const graph = makeNetwork('model')
  const tables = graph.plates.filter(p => p.table != null)
  assert.equal(tables.length, 16)
  const data = decodeHalf(raw('fox'))
  for (const index of [0, 3, 4]) {
    const pass = readPass('fox', index, data)
    const combined = tables.flatMap(p => Array.from(surfaceData(p, pass, 1)))
    assert.deepEqual(combined, Array.from(pass.ple))
  }
  for (const table of tables) {
    const input = graph.cables.find(c => c.target === table)
    const output = graph.cables.find(c => c.source === table)
    assert.equal(input.source.id, 'token')
    assert.equal(output.target.layer, 2)
    assert.ok(input.lookup[1] < output.lookup[0] && output.lookup[1] <= 1)
  }
  near(playbackTick(0, 1.5, true), A(2), 1e-9)
  near(playbackTick(0, 4.6, true), STAGES, 1e-9)
  near(playbackTick(playbackTick(0, 4.5, true), 0.2, true), STAGES + 0.2, 1e-9)
  near(playbackTick(0, 2.3, false), STAGES / 2, 1e-9)
})
test('the overview is connected and has 40 distinct decoder sheets', () => {
  const model = makeNetwork('model')
  assert.equal(model.plates.filter(p => p.layer).length, N)
  assert.equal(model.plates.filter(p => p.dense).length, 10)
  assert.ok(model.plates.every(p => p.rows * p.cols === (p.table == null ? D : 128)))
  for (const mode of [model, makeNetwork('layer', 1), makeNetwork('layer', 2), makeNetwork('layer', 4)]) {
    for (const c of mode.cables)
      assert.ok([...c.a, ...c.b, ...c.c, ...c.d, c.alpha, c.t0, c.t1].every(Number.isFinite))
    if (mode !== model) {
      assert.equal(mode.plates.filter(p => p.expert != null).length, 27)
      assert.ok(mode.plates.find(p => p.id === 'router'))
    }
  }
})
test('all embedded data round-trips with no network dependency', () => {
  const html = readFileSync('index.html', 'utf8')
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+rel="stylesheet"/i)
  for (const id of ['crops', ...Object.keys(examples)]) {
    const start = 'id="bin-' + id + '">'
    const idx = html.indexOf(start) + start.length
    const bytes = Buffer.from(html.slice(idx, html.indexOf('</script>', idx)), 'base64')
    assert.deepEqual(unpack(bytes), decodeHalf(raw(id)))
  }
})
