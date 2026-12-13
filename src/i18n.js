import translations from './zh.json' with { type: 'json' }

const preference = 'qwen-atlas.language'
let zh = false

// Only authored explanations belong here. Recorded text is rendered separately.
export function plain(message) {
  return `<span class="plain-note"><span>${tr('In simple terms')}</span> ${tr(message)}</span>`
}

export function tr(message, ...values) {
  const pattern = zh ? (translations[message] ?? message) : message
  return values.length ? pattern.replace(/\{(\d+)\}/g, (_, index) => values[index]) : pattern
}

// Capture only the original page shell, before rendering any recorded or user-supplied text.
export function setupLanguage(refresh) {
  const bindings = []
  const app = document.querySelector('#app')
  const button = app.querySelector('#language')
  const walker = document.createTreeWalker(app, NodeFilter.SHOW_TEXT)
  function bind(node) {
    const original = node.nodeValue
    const message = original.trim()
    if (Object.hasOwn(translations, message))
      bindings.push(() => {
        node.nodeValue = original.replace(message, tr(message))
      })
  }
  bind(document.querySelector('title').firstChild)
  bind(document.querySelector('meta[name=description]').getAttributeNode('content'))
  while (walker.nextNode()) bind(walker.currentNode)
  for (const el of app.querySelectorAll('[aria-label], [title]')) {
    for (const attr of el.attributes) if (attr.name === 'title' || attr.name === 'aria-label') bind(attr)
  }
  const url = new URL(location.href)
  let language = url.searchParams.get('lang')
  if (language !== 'zh' && language !== 'en') {
    try {
      language = localStorage.getItem(preference)
    } catch {
      // Storage may be disabled for local files.
    }
  }
  zh = language ? language === 'zh' : /^zh\b/i.test(navigator.language)
  function render() {
    document.documentElement.lang = zh ? 'zh-CN' : 'en'
    button.textContent = zh ? 'EN' : '中文'
    button.lang = zh ? 'en' : 'zh-CN'
    button.title = zh ? 'Switch to English' : '切换到中文'
    button.setAttribute('aria-label', button.title)
    for (const update of bindings) update()
  }
  button.addEventListener('click', () => {
    zh = !zh
    render()
    refresh()
    const lang = zh ? 'zh' : 'en'
    if (url.searchParams.has('lang') && location.protocol !== 'file:') {
      url.searchParams.set('lang', lang)
      history.replaceState(null, '', url)
    }
    try {
      localStorage.setItem(preference, lang)
    } catch {
      // Switching languages still works for this session.
    }
  })
  render()
}
