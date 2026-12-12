/* يُحمَّل كسكربت عادي قبل الوحدات: سدّ نواقص WebView القديم (أندرويد 7–9، Chrome < 87). */
(function () {
  'use strict';
  // ctx.roundRect (Chrome 99+): غيابه أفرغ الوصولات على تابلت قديم في تطبيق المولدة
  var C = window.CanvasRenderingContext2D;
  if (C && !C.prototype.roundRect) {
    C.prototype.roundRect = function (x, y, w, h, r) {
      if (typeof r === 'object' && r !== null) r = r.length ? r[0] : (r.x || 0);
      r = Math.max(0, Math.min(+r || 0, Math.abs(w) / 2, Math.abs(h) / 2));
      this.moveTo(x + r, y);
      this.lineTo(x + w - r, y);
      this.quadraticCurveTo(x + w, y, x + w, y + r);
      this.lineTo(x + w, y + h - r);
      this.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      this.lineTo(x + r, y + h);
      this.quadraticCurveTo(x, y + h, x, y + h - r);
      this.lineTo(x, y + r);
      this.quadraticCurveTo(x, y, x + r, y);
      this.closePath();
      return this;
    };
  }
  if (!Array.prototype.at) {
    Object.defineProperty(Array.prototype, 'at', {
      configurable: true, writable: true,
      value: function (i) { i = Math.trunc(i) || 0; if (i < 0) i += this.length; return this[i]; }
    });
  }
  if (!Object.hasOwn) {
    Object.hasOwn = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  }
  if (!String.prototype.replaceAll) {
    String.prototype.replaceAll = function (a, b) {
      return typeof a === 'string' ? this.split(a).join(b) : this.replace(a, b);
    };
  }
  if (!Element.prototype.closest) {
    Element.prototype.closest = function (s) {
      var el = this;
      while (el && el.nodeType === 1) { if (el.matches(s)) return el; el = el.parentElement; }
      return null;
    };
  }
  if (!Element.prototype.matches) {
    Element.prototype.matches = Element.prototype.webkitMatchesSelector || Element.prototype.msMatchesSelector;
  }
})();
