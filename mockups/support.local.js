// Local preview only. The canvas supplies its own support.js; this file is never published.
(function () {
  var s = document.createElement('style');
  s.textContent = 'html,body{margin:0}x-dc{display:block}helmet{display:none}';
  document.head.appendChild(s);
  function measure() {
    var root = document.querySelector('x-dc');
    var el = root && root.querySelector(':scope > :not(helmet)');
    var h = Math.max(document.documentElement.scrollHeight, el ? Math.ceil(el.getBoundingClientRect().height) : 0);
    var w = el ? Math.ceil(el.scrollWidth) : 0;
    document.documentElement.setAttribute('data-h', String(h));
    document.documentElement.setAttribute('data-sw', String(Math.max(w, document.documentElement.scrollWidth)));
  }
  window.addEventListener('load', function () {
    var ready = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    ready.then(function () { measure(); setTimeout(measure, 60); });
  });
})();
