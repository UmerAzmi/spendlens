(function () {
  try {
    var t = localStorage.getItem('spendlens_theme');
    var root = document.documentElement;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (t === 'light') {
      root.classList.remove('dark');
      if (meta) meta.setAttribute('content', '#f6f7f9');
    } else {
      root.classList.add('dark');
      if (meta) meta.setAttribute('content', '#0a0d14');
    }
  } catch (e) {}
})();
