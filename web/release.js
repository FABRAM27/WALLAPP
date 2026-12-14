// Distribution only. No ledger, form values, analytics or device identifiers.
const release = __WALLAPP_RELEASE__;
const info = document.createElement('div');
info.id = 'release';
info.innerHTML = `
  <details>
    <summary>Wallapp v${release.version}</summary>
    <span id="release-version">Build ${release.build.slice(0, 12)}<br>Deployment build<br>${release.date.slice(0, 10)} · ${release.date.slice(11, 16)} UTC</span>
    <button class="text" type="button">Check for updates</button>
    <p id="release-check" role="status"></p>
  </details>
  <p id="release-status" role="status"></p>`;
document.querySelector('.sidebarfoot').append(info);
const status = info.querySelector('#release-status');
const check = info.querySelector('button');
const result = info.querySelector('#release-check');
const notice = document.createElement('p');
notice.id = 'release-notice';
notice.setAttribute('role', 'status');
notice.hidden = true;
document.querySelector('header').after(notice);

function showState(registration) {
  const ready = registration.active?.state === 'activated';
  const waiting = ready && registration.waiting;
  status.textContent = waiting ? 'Update ready' : ready ? 'Offline ready' : 'Preparing offline access…';
  notice.hidden = !waiting;
  notice.textContent = waiting
    ? 'Update ready. Finish your work, close all Wallapp tabs and app windows, then reopen to use the new version.'
    : '';
}

function observe(registration) {
  function track() {
    const worker = registration.installing;
    if (!worker) return;
    result.textContent = 'Verifying download…';
    worker.addEventListener('statechange', () => {
      showState(registration);
      if (worker.state === 'redundant') {
        result.textContent = 'Download failed. Reconnect and check again.';
        if (!registration.active) status.textContent = 'Offline setup failed';
      } else if (worker.state === 'installed' || worker.state === 'activated') {
        result.textContent = '';
      }
    });
  }
  registration.addEventListener('updatefound', track);
  registration.active?.addEventListener('statechange', () => showState(registration));
  track();
  showState(registration);
}

let registration;
let lastCheck = 0;
async function refresh() {
  if (check.disabled) return;
  check.disabled = true;
  lastCheck = Date.now();
  result.textContent = '';
  try {
    if (!registration) {
      const previous = await navigator.serviceWorker.getRegistration('./');
      if (previous?.scope === new URL('./', location.href).href && previous.active) {
        registration = previous;
        observe(registration);
      }
    }
    if (registration?.active) {
      showState(registration);
      if (!navigator.onLine) {
        result.textContent = 'Reconnect to check for updates.';
      } else if (!registration.waiting && !registration.installing) {
        result.textContent = 'Checking…';
        await registration.update();
        if (!registration.installing && !registration.waiting) result.textContent = 'No update found.';
      }
    } else {
      status.textContent = 'Preparing offline access…';
      registration = await navigator.serviceWorker.register('./sw.js', {scope: './', updateViaCache: 'none'});
      observe(registration);
    }
  } catch {
    if (!registration?.active) status.textContent = 'Offline setup unavailable';
    result.textContent = 'Could not check. Reconnect and retry.';
  } finally {
    check.disabled = false;
  }
}

if ('serviceWorker' in navigator && window.isSecureContext) {
  check.addEventListener('click', refresh);
  window.addEventListener('online', refresh);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && navigator.onLine && Date.now() - lastCheck >= 60 * 60 * 1000) refresh();
  });
  setInterval(() => { if (!document.hidden && navigator.onLine) refresh(); }, 60 * 60 * 1000);
  refresh();
} else {
  status.textContent = 'Offline setup unsupported';
  check.hidden = true;
}
