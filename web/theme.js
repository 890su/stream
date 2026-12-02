// The colour theme (owner, 2026-12-02: «тёмная тема также нужна»): follows the system by default, or is fixed to light or
// dark in «Настройки». A classic script in the head, so the page is painted in the right theme at once; the choice
// sits in localStorage and is set on <html data-theme>. The CSS (styles.css) reads it; settings.js draws the choice.
(function () {
  var KEY = 'stream.theme';
  var COLORS = { light: '#fbfaf8', dark: '#1a1a18' };
  function read() { try { var v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : 'auto'; } catch (e) { return 'auto'; } }
  function apply(mode) {
    var root = document.documentElement;
    if (mode === 'auto') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', mode);
    var bars = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < bars.length; i += 1) {
      var own = bars[i].getAttribute('media') || '';
      bars[i].setAttribute('content', mode === 'auto' ? (own.indexOf('dark') >= 0 ? COLORS.dark : COLORS.light) : COLORS[mode]);
    }
  }
  apply(read());
  window.streamTheme = {
    get: read,
    set: function (mode) {
      try { if (mode === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, mode); } catch (e) { /* storage may be blocked */ }
      apply(mode);
    },
  };
})();
