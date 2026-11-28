/* SharkX form snippet. Hand-written, not a recording of a live site.
   Binds every form on the page. The form's own id is not used.
   Posts the form as JSON and does not cancel the site's own submit.
   Runs immediately and again on DOMContentLoaded, and watches for forms added later. */
(() => {
  var script = document.currentScript;
  if (!script || !script.src) return;
  var key = script.getAttribute('data-key');
  if (!key) return;
  var origin = new URL(script.src).origin;
  var fields = [
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_term',
    'utm_content',
    'gclid',
    'fbclid',
  ];
  var started = false;

  function bind(form) {
    var hp;
    if (!form || form.nodeName !== 'FORM') return;
    if (form.getAttribute('data-sharkx-bound') === '1') return;
    form.setAttribute('data-sharkx-bound', '1');
    if (!form.querySelector('[name="company_website"]')) {
      hp = document.createElement('input');
      hp.type = 'text';
      hp.name = 'company_website';
      hp.tabIndex = -1;
      hp.autocomplete = 'off';
      hp.setAttribute('aria-hidden', 'true');
      hp.style.position = 'absolute';
      hp.style.left = '-9999px';
      form.appendChild(hp);
    }
    form.addEventListener('submit', () => {
      var data = {};
      var fd = new FormData(form);
      fd.forEach((value, name) => {
        if (typeof value === 'string') data[name] = value;
      });
      var params = new URLSearchParams(location.search);
      fields.forEach((name) => {
        var value = params.get(name);
        if (value) data[name] = value;
      });
      var body = JSON.stringify(data);
      var url = origin + '/api/forms/' + encodeURIComponent(key);
      if (navigator.sendBeacon) {
        navigator.sendBeacon(url, new Blob([body], { type: 'text/plain' }));
        return;
      }
      fetch(url, {
        method: 'POST',
        mode: 'cors',
        credentials: 'omit',
        headers: { 'content-type': 'text/plain' },
        body: body,
        keepalive: true,
      }).catch(() => {});
    });
  }

  function scan(root) {
    var list;
    var i;
    if (!root || !root.querySelectorAll) return;
    if (root.nodeName === 'FORM') bind(root);
    list = root.querySelectorAll('form');
    for (i = 0; i < list.length; i++) bind(list[i]);
  }

  function watch() {
    if (typeof MutationObserver !== 'function' || !document.documentElement) return;
    var observer = new MutationObserver((records) => {
      var i;
      var j;
      var k;
      var nodes;
      var node;
      var nested;
      for (i = 0; i < records.length; i++) {
        nodes = records[i].addedNodes;
        for (j = 0; j < nodes.length; j++) {
          node = nodes[j];
          if (!node || node.nodeType !== 1) continue;
          if (node.nodeName === 'FORM') bind(node);
          if (node.querySelectorAll) {
            nested = node.querySelectorAll('form');
            for (k = 0; k < nested.length; k++) bind(nested[k]);
          }
        }
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  function start() {
    if (started) return;
    started = true;
    scan(document);
    watch();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  start();
})();
