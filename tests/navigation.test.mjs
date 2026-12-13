import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { count, decodeHalf, examples, readPass, pct, clean, stats, N, sparse, sum } from '../src/model.js'
import { makeNetwork } from '../src/network.js'
import { arrange, fitScale, pickSheet, prepare } from '../src/unfold.js'
import { explain } from '../src/spatial-labels.js'

const full = () => prepare(makeNetwork('model'))
const inside = n => prepare(makeNetwork('layer', n))
const epsilon = 1e-8
const near = (actual, wanted) =>
  assert.ok(Math.abs(actual - wanted) < epsilon, `${actual} differs from ${wanted}`)
const closeXYZ = (a, b) => a.forEach((v, k) => near(v, b[k]))

test('unfolding starts exactly on the selected face, with unchanged model connections', () => {
  const model = full()
  for (const n of [1, 2, 13, 20, 39, 40]) {
    const detail = inside(n)
    arrange(model, detail, n, 0, 0)
    const sheet = model.byId.get('layer-' + n)
    assert.equal(detail.visible, false)
    for (const p of model.nodes) for (const k of ['x', 'y', 'z', 'h', 'w', 'd']) near(p.pose[k], p[k])
    for (const id of ['mix', 'collect']) {
      const contact = detail.byId.get(id).pose
      for (const k of ['x', 'y', 'z', 'h', 'w', 'd']) near(contact[k], sheet[k])
    }
    for (const cable of model.cables) {
      for (const k of ['a', 'b', 'c', 'd']) closeXYZ(cable.pose[k], cable[k])
      near(cable.pose.gain, 1)
    }
    for (const dot of model.dots) closeXYZ(dot.pose.p, dot.p)
  }
})

test('all moving cables stay on their faces, including the two ends of the unfolding layer', () => {
  const model = full()
  function check(point, pose) {
    if (
      !point.every(Number.isFinite) ||
      Math.abs(point[0] - pose.x) > pose.w * 0.501 ||
      Math.abs(point[1] - pose.y) > pose.h * 0.501 ||
      Math.abs(point[2] - pose.z) > pose.d * 0.501
    ) {
      assert.fail('Detached wire at ' + JSON.stringify({ point, pose }))
    }
  }
  for (const n of [1, 2, 4, 17, 40]) {
    const detail = inside(n)
    const entrance = detail.byId.get('mix').pose,
      exit = detail.byId.get('collect').pose
    const origin = model.byId.get('layer-' + n)
    let width = 0
    for (const open of [0, 0.01, 0.055, 0.14, 0.35, 0.5, 0.73, 0.99, 1]) {
      arrange(model, detail, n, open, 0)
      assert.equal(origin.exit, exit)
      assert.ok(exit.x - entrance.x >= width)
      width = exit.x - entrance.x
      for (const graph of [model, detail])
        for (const c of graph.cables) {
          const { a, b, c: control, d, gain } = c.pose
          check(a, c.source === origin ? exit : c.source.pose)
          if (c.source.table != null && n === 2) {
            const port = detail.byId.get('ple').pose
            near(d[0], entrance.x + (port.x - entrance.x) * open)
            near(d[1], (entrance.y - entrance.h / 2) * (1 - open) + (port.y - port.h / 2) * open)
          } else check(d, c.target === origin ? entrance : c.target.pose)
          if (!b.every(Number.isFinite) || !control.every(Number.isFinite) || !Number.isFinite(gain))
            assert.fail('Invalid curve control point')
        }
    }
    assert.ok(width > 12)
    for (const open of [0.97, 0.61, 0.23, 0.07, 0.001, 0]) {
      arrange(model, detail, n, open, 0)
      assert.ok(exit.x - entrance.x < width)
      width = exit.x - entrance.x
    }
    near(width, 0)
  }
})

