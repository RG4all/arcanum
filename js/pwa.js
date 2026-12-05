/* Registration is optional: the normal web app remains usable if unavailable. */
(function (root) {
  'use strict';
  function status(message) {
    const el = document.getElementById('pwa-status');
    if (el) el.textContent = message;
  }
  async function install() {
    if (!root.isSecureContext || !('serviceWorker' in navigator)) {
      status('Offline-Installation benötigt HTTPS oder localhost.'); return;
    }
    try {
      const registration = await navigator.serviceWorker.getRegistration('./') ||
        await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
      function updateStatus() {
        if (registration.waiting && navigator.serviceWorker.controller)
          status('Update bereit. Alle ARCANUM-Fenster nach Partierende schließen und erneut öffnen.');
        else if (registration.active)
          status(navigator.serviceWorker.controller ? 'Offline-Botmodus verfügbar.' : 'Offline-Cache bereit. Einmal neu laden.');
        else status('Offline-Release wird vorbereitet …');
      }
      function watch(worker) {
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'redundant' && !registration.waiting)
            status(registration.active ? 'Update fehlgeschlagen. Bisheriges Release bleibt aktiv.' : 'Offline-Installation fehlgeschlagen. Online erneut versuchen.');
          else updateStatus();
        });
      }
      registration.addEventListener('updatefound', () => watch(registration.installing));
      navigator.serviceWorker.addEventListener('controllerchange', updateStatus);
      watch(registration.installing); updateStatus();
      // Normal browser navigation update checks are sufficient; do not start a
      // second competing install from an old controlled client on every reload.
    } catch (_) { status('Offline-Installation derzeit nicht verfügbar.'); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install, { once: true });
  else install();
})(globalThis);
