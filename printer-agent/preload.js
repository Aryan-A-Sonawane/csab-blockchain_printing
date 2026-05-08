'use strict';

const { contextBridge, ipcRenderer } = require('electron');

/**
 * Exposes a safe, typed API to the renderer process via contextBridge.
 * No Node.js or Electron internals are directly accessible in the renderer.
 */
contextBridge.exposeInMainWorld('electronAPI', {
  // ── Queries ────────────────────────────────────────────────────────────────
  getStatus:      ()      => ipcRenderer.invoke('get-status'),
  getAuthStatus:  ()      => ipcRenderer.invoke('get-auth-status'),
  refreshAuth:    ()      => ipcRenderer.invoke('refresh-auth'),
  refreshJobs:    ()      => ipcRenderer.invoke('refresh-jobs'),
  listPrinters:   ()      => ipcRenderer.invoke('list-printers'),

  // ── Actions ────────────────────────────────────────────────────────────────
  claimAndPrint: (jobId, deviceName, printOptions) =>
    ipcRenderer.invoke('claim-and-print', {
      jobId: String(jobId),
      deviceName,
      printOptions: printOptions || null,
    }),
  completeJob:   (jobId) => ipcRenderer.invoke('complete-job',    String(jobId)),
  cancelJob:     (jobId) => ipcRenderer.invoke('cancel-job',      String(jobId)),
  expireJob:     (jobId) => ipcRenderer.invoke('expire-job',      String(jobId)),

  // ── Push events (main → renderer) ─────────────────────────────────────────
  onJobUpdate:   (cb) => ipcRenderer.on('job-update',   (_e, data) => cb(data)),
  onLog:         (cb) => ipcRenderer.on('log',          (_e, data) => cb(data)),
  onAuthStatus:  (cb) => ipcRenderer.on('auth-status',  (_e, data) => cb(data)),
  onDeepLink:    (cb) => ipcRenderer.on('deep-link',    (_e, url)  => cb(url)),

  removeAllListeners: (channel) => ipcRenderer.removeAllListeners(channel),
});