test('the other 39 layers remain visible and ordered at every focus, then return after isolation', () => {
  const model = full()
  const types = [inside(1), inside(2), inside(4)]
  for (let n = 1; n <= N; n++) {
    const detail = types[n === 2 ? 1 : sparse(n) ? 2 : 0]
    const plan = arrange(model, detail, n, 1, 0)
    assert.equal(plan.before, n - 1)
    assert.equal(plan.after, N - n)
    assert.equal(model.plates.filter(p => p.layer && p.pose.opacity > 0).length, N - 1)
    assert.equal(model.byId.get('layer-' + n).pose.opacity, 0)
    assert.ok(detail.visible && model.visible)
    const paths = [model.byId.get('embed').pose.x]
    for (const p of model.plates.filter(p => p.layer)) {
      if (p.layer === n) paths.push(detail.byId.get('mix').pose.x, detail.byId.get('collect').pose.x)
      else paths.push(p.pose.x)
    }
    paths.push(model.byId.get('output').pose.x)
    assert.ok(paths.every((x, i) => i === 0 || x > paths[i - 1]))
    arrange(model, detail, n, 1, 1)
    assert.equal(model.visible, n === 2)
    assert.ok(detail.visible)
    for (const p of model.nodes) assert.equal(p.pose.opacity, n === 2 && p.table != null ? 1 : 0)
    for (const c of model.cables) assert.equal(c.pose.gain, n === 2 && c.source.table != null ? 1 : 0)
    assert.ok(model.dots.every(d => d.pose.gain === 0))
    arrange(model, detail, n, 1, 0)
    assert.ok(model.visible && detail.visible)
    assert.equal(model.plates.filter(p => p.layer && p.pose.opacity > 0).length, 39)
  }
})

test('overlapping layers have distinct pick targets and fit at phone, laptop and desktop sizes', () => {
  const model = full()
  for (const [w, h] of [
    [320, 217],
    [390, 272],
    [650, 432],
    [1084, 510],
    [1472, 628],
  ]) {
    for (const n of [0, 1, 2, 20, 30, 40]) {
      const open = n ? 1 : 0
      const detail = n ? inside(n) : null
      arrange(model, detail, n || 1, open, 0)
      const yaw = n ? 0.52 : 0.5,
        pitch = n ? 0.19 : 0.265
      const scale = fitScale(w, h, open, 0)
      const screen = (x, y, z) => ({
        x: w / 2 + scale * (x * Math.cos(yaw) - z * Math.sin(yaw)),
        y: h / 2 + scale * (Math.sin(pitch) * (x * Math.sin(yaw) + z * Math.cos(yaw)) - y * Math.cos(pitch)),
      })
      for (const p of [...model.nodes, ...(detail?.nodes ?? [])]) {
        const { x, y, z, h: height, d, opacity } = p.pose
        if (!opacity) continue
        for (const sy of [-1, 1])
          for (const sz of [-1, 1]) {
            const point = screen(x, y + (sy * height) / 2, z + (sz * d) / 2)
            assert.ok(
              point.x >= 0 && point.x <= w && point.y >= 0 && point.y <= h,
              `${p.id} at layer ${n} in ${w}×${h}`,
            )
          }
        if (p.layer) {
          const pt = screen(x, y, z)
          assert.equal(pickSheet(model.plates, screen, pt.x, pt.y), p.id)
        }
      }
    }
  }
})

test('layer callouts reconcile every weight count and give measurements for the current token', () => {
  const ex = examples.fox
  const data = decodeHalf(readFileSync(new URL('../data/fox.bin', import.meta.url)))
  for (const i of [0, 3, 6, 9]) {
    const pass = readPass('fox', i, data)
    let total = 0
    for (let n = 1; n <= N; n++) {
      const info = pass.layers[n - 1]
      const card = explain('layer-' + n, pass, n, ex)
      assert.ok(card.stat.includes('#' + info.ids[0]))
      assert.ok(card.stat.includes(pct(info.scores[0])))
      assert.ok(card.body.length < 210)
      assert.ok(!/undefined|NaN/.test(JSON.stringify(card)))
      total += card.weights
      if (n === 2) assert.ok(card.weights > 20e9)
      if (i > 0 && sparse(n) && n < N) {
        const head = info.memory.slice(0, i + 1)
        const best = head.indexOf(Math.max(...head))
        assert.ok(card.body.includes(clean(ex.steps[best].text)))
        assert.ok(card.body.includes(pct(head[best])))
      } else if (i > 0 && !sparse(n) && n > 2) {
        assert.ok(card.body.includes(pct(sum(info.memory.slice(0, 32)) / 32)))
      }
    }
    assert.equal(total + count('bookends'), stats.core + stats.ple)
    for (const n of [1, 2, 4, 40])
      for (const node of makeNetwork('layer', n).nodes) {
        const card = explain(node.id, pass, n, ex)
        assert.ok(card.title && card.body && card.stat, node.id)
      }
  }
})
