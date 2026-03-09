'use strict';

/* ── Constants ──────────────────────────────────────────────────────────────── */
const STATUS_LABELS  = ['PENDING', 'CLAIMED', 'COMPLETED', 'CANCELLED', 'EXPIRED'];
const STATUS_CLASSES = ['pending', 'claimed', 'completed', 'cancelled', 'expired'];

/* ── State ──────────────────────────────────────────────────────────────────── */
const jobs = {};    // jobId (string) → job plain object
const busy = {};    // jobId → true while an async IPC call is in flight

/* ── DOM refs ───────────────────────────────────────────────────────────────── */
const statusDot      = document.getElementById('status-dot');
const statusAddress  = document.getElementById('status-address');
const statusNetwork  = document.getElementById('status-network');
const jobsCount      = document.getElementById('jobs-count');
const jobsEmpty      = document.getElementById('jobs-empty');
const jobsTableWrap  = document.getElementById('jobs-table-wrap');
const jobsTbody      = document.getElementById('jobs-tbody');
const logContainer   = document.getElementById('log-container');
const btnRefresh     = document.getElementById('btn-refresh');
const btnClearLog    = document.getElementById('btn-clear-log');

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
    row.querySelector('.btn-cancel')   ?.addEventListener('click', () => handleCancel(job.id));
  }
}

function buildRow(job) {
  const statusLabel = STATUS_LABELS[job.status]  ?? 'UNKNOWN';
  const statusClass = STATUS_CLASSES[job.status] ?? 'expired';
  const isBusy      = !!busy[job.id];

  let actions = '';
  if (job.status === 0 /* PENDING */) {
    actions = `
      <button class="btn btn--primary btn--sm btn-claim"   ${isBusy ? 'disabled' : ''}>
        ${isBusy ? '⏳ Working…' : '🖨 Claim &amp; Print'}
      </button>
      <button class="btn btn--danger  btn--sm btn-cancel"  ${isBusy ? 'disabled' : ''}>Cancel</button>
    `;
  } else if (job.status === 1 /* CLAIMED */) {
    actions = `
      <button class="btn btn--success btn--sm btn-complete" ${isBusy ? 'disabled' : ''}>
        ${isBusy ? '⏳ Working…' : '✔ Mark as Printed'}
      </button>
      <button class="btn btn--ghost   btn--sm btn-reprint"  ${isBusy ? 'disabled' : ''}>↩ Reprint</button>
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

/* ── Action handlers ────────────────────────────────────────────────────────── */
async function handleClaimAndPrint(jobId) {
  busy[jobId] = true;
  renderJobs();
  try {
    const res = await window.electronAPI.claimAndPrint(jobId);
    if (res.ok) {
      jobs[res.job.id] = res.job;
      addLog('success', `Job #${jobId}: claimed, decrypted, sent to OS print handler.`);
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

async function handleCancel(jobId) {
  if (!confirm(`Cancel job #${jobId}? This action cannot be undone.`)) return;
  busy[jobId] = true;
  renderJobs();
  try {
    const res = await window.electronAPI.cancelJob(jobId);
    if (res.ok) {
      jobs[res.job.id] = res.job;
      addLog('warning', `Job #${jobId}: cancelled on chain.`);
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
}

/* ── Event listeners ────────────────────────────────────────────────────────── */
btnRefresh.addEventListener('click', refreshJobs);
btnClearLog.addEventListener('click', () => { logContainer.innerHTML = ''; });

document.addEventListener('DOMContentLoaded', init);
