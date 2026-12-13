/* SharkX form snippet. Hand-written, not a recording of a live site.
   Binds every form on the page. The form's own id is not used.
   Posts the form as JSON and does not cancel the site's own submit.
   The honeypot is an input this file creates, named sharkx_hp and marked data-sharkx-hp.
   A field the page already has, including one named company_website, is sent as a normal answer.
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
    hp = document.createElement('input');
    hp.type = 'text';
    hp.name = 'sharkx_hp';
    hp.tabIndex = -1;
    hp.autocomplete = 'off';
    hp.setAttribute('aria-hidden', 'true');
    hp.setAttribute('data-sharkx-hp', '1');
    hp.style.position = 'absolute';
    hp.style.left = '-9999px';
    form.appendChild(hp);
  }

  // One listener on the document, in the capture phase: it runs before any handler the page has on the form, so a
  // page that reads the fields and then clears the form (form.reset()) in its own submit handler cannot empty the
  // answers before we read them. Forms added later are covered because the check is made at submit time.
  function send(form) {
    var hp = form.querySelector('[data-sharkx-hp]');
    var data = {};
    var elements = form.elements;
    var i;
    var el;
    for (i = 0; i < elements.length; i++) {
      el = elements[i];
      if (!el.name || el.disabled) continue;
      if (el.getAttribute && el.getAttribute('data-sharkx-hp') === '1') continue;
      if (el.type === 'file' || el.type === 'submit' || el.type === 'button') continue;
      if ((el.type === 'checkbox' || el.type === 'radio') && !el.checked) continue;
      if (typeof el.value === 'string') data[el.name] = el.value;
    }
    if (hp && hp.value) data.sharkx_hp = hp.value;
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
    document.addEventListener(
      'submit',
      (event) => {
        var form = event.target;
        if (form && form.nodeName === 'FORM' && form.getAttribute('data-sharkx-bound') === '1') {
          send(form);
        }
      },
      true,
    );
    scan(document);
    watch();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  start();
})();
