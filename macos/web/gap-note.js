'use strict';
// Shown only for readings the Mac build did not receive. The native side fills data.gaps.
(function () {
  var phrase = '此设备不提供';
  function banner() { return document.getElementById('status-banner'); }
  function paint() {
    var node = banner();
    var data = window.__wificlearLast;
    if (!node || !data || !data.gaps || !data.gaps.length) return;
    if (node.querySelector('[data-macos-gaps]')) return;
    if (node.textContent && node.textContent.indexOf(phrase) !== -1) return;
    var note = document.createElement('div');
    note.className = 'notice';
    note.setAttribute('data-macos-gaps', '1');
    note.textContent = phrase + '：' + data.gaps.join('、') + '。这里不估算。';
    node.appendChild(note);
  }
  var node = banner();
  if (node && window.MutationObserver) {
    var observer = new MutationObserver(function () { paint(); });
    observer.observe(node, {childList: true});
  }
  var previous = window.onNativeData;
  window.onNativeData = function (next) {
    window.__wificlearLast = next;
    if (typeof previous === 'function') previous(next);
    paint();
  };
  window.addEventListener('language-change', function () { setTimeout(paint, 0); });
})();
