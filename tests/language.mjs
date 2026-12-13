import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

const browser = await chromium.launch({ args: ['--disable-webgl'] })
try {
  const page = await browser.newPage({ locale: 'zh-CN', reducedMotion: 'reduce', offline: true })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(6000)
  const file = pathToFileURL('index.html').href
  const text = selector => page.locator(selector).first().innerText()
  const click = selector => page.locator(selector).first().click()
  const toggle = () => click('#language')
  const close = () => click('[data-do=close]')
  await page.goto(file)
  const soundtrack = page.locator('#soundtrack')
  assert.ok(await soundtrack.evaluate(audio => audio.loop && audio.paused))
  assert.equal(await page.getAttribute('#music', 'aria-label'), '背景音乐')
  await click('#music')
  await page.waitForFunction(() => document.querySelector('#soundtrack').currentTime > 0)
  await click('[data-action=settings]')
  assert.equal(await page.getAttribute('#music-switch', 'aria-checked'), 'true')
  await page.locator('#volume').fill('42')
  await click('#music-switch')
  await page.locator('#music[aria-pressed=false]').waitFor()
  assert.ok(await soundtrack.evaluate(audio => audio.paused))
  await close()
  assert.equal(await text('.ins-head h2'), '词元检查器')
  assert.match(await text('.ins-bottom .plain-note'), /通俗解释/)
  assert.equal(await text('.chance:first-child b'), 'jumps')
  assert.equal(await text('.chance:first-child span'), '51.3%')
  await click('[data-popup=steps]')
  await click('[data-val=operation]')
  await click('[data-action=next]')
  await click('[data-view=layer]')
  const tables = page.locator('.annotation[data-part=ngram]')
  await tables.waitFor({ state: 'visible' })
  await click('#layer-alone')
  await tables.waitFor({ state: 'hidden' })
  await click('#layer-alone')
  await click('[data-action=nextLayer]')
  await click('#layer-alone')
  await tables.waitFor({ state: 'visible' })
  assert.match(await text('.labels [data-part=ple]'), /查表结果/)
  await click('#layer-alone')
  const position = await page.inputValue('#scrub')
  await toggle()
  assert.equal(await text('#unit-name'), 'Operation')
  assert.match(await text('#layer-name'), /Layer 02/)
  assert.equal(await page.inputValue('#scrub'), position)
  assert.match(await text('.labels'), /Router/)
  assert.match(await text('.layer-info .plain-note'), /In simple terms/)
  await toggle()
  assert.equal(await text('#unit-name'), '运算')
  assert.match(await text('#layer-name'), /第 02 层/)
  assert.match(await text('.labels'), /路由器/)
  assert.equal(await page.inputValue('#scrub'), position)
  await click('[data-action=flow]')
  assert.match(await text('#modal'), /加入局部上下文/)
  assert.ok((await page.locator('.flow-path p').count()) > 0)
  assert.equal(await page.locator('.flow-path p:not(:has(.plain-note))').count(), 0)
  await close()
  await click('[data-action=guide]')
  await click('[data-tab="2"]')
  assert.match(await text('.glossary'), /贪心解码/)
  assert.equal(await page.locator('.glossary dd:not(:has(.plain-note))').count(), 0)
  await close()
  await click('[data-view=scale]')
  await click('[data-size=full]')
  await toggle()
  assert.equal(await text('.map-top h2'), '55,964,573,296')
  assert.equal(await text('.scale-heading h1'), 'Parameter map')
  await page.reload()
  assert.equal(await text('.ins-head h2'), 'Token inspector')
  assert.equal(await page.getAttribute('#music', 'aria-label'), 'Background music')
  assert.ok(await soundtrack.evaluate(audio => audio.paused))
  await click('[data-action=settings]')
  assert.equal(await page.inputValue('#volume'), '42')
  await close()
  await page.goto(file + '?lang=zh')
  assert.equal(await text('.ins-head h2'), '词元检查器')
  for (const width of [320, 375, 420, 661, 760, 860, 981, 1024, 1366]) {
    await page.setViewportSize({ width, height: 800 })
    for (let i = 0; i < 2; i++) {
      await toggle()
      assert.ok(
        await page
          .locator('.navbar')
          .evaluate(
            n =>
              n.scrollWidth <= n.clientWidth + 1 &&
              n.querySelector('.brand').getBoundingClientRect().height < 45,
          ),
        'Header overflow at ' + width + 'px, ' + (await text('#language')),
      )
    }
  }
  assert.deepEqual(errors, [])
  console.log('Offline music, language switching, trace state, preferences and responsive headers passed')
} finally {
  await browser.close()
}
