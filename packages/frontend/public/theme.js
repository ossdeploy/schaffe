// Apply the persisted theme before React mounts to avoid a flash.
try {
  var t = localStorage.getItem('schaffe.theme');
  if (!t) t = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = t;
} catch (e) {}
