'use strict';

const { contextBridge, ipcRenderer } = require('electron');

/**
 * Exposes a safe, typed API to the renderer process via contextBridge.
 * No Node.js or Electron internals are directly accessible in the renderer.
 */
contextBridge.exposeInMainWorld('electronAPI', {
  // ── Queries ────────────────────────────────────────────────────────────────
  getStatus:     ()      => ipcRenderer.invoke('get-status'),
  refreshJobs:   ()      => ipcRenderer.invoke('refresh-jobs'),

  // ── Actions ────────────────────────────────────────────────────────────────
  claimAndPrint: (jobId) => ipcRenderer.invoke('claim-and-print', String(jobId)),
  completeJob:   (jobId) => ipcRenderer.invoke('complete-job',    String(jobId)),
  cancelJob:     (jobId) => ipcRenderer.invoke('cancel-job',      String(jobId)),

  // ── Push events (main → renderer) ─────────────────────────────────────────
  onJobUpdate: (cb) => ipcRenderer.on('job-update', (_e, data) => cb(data)),
  onLog:       (cb) => ipcRenderer.on('log',        (_e, data) => cb(data)),

  removeAllListeners: (channel) => ipcRenderer.removeAllListeners(channel),
});
