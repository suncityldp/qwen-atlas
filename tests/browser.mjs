// Exercise the final file:// document, including offline interaction.
import { chromium, webkit } from 'playwright'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { mkdir, readFile } from 'node:fs/promises'

const isWebkit = process.argv.includes('--webkit')
const fallback = process.argv.includes('--fallback')
const browser = isWebkit
  ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH, timeout: 15000 })
  : await chromium.launch({ args: [fallback ? '--disable-webgl' : '--enable-unsafe-swiftshader'] })
const errors = [],
  requests = []
const filename = pathToFileURL('index.html').href
await mkdir('artifacts', { recursive: true })
const context = await browser.newContext({
  locale: 'en-US',
  viewport: { width: 1366, height: 768 },
  reducedMotion: 'reduce',
  offline: true,
})
const page = await context.newPage()
page.setDefaultTimeout(5500)
page.on('pageerror', err => errors.push(err.message))
page.on('console', m => {
  if (m.type() === 'error') errors.push(m.text())
})
page.on('request', r => {
  if (!/^(file|data|blob):/.test(r.url())) requests.push(r.url())
})
const find = s => page.locator(s).first()
const click = async s => find(s).click()
const text = async s => (await find(s).innerText()).trim()
const action = name => click('[data-action="' + name + '"]:visible')
const dismiss = () => click('#modal [data-do=close]')
const popup = async (selector, value) => {
  await click(selector)
  await click('#popover button[data-val="' + value + '"]')
}
const select = (key, value) => find('#modal [data-select="' + key + '"]').selectOption(String(value))
const grab = async name => page.screenshot({ path: 'artifacts/' + name + '.png' })
const problems = []
async function checkLayout(label) {
  const result = await page.evaluate(() => {
    const overflow = []
    for (const s of [
      'html',
      'body',
      '#app',
      '.stage',
      '#explorer',
      '#inspector',
      '#player',
      '.navbar',
      '#parameters',
      '#modal[open] .dialog-body',
      '#popover:not([hidden])',
      '.scale-inner',
    ]) {
      const el = document.querySelector(s)
      if (!el?.clientWidth) continue
      if (el.scrollWidth > el.clientWidth + 2) overflow.push([s, 'width', el.clientWidth, el.scrollWidth])
      if (s === '#inspector' && el.scrollHeight > el.clientHeight + 3)
        overflow.push([s, 'height', el.clientHeight, el.scrollHeight])
    }
    return overflow
  })
  if (result.length) problems.push({ label, result })
}
try {
  console.log('Testing offline file in', browser.version())
  await page.goto(filename, { timeout: 22000 })
  await page.evaluate(() => document.fonts.ready)
  await find('#network[data-backend]').waitFor()
  assert.equal(await text('.focus-token'), 'fox')
  assert.equal(await text('.chance:first-child b'), 'jumps')
  assert.equal(await text('.chance:first-child span'), '51.3%')
  const backend = await find('#network').getAttribute('data-backend')
  console.log('Renderer', backend)
  if (!isWebkit) assert.equal(backend, fallback ? 'canvas2d' : 'webgl2')
  await checkLayout('initial')
  await action('grid')
  const miniGrid = () => find('.wave canvas').evaluate(c => c.toDataURL())
  const gridBefore = await miniGrid()
  await action('next')
  assert.notEqual(await miniGrid(), gridBefore)
  await action('grid')
  assert.equal(await text('.focus-token'), 'jumps')
  assert.equal(await text('#sentence .gen'), 'jumps')
  await action('back')
  await page.keyboard.press('ArrowRight')
  assert.equal(await text('.focus-token'), 'jumps')
  await action('restart')
  assert.equal(await text('.focus-token'), 'The')
  await popup('#unit', 'operation')
  await action('next')
  assert.equal(await text('#now-text'), 'L01 · Gated DeltaNet')
  await action('next')
  assert.match(await text('#now-text'), /Expert input/)
  await popup('#unit', 'layer')
  await action('next')
  assert.match(await text('#now-text'), /^L02/)
  await popup('#now', '7')
  assert.match(await text('#now-text'), /L04 · Sparse attention/)
  await popup('#unit', 'token')
  await popup('[data-popup=examples]', 'sky')
  assert.equal(await text('.focus-token'), 'because')
  await popup('#unit', 'word')
  await action('next')
  await action('next')
  assert.equal(await text('#sentence'), 'The sky is blue because of Rayleigh')
  await action('back')
  assert.equal(await text('#sentence'), 'The sky is blue because of')
  await action('format')
  assert.equal(await find('[data-action="format"]').getAttribute('aria-pressed'), 'false')
  await popup('#unit', 'token')
  await action('back')
  await popup('#speed', '8')
  await action('play')
  await page.waitForFunction(() => document.querySelector('.focus-token')?.innerText === 'scattering', null, {
    timeout: 16000,
  })
  await page.waitForFunction(() => document.querySelector('.play')?.getAttribute('aria-label') !== 'Pause')
  assert.equal(await page.locator('#sentence .gen').count(), 4)
  assert.equal(await text('#announce'), 'The sky is blue because of Rayleigh scattering')
  assert.equal(await find('.play').getAttribute('aria-label'), 'Replay')
  await action('format')
  assert.equal(await text('#sentence'), 'The sky is blue because of Rayleigh scattering')
  await action('format')
  await popup('[data-popup=examples]', 'fox')
  await action('vector')
  assert.equal(await text('#dialog-title'), 'Inside the token vector')
  await checkLayout('vector')
  await select('stage', 8)
  await select('token', 4)
  await find('#heat').focus()
  await page.keyboard.press('ArrowDown')
  assert.equal(await find('#dim').inputValue(), '64')
  await find('#dim').fill('2047')
  await find('#dim').press('Enter')
  await find('#dim').blur()
  assert.equal(await text('#coordinate'), '2047')
  const download = page.waitForEvent('download')
  await click('[data-do=csv]')
  const file = await download
  const rows = (await readFile(await file.path(), 'utf8')).trim().split('\n')
  assert.equal(rows.length, 2049)
  assert.equal(rows[0], 'dimension,value')
  await dismiss()
  await action('probs')
  const prob = await text('.score-row.best b')
  await click('[data-temp="3"]')
  assert.notEqual(await text('.score-row.best b'), prob)
  await click('[data-open=math]')
  await checkLayout('multiply')
  assert.match(await text('#expression'), /Index/)
  await click('[data-do=largest]')
  await click('[data-do=animate-sum]')
  await page.waitForFunction(() => +document.querySelector('#sum-scrub').value > 15)
  await click('[data-do=animate-sum]')
  assert.equal(await text('[data-do=animate-sum]'), 'Resume')
  await find('#sum-scrub').press('End')
  assert.match(await text('#running-value'), /2,048 \/ 2,048/)
  for (const mode of ['router', 'shared', 'query', 'output']) {
    await select('product', mode)
    await checkLayout('running sum ' + mode)
    assert.match(await text('#running-value'), /Σ/)
  }
  await click('[data-do=back]')
  await page.keyboard.press('Escape')
  assert.ok(!(await find('#modal').isVisible()))
  await click('[data-part=embed]')
  assert.equal(await text('#dialog-title'), 'Token embedding')
  await select('matrix', 'self_attn.q_proj')
  assert.equal(await text('#dialog-title'), 'Query and output gate')
  await select('layer', 1)
  await select('matrix', 'linear_attn.norm')
  assert.equal(await text('#dialog-title'), 'Readout normalization')
  await dismiss()
  console.log('Playback, heatmaps, CSV and logit probes passed')
  await click('[data-view=layer]')
  await action('nextLayer')
  await checkLayout('layer 2')
  await action('flow')
  await checkLayout('matrix flow')
  assert.equal(await page.locator('[data-matrix^="ple.ple_embedding"]').count(), 16)
  await click('[data-matrix="ple.ple_embedding.ngram_embedding.11"]')
  assert.equal(await text('#dialog-title'), 'Trigram table 04')
  await click('[data-do=back]')
  await click('[data-follow="3"]')
  await click('[data-matrix="linear_attn.dt_bias"]')
  assert.equal(await text('#dialog-title'), 'Decay bias')
  assert.equal(await text('.sample-copy h3'), 'All 32 values')
  await click('[data-do=back]')
  await select('layer', 40)
  await click('[data-matrix="lm_head"]')
  assert.equal(await text('.matrix-stats .stat:last-child strong'), '1.02 GB')
  await select('layer', 2)
  await dismiss()
  await action('ple')
  assert.equal(await page.locator('.gram-tables .readout').count(), 16)
  await click('[data-open=ngramVector]')
  assert.ok(await find('#heat').isVisible())
  await dismiss()
  await action('attention')
  assert.equal(await page.locator('.gate-chart button').count(), 32)
  await click('[data-head="11"]')
  await select('layer', 4)
  assert.equal(await page.locator('.head-row').count(), 16)
  await click('[data-head="3"]')
  await click('[data-replace=experts]')
  assert.equal(await page.locator('.route-grid > *').count(), 256)
  assert.equal(await page.locator('.route-grid button').count(), 8)
  await click('.ranks [data-rank="8"]')
  await click('[data-coordinate="5"]')
  await click('[data-replace=residual]')
  await click('[data-stream="3"]')
  assert.match(await text('.dialog-body h3'), /Stream 4/)
  await dismiss()
  await action('matrices')
  await checkLayout('matrices')
  await select('matrix', 'mlp.gate')
  assert.equal(await text('#dialog-title'), 'Expert router')
  await click('[data-product="router"]')
  assert.match(await text('.equation'), /Expert #0/)
  await click('[data-do=back]')
  await dismiss()
  await click('[data-view=scale]')
  assert.equal(await page.locator('.layer-tile').count(), 40)
  assert.equal(await text('.map-top h2'), '35,016,578,176')
  await click('[data-size=full]')
  assert.equal(await text('.map-top h2'), '55,964,573,296')
  await click('[data-bits="4"]')
  assert.equal(await text('.storage h2'), '27.98 GB')
  await click('[data-highlight]')
  await find('#scale-token').selectOption('3')
  await click('.groups [data-category=ple]')
  await click('[data-more]')
  assert.match(await text('#dialog-title'), /Bigram/)
  await dismiss()
  await click('[data-level="32"]')
  assert.match(await text('#layer-name'), /32 · Sparse/)
  await click('[data-view=model]')
  await action('panel')
  assert.ok(!(await find('#inspector').isVisible()))
  await action('panel')
  await action('guide')
  await click('[data-tab="2"]')
  assert.equal(await page.locator('.glossary dt').count(), 12)
  await dismiss()
  await action('settings')
  await click('[data-toggle=labels]')
  await dismiss()
  assert.ok(!(await find('.labels').isVisible()))
  await page.keyboard.press('l')
  assert.ok(await find('.labels').isVisible())
  await action('about')
  assert.equal(await page.locator('.source-links a').count(), 5)
  await dismiss()
  console.log('Layer, parameter and guide interactions passed')
  await find('#scrub').evaluate(el => {
    el.value = 410
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
  assert.equal(await text('.focus-token'), 'over')
  await page.keyboard.press('End')
  assert.equal(await text('#announce'), 'The quick brown fox jumps over the lazy dog.')
  await page.keyboard.press('Home')
  await action('plus')
  await action('minus')
  await action('resetView')
  const rect = await find('#network').boundingBox()
  const cx = rect.x + rect.width * 0.5,
    cy = rect.y + rect.height * 0.5
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx + 83, cy + 30, { steps: 6 })
  await page.mouse.up()
  await action('resetView')
  await page.waitForTimeout(180)
  await page.mouse.click(cx, cy)
  assert.ok(await find('#layer-title').isVisible())
  await click('[data-view=model]')
  for (const [width, height] of [
    [1920, 1080],
    [1440, 900],
    [1280, 720],
    [1024, 768],
    [900, 700],
    [810, 1080],
    [667, 375],
    [390, 844],
    [320, 620],
  ]) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(100)
    await checkLayout('model ' + width)
    await click('[data-view=layer]')
    await checkLayout('layer ' + width)
    await click('[data-view=model]')
  }
  await page.setViewportSize({ width: 390, height: 844 })
  for (const view of ['model', 'layer', 'scale']) {
    await click('[data-view=' + view + ']')
    await checkLayout('mobile ' + view)
    for (const name of {
      model: ['guide', 'about', 'probs', 'vector', 'settings'],
      layer: ['flow', 'experts', 'matrices', 'attention'],
      scale: [],
    }[view]) {
      await action(name)
      await checkLayout('mobile ' + name)
      if (name === 'probs') {
        await click('[data-open=math]')
        await checkLayout('mobile running sum')
      }
      await dismiss()
    }
  }
  console.log('Layout issues', JSON.stringify(problems))
  assert.deepEqual(errors, [])
  assert.deepEqual(requests, [])
  assert.deepEqual(problems, [])
  console.log('All offline browser checks passed')
} catch (err) {
  console.error('Errors', errors, 'Layout issues', JSON.stringify(problems))
  await grab('failed-test').catch(() => {})
  throw err
} finally {
  await browser.close()
}
