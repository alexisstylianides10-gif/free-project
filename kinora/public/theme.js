// Runs before first paint so the page never flashes the wrong theme.
(function () {
  var saved = null
  try { saved = localStorage.getItem('kinora-theme') } catch (e) {}
  var dark = saved === 'dark' || (saved !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.querySelector('meta[name=theme-color]').content = dark ? '#0E1622' : '#F7F8FA'
})()
