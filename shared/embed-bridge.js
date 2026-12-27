(function () {
  'use strict';

  var currentTheme =
    document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  var themeListeners = [];

  function isEmbedded() {
    try {
      return window.parent && window.parent !== window;
    } catch (_) {
      return false;
    }
  }

  function applyTheme(theme) {
    var next = theme === 'dark' ? 'dark' : 'light';
    currentTheme = next;
    document.documentElement.setAttribute('data-theme', next);
    for (var i = 0; i < themeListeners.length; i++) {
      try {
        themeListeners[i](next);
      } catch (_) {
        // Ignore listener errors inside guest app
      }
    }
  }

  window.addEventListener('message', function (ev) {
    if (ev.origin !== window.location.origin) return;
    var data = ev.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'study-hub:theme' && (data.theme === 'dark' || data.theme === 'light')) {
      applyTheme(data.theme);
    }
  });

  function postToHost(payload) {
    if (!isEmbedded()) return;
    try {
      window.parent.postMessage(payload, window.location.origin);
    } catch (_) {
      // Ignore postMessage failure outside same-origin host
    }
  }

  window.StudyHubBridge = {
    setContext: function (ctx) {
      if (!ctx || typeof ctx !== 'object') return;
      postToHost({
        type: 'study-hub:context',
        docKey: typeof ctx.docKey === 'string' ? ctx.docKey : '',
        title: typeof ctx.title === 'string' ? ctx.title : '',
        author: typeof ctx.author === 'string' ? ctx.author : '',
        url: typeof ctx.url === 'string' ? ctx.url : ''
      });
    },
    openNotes: function () {
      postToHost({ type: 'study-hub:open-notes' });
    },
    onTheme: function (fn) {
      if (typeof fn !== 'function') return function () {};
      themeListeners.push(fn);
      try {
        fn(currentTheme);
      } catch (_) {
        // Ignore initial callback error
      }
      return function () {
        themeListeners = themeListeners.filter(function (item) {
          return item !== fn;
        });
      };
    },
    getTheme: function () {
      return currentTheme;
    }
  };

  postToHost({ type: 'study-hub:ready' });
})();
