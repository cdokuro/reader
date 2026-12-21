/* Reader 2.6.2. Keep imported markup detached until its attributes are checked. */
window.ReaderFilter = (function () {
  'use strict';
  var tags = 'p div span br hr h1 h2 h3 h4 h5 h6 b i u s em strong strike sub sup del ins small mark blockquote pre code ol ul li dl dt dd table thead tbody tfoot tr td th caption colgroup col img a figure figcaption'.split(' ');
  var attrs = 'alt title colspan rowspan start width height dir lang src style'.split(' ');
  function clean(source, svg) {
    if (!window.DOMPurify || !DOMPurify.isSupported) throw new Error('Belge güvenlik filtresi yüklenemedi.');
    var options = svg ? {
      USE_PROFILES: {svg:true},
      FORBID_TAGS: ['style','foreignObject','script','animate','set','animateTransform','animateMotion'],
      FORBID_ATTR: ['class','name','src','target','xml:base']
    } : {ALLOWED_TAGS: tags, ALLOWED_ATTR: attrs};
    options.ALLOW_DATA_ATTR = options.ALLOW_ARIA_ATTR = false;
    options.RETURN_DOM_FRAGMENT = true;
    var fragment = DOMPurify.sanitize(source, options);
    fragment.querySelectorAll('*').forEach(function (node) {
      var css = node.style;
      if (css && node.hasAttribute('style')) {
        var kept = [];
        var allowed = svg ? ['fill','stroke','stroke-width','opacity','font-size','font-weight','text-anchor'] :
          ['font-weight','font-style','text-decoration','font-size','color','text-align'];
        allowed.forEach(function (key) {
          var value = css.getPropertyValue(key);
          if (/^(?:[a-z -]+|#[a-f0-9]{3,8}|[0-9.]+(?:pt|px|%)?|rgba?\([0-9.,% ]+\))$/i.test(value))
            kept.push(key + ':' + value);
        });
        node.removeAttribute('style');
        if (kept.length) node.setAttribute('style', kept.join(';'));
      }
      Array.from(node.attributes).forEach(function (attr) {
        var key = attr.localName.toLowerCase(), v = attr.value;
        if (key === 'href' && !(svg && /^#[a-z0-9_-]+$/i.test(v)) ||
            key === 'src' && !/^data:image\/(?:png|jpeg|gif|webp|bmp);base64,[a-z0-9+/=\s]+$/i.test(v) ||
            svg && /^(?:fill|stroke|clip-path|mask|filter|cursor|marker.*)$/i.test(key) &&
              !/^(?:[a-z]+|#[a-f0-9]{3,8}|rgba?\([0-9.,% ]+\)|url\(#[a-z0-9_-]+\))$/i.test(v))
          node.removeAttributeNode(attr);
      });
    });
    if (!svg) return fragment;
    var root = fragment.querySelector('svg');
    if (!root) throw new Error('SVG çizimi okunamadı.');
    return root;
  }
  return { document: function (html) { return clean(html, false); },
    drawing: function (text) { return clean(text, true); } };
})();
