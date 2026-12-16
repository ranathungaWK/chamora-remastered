// Pick the light or dark grade before first paint so there is no flash.
;(function () {
  try {
    var t = localStorage.getItem('chamora.theme')
    if (t !== 'light' && t !== 'dark') t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
    document.documentElement.dataset.theme = t
  } catch (e) {}
})()
