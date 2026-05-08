'use strict';

/* ── Constants ──────────────────────────────────────────────────────────────── */
const STATUS_LABELS  = ['PENDING', 'CLAIMED', 'COMPLETED', 'CANCELLED', 'EXPIRED'];
const STATUS_CLASSES = ['pending', 'claimed', 'completed', 'cancelled', 'expired'];

/* ── State ──────────────────────────────────────────────────────────────────── */
const jobs = {};    // jobId (string) → job plain object
const busy = {};    // jobId → true while an async IPC call is in flight

/* Auth state — populated by main process via IPC. Until verified, the
   operator cannot claim or print anything. */
let authStatus = { ok: false, address: null, shop: null, error: null };

/* ── DOM refs ───────────────────────────────────────────────────────────────── */
const statusDot       = document.getElementById('status-dot');
const statusAddress   = document.getElementById('status-address');
const statusNetwork   = document.getElementById('status-network');
const jobsCount       = document.getElementById('jobs-count');
const jobsEmpty       = document.getElementById('jobs-empty');
const jobsTableWrap   = document.getElementById('jobs-table-wrap');
const jobsTbody       = document.getElementById('jobs-tbody');
const logContainer    = document.getElementById('log-container');
const btnRefresh      = document.getElementById('btn-refresh');
const btnClearLog     = document.getElementById('btn-clear-log');
const authBanner      = document.getElementById('auth-banner');

/* Print options modal refs */
const printModal        = document.getElementById('print-modal');
const printModalJob     = document.getElementById('print-modal-job');
const printModalClose   = document.getElementById('print-modal-close');
const printModalCancel  = document.getElementById('print-modal-cancel');
const printModalConfirm = document.getElementById('print-modal-confirm');
const optCopies         = document.getElementById('opt-copies');
const optPageSize       = document.getElementById('opt-pagesize');
const optDuplex         = document.getElementById('opt-duplex');
const optPps            = document.getElementById('opt-pps');
const optPages          = document.getElementById('opt-pages');
/* Printer picker now lives INSIDE the modal */
const modalPrinterSelect = document.getElementById('modal-printer-select');
const modalPrinterHint   = document.getElementById('modal-printer-hint');
const btnRefreshPrinters = document.getElementById('btn-refresh-printers');

/* Last-used options persisted across jobs — quality-of-life for the operator */
const PRINT_OPTS_KEY = 'secureprint:lastPrintOptions';
let pendingPrintJobId = null; // job awaiting modal confirmation

