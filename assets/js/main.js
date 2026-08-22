// Site behaviour: PDF.js in-page reader, PWA install prompt, and small
// native-app niceties when running inside Capacitor.
(function () {
  'use strict';

  var PDF_URL = 'assets/pdf/book.pdf';
  var WORKER_URL = 'assets/vendor/pdfjs/pdf.worker.min.mjs';

  /* ---------------------------------------------------------------------
   * PDF.js reader
   * ------------------------------------------------------------------- */
  function initPdfViewer() {
    var wrap = document.getElementById('pdfCanvasWrap');
    var statusEl = document.getElementById('pdfStatus');
    var toolbar = document.getElementById('pdfToolbar');
    var prevBtn = document.getElementById('pdfPrev');
    var nextBtn = document.getElementById('pdfNext');
    var zoomInBtn = document.getElementById('pdfZoomIn');
    var zoomOutBtn = document.getElementById('pdfZoomOut');
    var pageIndicator = document.getElementById('pdfPageIndicator');
    var downloadBtn = document.getElementById('pdfDownload');

    if (!wrap) return;

    var pdfDoc = null;
    var pageNum = 1;
    var scale = 1.2;
    var rendering = false;
    var pendingPage = null;

    function setStatus(msg, isError) {
      if (!statusEl) return;
      statusEl.textContent = msg;
      statusEl.className = isError ? 'pdf-error' : 'pdf-status';
      statusEl.hidden = !msg;
    }

    function updateControls() {
      if (!pdfDoc) return;
      prevBtn.disabled = pageNum <= 1;
      nextBtn.disabled = pageNum >= pdfDoc.numPages;
      pageIndicator.textContent = pageNum + ' / ' + pdfDoc.numPages;
    }

    function renderPage(num) {
      rendering = true;
      pdfDoc.getPage(num).then(function (page) {
        var viewport = page.getViewport({ scale: scale });
        var canvas = document.createElement('canvas');
        var ctx = canvas.getContext('2d');
        canvas.height = viewport.height;
        canvas.width = viewport.width;

        var renderTask = page.render({ canvasContext: ctx, viewport: viewport });
        return renderTask.promise.then(function () {
          wrap.innerHTML = '';
          wrap.appendChild(canvas);
          rendering = false;
          if (pendingPage !== null) {
            var next = pendingPage;
            pendingPage = null;
            renderPage(next);
          }
        });
      }).catch(function (err) {
        rendering = false;
        setStatus('تعذر عرض الصفحة. جرّب تنزيل الملف. / Could not render this page.', true);
        console.error(err);
      });
    }

    function queueRender(num) {
      pageNum = num;
      updateControls();
      if (rendering) {
        pendingPage = num;
      } else {
        renderPage(num);
      }
    }

    prevBtn.addEventListener('click', function () {
      if (pageNum <= 1) return;
      queueRender(pageNum - 1);
    });
    nextBtn.addEventListener('click', function () {
      if (!pdfDoc || pageNum >= pdfDoc.numPages) return;
      queueRender(pageNum + 1);
    });
    zoomInBtn.addEventListener('click', function () {
      scale = Math.min(scale + 0.2, 3);
      queueRender(pageNum);
    });
    zoomOutBtn.addEventListener('click', function () {
      scale = Math.max(scale - 0.2, 0.5);
      queueRender(pageNum);
    });

    import('../vendor/pdfjs/pdf.min.mjs').then(function (pdfjsLib) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = WORKER_URL;
      setStatus('...جارٍ تحميل الكتاب / Loading book…', false);

      pdfjsLib.getDocument({
        url: PDF_URL,
        cMapUrl: 'assets/vendor/pdfjs/cmaps/',
        cMapPacked: true,
        standardFontDataUrl: 'assets/vendor/pdfjs/standard_fonts/'
      }).promise.then(function (doc) {
        pdfDoc = doc;
        setStatus('', false);
        toolbar.hidden = false;
        updateControls();
        renderPage(pageNum);
      }).catch(function (err) {
        console.error(err);
        setStatus('تعذر تحميل الكتاب هنا. استخدم زر التنزيل بالأسفل. / Could not load the reader — use the download button below.', true);
      });
    }).catch(function (err) {
      console.error(err);
      setStatus('متصفحك لا يدعم عارض الكتاب. استخدم زر التنزيل. / Your browser can\'t run the built-in reader — use the download button.', true);
    });

    if (downloadBtn) {
      downloadBtn.setAttribute('href', PDF_URL);
    }
  }

  /* ---------------------------------------------------------------------
   * PWA install prompt (Android/desktop Chrome). iOS Safari has no
   * beforeinstallprompt event, so we just show the manual instructions.
   * ------------------------------------------------------------------- */
  function initInstallBanner() {
    var banner = document.getElementById('installBanner');
    var installBtn = document.getElementById('installBtn');
    if (!banner || !installBtn) return;

    // Never show the install banner once wrapped as a native app.
    if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) {
      return;
    }

    var isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;
    if (isStandalone) return;

    var deferredPrompt = null;

    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      deferredPrompt = e;
      banner.hidden = false;
    });

    installBtn.addEventListener('click', function () {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      deferredPrompt.userChoice.finally(function () {
        deferredPrompt = null;
        banner.hidden = true;
      });
    });

    window.addEventListener('appinstalled', function () {
      banner.hidden = true;
    });
  }

  /* ---------------------------------------------------------------------
   * Native app niceties (status bar colour, hardware back button).
   * ------------------------------------------------------------------- */
  function initNative() {
    if (!window.Capacitor || !window.Capacitor.isNativePlatform || !window.Capacitor.isNativePlatform()) return;

    if (window.Capacitor.Plugins && window.Capacitor.Plugins.StatusBar) {
      try {
        window.Capacitor.Plugins.StatusBar.setBackgroundColor({ color: '#0f172a' });
        window.Capacitor.Plugins.StatusBar.setStyle({ style: 'DARK' });
      } catch (e) { /* plugin not available on this platform build */ }
    }

    if (window.Capacitor.Plugins && window.Capacitor.Plugins.App) {
      window.Capacitor.Plugins.App.addListener('backButton', function () {
        if (window.history.length > 1) {
          window.history.back();
        } else {
          window.Capacitor.Plugins.App.exitApp();
        }
      });
    }
  }

  /* ---------------------------------------------------------------------
   * Service worker (offline caching for the hosted-website scenario).
   * ------------------------------------------------------------------- */
  function initServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) return;
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    initPdfViewer();
    initInstallBanner();
    initNative();
    initServiceWorker();

    var yearEl = document.getElementById('copyrightYear');
    if (yearEl) yearEl.textContent = new Date().getFullYear();
  });
})();
