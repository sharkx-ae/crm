/* SharkX form snippet. Hand-written, not a recording of a live site.
   Posts the form as JSON and does not cancel the site's own submit. */
(function () {
  var script = document.currentScript;
  if (!script || !script.src) return;
  var key = script.getAttribute('data-key');
  var formId = script.getAttribute('data-form');
  if (!key || !formId) return;
  var origin = new URL(script.src).origin;
  var fields = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid'];

  function bind(form) {
    var hp;
    if (form.getAttribute('data-sharkx-bound') === '1') return;
    if (form.getAttribute('data-sharkx') !== formId && form.id !== formId) return;
    form.setAttribute('data-sharkx-bound', '1');
    if (!form.querySelector('[name="company_website"]')) {
      hp = document.createElement('input');
      hp.type = 'text';
      hp.name = 'company_website';
      hp.tabIndex = -1;
      hp.autocomplete = 'off';
      hp.setAttribute('aria-hidden', 'true');
      hp.style.position = 'absolute';
      hp.style.insetInlineStart = '-9999px';
      form.appendChild(hp);
    }
    form.addEventListener('submit', function () {
      var data = {};
      var fd = new FormData(form);
      fd.forEach(function (value, name) {
        if (typeof value === 'string') data[name] = value;
      });
      var params = new URLSearchParams(location.search);
      fields.forEach(function (name) {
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
      }).catch(function () {});
    });
  }

  document.querySelectorAll('form').forEach(bind);
})();