/* ── Helpers ────────────────────────────────────────────────────────────────── */
function truncate(addr, head = 8, tail = 4) {
  if (!addr || addr.length <= head + tail + 1) return addr || '—';
  return `${addr.slice(0, head)}…${addr.slice(-tail)}`;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatExpiry(unixTs) {
  if (!unixTs) return '—';
  const diff = Math.floor(unixTs - Date.now() / 1000);
  if (diff <= 0) return `<span style="color:var(--error)">Expired</span>`;
  if (diff < 3600)  return `${Math.floor(diff / 60)}m left`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h left`;
  return `${Math.floor(diff / 86400)}d left`;
}

/* ── Log ────────────────────────────────────────────────────────────────────── */
function addLog(type, message, timestamp) {
  const time = new Date(timestamp || Date.now()).toLocaleTimeString();
  const entry = document.createElement('div');
  entry.className = 'log-entry';
  entry.innerHTML =
    `<span class="log-time">${time}</span>` +
    `<span class="log-msg log-msg--${escapeHtml(type)}">${escapeHtml(message)}</span>`;
  logContainer.appendChild(entry);
  logContainer.scrollTop = logContainer.scrollHeight;
}

/* ── Render ─────────────────────────────────────────────────────────────────── */
function renderJobs() {
  const list = Object.values(jobs);

  // Update badge
  jobsCount.textContent = `${list.length} job${list.length !== 1 ? 's' : ''}`;

  if (list.length === 0) {
    jobsEmpty.classList.remove('hidden');
    jobsTableWrap.classList.add('hidden');
    return;
  }

  jobsEmpty.classList.add('hidden');
  jobsTableWrap.classList.remove('hidden');

  // Sort: active jobs first (by status), then newest first within each group
  list.sort((a, b) => {
    if (a.status !== b.status) return a.status - b.status;
    return Number(b.id) - Number(a.id);
  });

  // Re-build table body
  jobsTbody.innerHTML = '';
  for (const job of list) {
    const tr = document.createElement('tr');
    tr.id = `row-${job.id}`;
    tr.innerHTML = buildRow(job);
    jobsTbody.appendChild(tr);
  }

  // Attach button handlers
  for (const job of list) {
    const row = document.getElementById(`row-${job.id}`);
    if (!row) continue;
    row.querySelector('.btn-claim')    ?.addEventListener('click', () => handleClaimAndPrint(job.id));
    row.querySelector('.btn-reprint')  ?.addEventListener('click', () => handleClaimAndPrint(job.id));
    row.querySelector('.btn-complete') ?.addEventListener('click', () => handleComplete(job.id));
    row.querySelector('.btn-expire')   ?.addEventListener('click', () => handleExpire(job.id));
  }
}

function buildRow(job) {
  const statusLabel = STATUS_LABELS[job.status]  ?? 'UNKNOWN';
  const statusClass = STATUS_CLASSES[job.status] ?? 'expired';
  const isBusy      = !!busy[job.id];
  const isPastExpiry = job.expiry && Math.floor(Date.now() / 1000) >= job.expiry;
  // The agent must be authenticated as a registered shop on-chain before any
  // print/claim action is allowed. Picking a destination printer happens
  // inside the modal, so the only blocker at this layer is auth.
  const notAuthed     = !authStatus.ok;
  const claimDisabled = isBusy || notAuthed;
  const claimTitle    = notAuthed ? 'title="Register this wallet as a shop first"' : '';

  let actions = '';
  if (job.status === 0 /* PENDING */) {
    if (isPastExpiry) {
      // Job is past its deadline — anyone can call expireJob() to mark it expired
      // and destroy key material. The shopkeeper isn't allowed to cancel (that's
      // owner-only), but expiring stale jobs cleans up the agent's work queue.
      actions = `
        <button class="btn btn--ghost btn--sm btn-expire" ${isBusy ? 'disabled' : ''}>
          ${isBusy ? '⏳ Working…' : '⏰ Expire'}
        </button>
      `;
    } else {
      actions = `
        <button class="btn btn--primary btn--sm btn-claim" ${claimDisabled ? 'disabled' : ''} ${claimTitle}>
          ${isBusy ? '⏳ Working…' : '🖨 Claim &amp; Print'}
        </button>
      `;
    }
  } else if (job.status === 1 /* CLAIMED */) {
    actions = `
      <button class="btn btn--success btn--sm btn-complete" ${isBusy ? 'disabled' : ''}>
        ${isBusy ? '⏳ Working…' : '✔ Mark as Printed'}
      </button>
      <button class="btn btn--ghost   btn--sm btn-reprint"  ${claimDisabled ? 'disabled' : ''} ${claimTitle}>↩ Reprint</button>
    `;
  }

  return `
    <td>#${escapeHtml(job.id)}</td>
    <td title="${escapeHtml(job.owner)}">
      <span class="mono">${truncate(job.owner)}</span>
    </td>
    <td><span class="status-badge status-badge--${statusClass}">${statusLabel}</span></td>
    <td>${formatExpiry(job.expiry)}</td>
    <td><div class="actions-cell">${actions}</div></td>
  `;
}

/* ── Print options modal ──────────────────────────────────────────────────── */
/* Saved-printer key — pre-fills the modal dropdown. The selection is only
   COMMITTED on Print confirm; cancelling doesn't change the saved value. */
const PRINTER_KEY = 'secureprint:selectedPrinter';

function loadSavedPrintOptions() {
  try {
    const raw = localStorage.getItem(PRINT_OPTS_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (_) { return null; }
}

function savePrintOptions(opts) {
  try {
    localStorage.setItem(PRINT_OPTS_KEY, JSON.stringify(opts));
  } catch (_) { /* quota exceeded etc. — non-fatal */ }
}

function applySavedToModal() {
  const saved = loadSavedPrintOptions() || {};
  optCopies.value   = Math.max(1, Math.min(100, Number(saved.copies) || 1));
  optPageSize.value = saved.pageSize   || 'A4';
  optDuplex.value   = saved.duplexMode || 'simplex';
  optPps.value      = String(saved.pagesPerSheet || 1);
  optPages.value    = saved.pageRangesText || '';
  // Color radios
  for (const r of document.getElementsByName('opt-color')) {
    r.checked = (saved.color === true) ? r.value === 'color' : r.value === 'bw';
  }
  // Orientation radios
  for (const r of document.getElementsByName('opt-orientation')) {
    r.checked = (saved.landscape === true) ? r.value === 'landscape' : r.value === 'portrait';
  }
}

function readModalOptions() {
  const colorChoice = document.querySelector('input[name="opt-color"]:checked')?.value;
  const orientChoice = document.querySelector('input[name="opt-orientation"]:checked')?.value;
  return {
    copies:         Number(optCopies.value) || 1,
    pageSize:       optPageSize.value,
    color:          colorChoice === 'color',
    landscape:      orientChoice === 'landscape',
    duplexMode:     optDuplex.value,
    pagesPerSheet:  Number(optPps.value) || 1,
    pageRangesText: optPages.value.trim(),
    collate:        true,
  };
}

/* Populate the modal printer dropdown from a fresh listPrinters() call. The
   filter (no Print-to-PDF / XPS / OneNote / Fax) is enforced in the main
   process — the renderer can only display what it's given. */
async function populateModalPrinters() {
  modalPrinterSelect.innerHTML = '';
  modalPrinterSelect.classList.remove('invalid');
  const loadingOpt = document.createElement('option');
  loadingOpt.value = '';
  loadingOpt.textContent = 'Scanning printers…';
  modalPrinterSelect.appendChild(loadingOpt);

  let printers = [];
  try {
    const res = await window.electronAPI.listPrinters();
    if (res.ok) printers = res.printers || [];
    else addLog('error', `Could not list printers: ${res.error}`);
  } catch (err) {
    addLog('error', `listPrinters failed: ${err.message}`);
  }

  modalPrinterSelect.innerHTML = '';

  if (printers.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = '— No physical printer found —';
    modalPrinterSelect.appendChild(opt);
    modalPrinterSelect.classList.add('invalid');
    modalPrinterHint.textContent =
      'No physical printer is reachable. Connect / install one and click ↻ Rescan. ' +
      'Save-to-PDF, XPS, OneNote, and Fax drivers are intentionally hidden.';
    updateModalConfirmEnabled();
    return;
  }

  modalPrinterHint.textContent =
    'Only physical printers are listed. Print-to-PDF, XPS, OneNote, and Fax drivers are hidden — ' +
    'they would save the decrypted file to disk.';

  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = '— Select a printer —';
  modalPrinterSelect.appendChild(placeholder);

  for (const p of printers) {
    const opt = document.createElement('option');
    opt.value = p.name;
    opt.textContent = p.displayName + (p.isDefault ? '   ★ default' : '');
    modalPrinterSelect.appendChild(opt);
  }

  // Pre-fill: last-used (if still present) → system default → nothing.
  const saved = localStorage.getItem(PRINTER_KEY) || '';
  if (saved && printers.some((p) => p.name === saved)) {
    modalPrinterSelect.value = saved;
  } else {
    const def = printers.find((p) => p.isDefault);
    if (def) modalPrinterSelect.value = def.name;
  }

  updateModalConfirmEnabled();
}

function updateModalConfirmEnabled() {
  const ok = !!modalPrinterSelect.value;
  printModalConfirm.disabled = !ok;
  printModalConfirm.title = ok ? '' : 'Pick a destination printer';
  if (!ok) modalPrinterSelect.classList.add('invalid');
  else     modalPrinterSelect.classList.remove('invalid');
}

function openPrintModal(jobId) {
  if (!authStatus.ok) {
    addLog('error', 'This wallet is not registered as a shop. Cannot accept jobs.');
    return;
  }
  pendingPrintJobId = jobId;
  printModalJob.textContent = `#${jobId}`;
  applySavedToModal();
  printModal.classList.remove('hidden');
  // Populate printers asynchronously — modal opens instantly, dropdown fills.
  populateModalPrinters();
  // Focus the first field for keyboard users
  setTimeout(() => optCopies.focus(), 50);
}

function closePrintModal() {
  pendingPrintJobId = null;
  printModal.classList.add('hidden');
}

async function confirmPrintModal() {
  const jobId = pendingPrintJobId;
  if (!jobId) return;
  const deviceName = modalPrinterSelect.value;
  if (!deviceName) {
    addLog('error', 'Pick a destination printer before clicking Print.');
    return;
  }
  // Persist the choice for next time
  localStorage.setItem(PRINTER_KEY, deviceName);
  const options = readModalOptions();
  savePrintOptions(options);
  closePrintModal();
  await runClaimAndPrint(jobId, deviceName, options);
}

/* ── Action handlers ────────────────────────────────────────────────────────── */
function handleClaimAndPrint(jobId) {
  if (!authStatus.ok) {
    addLog('error', 'This wallet is not registered as a shop on-chain.');
    return;
  }
  // Open the in-app print options dialog. The operator picks copies, color,
  // orientation, paper size, then the destination printer — exactly the
  // controls they'd get in the OS dialog — but without "Save as PDF" / XPS
  // being available as a destination.
  openPrintModal(jobId);
}

async function runClaimAndPrint(jobId, deviceName, printOptions) {
  busy[jobId] = true;
  renderJobs();
  try {
    const res = await window.electronAPI.claimAndPrint(jobId, deviceName, printOptions);
    if (res.ok) {
      jobs[res.job.id] = res.job;
      addLog('success', `Job #${jobId}: claimed, decrypted, sent to "${deviceName}".`);
    } else {
      addLog('error', `Job #${jobId}: ${res.error}`);
    }
  } catch (err) {
    addLog('error', `Job #${jobId}: unexpected error — ${err.message}`);
  } finally {
    delete busy[jobId];
    renderJobs();
  }
}

async function handleComplete(jobId) {
  busy[jobId] = true;
  renderJobs();
  try {
    const res = await window.electronAPI.completeJob(jobId);
    if (res.ok) {
      jobs[res.job.id] = res.job;
      addLog('success', `Job #${jobId}: marked COMPLETED on chain.`);
    } else {
      addLog('error', `Job #${jobId}: ${res.error}`);
    }
  } catch (err) {
    addLog('error', `Job #${jobId}: unexpected error — ${err.message}`);
  } finally {
    delete busy[jobId];
    renderJobs();
  }
}

async function handleExpire(jobId) {
  if (!confirm(`Mark job #${jobId} as expired? Key material will be destroyed on-chain.`)) return;
  busy[jobId] = true;
  renderJobs();
  try {
    const res = await window.electronAPI.expireJob(jobId);
    if (res.ok) {
      jobs[res.job.id] = res.job;
      addLog('warning', `Job #${jobId}: expired on chain.`);
    } else {
      addLog('error', `Job #${jobId}: ${res.error}`);
    }
  } catch (err) {
    addLog('error', `Job #${jobId}: unexpected error — ${err.message}`);
  } finally {
    delete busy[jobId];
    renderJobs();
  }
}

/* ── Refresh ────────────────────────────────────────────────────────────────── */
async function refreshJobs() {
  btnRefresh.disabled    = true;
  btnRefresh.textContent = '↻ Loading…';
  try {
    const res = await window.electronAPI.refreshJobs();
    if (res.ok) {
      // Merge – keep any local busy state
      for (const job of res.jobs) jobs[job.id] = job;
      renderJobs();
      addLog('info', `Loaded ${res.jobs.length} job(s).`);
    } else {
      addLog('error', `Could not load jobs: ${res.error}`);
    }
  } finally {
    btnRefresh.disabled    = false;
    btnRefresh.textContent = '↻ Refresh';
  }
}

/* ── Auth banner ────────────────────────────────────────────────────────────── */
function renderAuthBanner() {
  if (!authBanner) return;

  if (authStatus.ok && authStatus.shop) {
    // Verified shop. Show identity at the top so the operator knows which
    // shop they're acting as. Stays visible — it's the agent's "logged in" badge.
    authBanner.classList.remove('hidden', 'auth-banner--error');
    authBanner.classList.add('auth-banner--ok');
    authBanner.innerHTML = `
      <div class="auth-banner-title auth-banner-title--ok">✓ Authenticated as ${escapeHtml(authStatus.shop.name)}</div>
      <div class="auth-banner-detail">${escapeHtml(authStatus.shop.location)} · <span class="mono">${escapeHtml(authStatus.shop.wallet)}</span></div>
    `;
    return;
  }

  // Not registered or registry lookup failed. Block all actions and tell the
  // operator exactly how to fix it.
  authBanner.classList.remove('hidden', 'auth-banner--ok');
  authBanner.classList.add('auth-banner--error');
  const addr = authStatus.address || '(wallet not loaded)';
  const reason = authStatus.error
    ? `Couldn't reach the registry: ${authStatus.error}`
    : `This wallet is not registered as a shop on PrintRegistry.`;
  authBanner.innerHTML = `
    <div class="auth-banner-title auth-banner-title--error">✗ Not authenticated as a shop</div>
    <div class="auth-banner-detail">${escapeHtml(reason)}</div>
    <div class="auth-banner-detail">Wallet: <span class="mono">${escapeHtml(addr)}</span></div>
    <div class="auth-banner-actions">
      <a class="btn btn--primary btn--sm" href="${escapeHtml(authStatus.registerUrl || 'http://localhost:3000/shop/register')}" target="_blank" rel="noopener">Open registration page →</a>
      <button id="btn-recheck-auth" class="btn btn--secondary btn--sm">↻ Re-check</button>
    </div>
  `;
  const recheck = document.getElementById('btn-recheck-auth');
  if (recheck) recheck.addEventListener('click', refreshAuth);
}

async function refreshAuth() {
  // Force the main process to re-query the registry so the banner reflects
  // the current on-chain state, not a stale cached value.
  try {
    const res = await window.electronAPI.refreshAuth();
    authStatus = res || { ok: false, error: 'No response from main process' };
  } catch (err) {
    authStatus = { ok: false, error: err.message };
  }
  renderAuthBanner();
  renderJobs(); // claim buttons depend on auth
}

/* ── Bootstrap ──────────────────────────────────────────────────────────────── */
async function init() {
  // Initial status
  const status = await window.electronAPI.getStatus();
  if (status.ok) {
    statusDot.className = 'status-dot status-dot--online';
    statusAddress.textContent = truncate(status.address, 8, 4);
    statusAddress.title       = status.address;
    statusNetwork.textContent = status.network?.name
      ? status.network.name
      : `chain ${status.network?.chainId}`;
  } else {
    statusDot.className       = 'status-dot status-dot--error';
    statusAddress.textContent = 'Connection failed';
    addLog('error', `Connection error: ${status.error}`);
  }

  await refreshAuth();
  await refreshJobs();

  // Subscribe to push events from the main process
  window.electronAPI.onJobUpdate((job) => {
    jobs[job.id] = job;
    renderJobs();
    addLog('info', `Job #${job.id} updated → ${STATUS_LABELS[job.status] ?? job.status}`);
  });

  window.electronAPI.onLog(({ type, message, timestamp }) => {
    addLog(type, message, timestamp);
  });

  // Main process pushes auth changes whenever the registry status flips
  // (e.g. shop just finished registering in the browser).
  if (window.electronAPI.onAuthStatus) {
    window.electronAPI.onAuthStatus((next) => {
      authStatus = next || { ok: false };
      renderAuthBanner();
      renderJobs();
    });
  }

  if (window.electronAPI.onDeepLink) {
    window.electronAPI.onDeepLink((url) => {
      try {
        const parsedUrl = new URL(url);
        if (parsedUrl.hostname === 'login' || parsedUrl.hostname === 'auth') {
          // Deep-link arrived from the web "Launch Agent" button.
          // Re-run the on-chain auth check so the banner reflects fresh state.
          addLog('info', 'Re-checking shop registration after deep link…');
          refreshAuth();
        }
      } catch (e) {
        addLog('error', `Failed to parse deep link: ${url}`);
      }
    });
  }
}

/* ── Event listeners ────────────────────────────────────────────────────────── */
btnRefresh.addEventListener('click', refreshJobs);
btnClearLog.addEventListener('click', () => { logContainer.innerHTML = ''; });

if (btnRefreshPrinters) {
  btnRefreshPrinters.addEventListener('click', populateModalPrinters);
}

if (modalPrinterSelect) {
  modalPrinterSelect.addEventListener('change', updateModalConfirmEnabled);
}

/* Print options modal wiring */
if (printModalClose)   printModalClose.addEventListener('click', closePrintModal);
if (printModalCancel)  printModalCancel.addEventListener('click', closePrintModal);
if (printModalConfirm) printModalConfirm.addEventListener('click', confirmPrintModal);
if (printModal) {
  // Click outside the card closes the dialog (matches typical modal UX).
  printModal.addEventListener('click', (e) => {
    if (e.target.classList && e.target.classList.contains('modal-backdrop')) {
      closePrintModal();
    }
  });
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && printModal && !printModal.classList.contains('hidden')) {
    closePrintModal();
  }
});

document.addEventListener('DOMContentLoaded', init);
