import { tr } from './i18n.js'

export function setupMusic() {
  const audio = document.querySelector('#soundtrack')
  const button = document.querySelector('#music')
  const key = 'qwen-atlas.volume'
  let context, level
  let volume = 30
  try {
    const saved = localStorage.getItem(key)
    if (saved !== null && +saved >= 0 && +saved <= 100) volume = +saved
  } catch {
    // Local files can be opened with site storage disabled.
  }

  function reflect() {
    button.setAttribute('aria-pressed', !audio.paused)
    document.querySelector('#music-switch')?.setAttribute('aria-checked', !audio.paused)
  }

  async function toggle() {
    if (!audio.paused) return audio.pause()
    // Use a gain node so the slider also works on phones with fixed media volume.
    if (!context) {
      context = new AudioContext()
      level = context.createGain()
      level.gain.value = volume / 100
      context.createMediaElementSource(audio).connect(level).connect(context.destination)
    }
    try {
      await Promise.all([context.resume(), audio.play()])
    } catch (error) {
      if (error.name === 'AbortError') return
      audio.pause()
      document.querySelector('#announce').textContent = tr('Music playback failed')
      console.error(error)
    }
  }
  audio.addEventListener('play', reflect)
  audio.addEventListener('pause', reflect)
  button.addEventListener('click', toggle)
  window.addEventListener('pagehide', () => audio.pause())

  function mount(panel) {
    panel.querySelector('#music-switch').onclick = toggle
    const slider = panel.querySelector('#volume')
    const output = panel.querySelector('output')
    slider.value = volume
    output.value = volume + '%'
    slider.oninput = () => {
      volume = slider.valueAsNumber
      output.value = volume + '%'
      if (level) level.gain.setTargetAtTime(volume / 100, context.currentTime, 0.015)
    }
    slider.onchange = () => {
      try {
        localStorage.setItem(key, volume)
      } catch {
        // Keep the current page's volume even when storage is disabled.
      }
    }
    reflect()
  }

  return { mount }
}
