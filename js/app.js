/**
 * LabInstall — Shared API Client, EXE/PS1 Installer Download Handlers & Installer Page Controller
 */

import { initTheme } from './theme.js';
import {
  getSelectedIds,
  removeSelection,
  clearSelection,
  onSelectionChange
} from './selection.js';

export const API_ROUTES = {
  health: '/api/health',
  software: '/api/software',
  categories: '/api/categories',
  bundles: '/api/bundles',
  generateInstaller: '/api/installer/generate',
  generateExe: '/api/installer/exe'
};

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

async function apiFetchJson(url) {
  let response;
  try {
    response = await fetch(url, {
      headers: { Accept: 'application/json' }
    });
  } catch {
    throw new Error(
      'Unable to reach the LabInstall backend server. Please verify the Node.js server is running.'
    );
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error(
      `Backend returned an invalid response (HTTP ${response.status}). Please verify the API server is running.`
    );
  }

  if (!response.ok) {
    throw new Error(payload?.message || `API request failed (HTTP ${response.status}).`);
  }

  return payload;
}

export function fetchCategories() {
  return apiFetchJson(API_ROUTES.categories);
}

export function fetchSoftware({ search = '', category = 'all' } = {}) {
  const params = new URLSearchParams();
  if (search.trim()) {
    params.set('search', search.trim());
  }
  if (category && category !== 'all') {
    params.set('category', category);
  }
  const qs = params.toString();
  return apiFetchJson(qs ? `${API_ROUTES.software}?${qs}` : API_ROUTES.software);
}

export function fetchSoftwareById(id) {
  return apiFetchJson(`${API_ROUTES.software}/${encodeURIComponent(id)}`);
}

export function fetchBundles() {
  return apiFetchJson(API_ROUTES.bundles);
}

function parseFilenameFromDisposition(headerValue, fallbackName) {
  if (!headerValue) return fallbackName;
  const match = headerValue.match(/filename="?([^"]+)"?/i);
  return match && match[1] ? match[1] : fallbackName;
}

async function postForFileDownload({ endpoint, fallbackFilename, acceptHeader, softwareIds }) {
  let response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: acceptHeader
      },
      body: JSON.stringify({ softwareIds })
    });
  } catch {
    throw new Error(
      'Unable to reach the LabInstall server to generate the installer. Check that the backend is running and retry.'
    );
  }

  if (!response.ok) {
    let errorMessage = `Installer generation failed (HTTP ${response.status}).`;
    try {
      const errBody = await response.json();
      if (errBody?.message) {
        errorMessage = errBody.message;
      }
    } catch {
      // Non-JSON error response
    }
    throw new Error(errorMessage);
  }

  const blob = await response.blob();
  if (!blob || blob.size === 0) {
    throw new Error('Server returned an empty installer file.');
  }

  const filename = parseFilenameFromDisposition(
    response.headers.get('Content-Disposition'),
    fallbackFilename
  );
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);

  return {
    filename,
    packageCount: Number(response.headers.get('X-LabInstall-Package-Count')) || softwareIds.length,
    cacheStatus: response.headers.get('X-LabInstall-Cache') || ''
  };
}

export function requestExeDownload(softwareIds) {
  return postForFileDownload({
    endpoint: API_ROUTES.generateExe,
    fallbackFilename: 'LabInstall.exe',
    acceptHeader: 'application/octet-stream, application/json',
    softwareIds
  });
}

export function requestPowerShellDownload(softwareIds) {
  return postForFileDownload({
    endpoint: API_ROUTES.generateInstaller,
    fallbackFilename: 'LabInstall.ps1',
    acceptHeader: 'text/plain, application/json',
    softwareIds
  });
}

export function bindInstallerDownloadButton({
  button,
  ps1Button,
  noticeEl,
  getEligibleIds
}) {
  if (!button || !noticeEl) return;

  let isGenerating = false;

  const setNotice = (type, html) => {
    noticeEl.classList.remove(
      'is-hidden',
      'notice-box--warning',
      'notice-box--error',
      'notice-box--success'
    );
    if (type) {
      noticeEl.classList.add(type);
    }
    noticeEl.innerHTML = html;
  };

  const syncDisabledState = () => {
    const disabled = isGenerating || getEligibleIds().length === 0;
    button.disabled = disabled;
    if (ps1Button) ps1Button.disabled = disabled;
  };

  const triggerDownload = async (mode) => {
    if (isGenerating) return;
    const ids = getEligibleIds();
    if (!ids.length) {
      setNotice(
        'notice-box--warning',
        'Select at least one eligible application before generating the installer.'
      );
      return;
    }

    isGenerating = true;
    const originalExeText = button.textContent;
    const originalPs1Text = ps1Button ? ps1Button.textContent : '';

    syncDisabledState();
    if (mode === 'exe') {
      button.textContent = 'Preparing Installer...';
      setNotice(
        '',
        '<strong>Preparing Installer...</strong> Building your customized <span class="code-inline">LabInstall.exe</span>. Uncached builds may take several seconds.'
      );
    } else if (ps1Button) {
      ps1Button.textContent = 'Preparing LabInstall.ps1...';
      setNotice('', 'Preparing PowerShell fallback script...');
    }

    try {
      if (mode === 'exe') {
        const result = await requestExeDownload(ids);
        setNotice(
          'notice-box--success',
          `<strong>Downloaded ${escapeHtml(result.filename)}</strong> (${result.packageCount} package${result.packageCount === 1 ? '' : 's'} included). Double-click <span class="code-inline">${escapeHtml(result.filename)}</span> on Windows 10 or 11 to run the graphical installer.`
        );
      } else {
        const result = await requestPowerShellDownload(ids);
        setNotice(
          'notice-box--success',
          `<strong>Downloaded ${escapeHtml(result.filename)}</strong> (${result.packageCount} package${result.packageCount === 1 ? '' : 's'} included). Review the script and run <span class="code-inline">.\\${escapeHtml(result.filename)}</span> in PowerShell on Windows 10 or 11.`
        );
      }
    } catch (error) {
      const retryLabel = mode === 'exe' ? 'Retry EXE Download' : 'Retry PowerShell Download';
      const fallbackBtn =
        mode === 'exe' && ps1Button
          ? ' <button type="button" class="btn btn-sm" data-fallback-ps1>Download PowerShell (.ps1) Fallback</button>'
          : '';
      setNotice(
        'notice-box--error',
        `<div>${escapeHtml(error.message)}</div><div class="notice-actions"><button type="button" class="btn btn-sm" data-retry-download>${retryLabel}</button>${fallbackBtn}</div>`
      );
      const retryBtn = noticeEl.querySelector('[data-retry-download]');
      if (retryBtn) {
        retryBtn.addEventListener('click', () => triggerDownload(mode));
      }
      const fallbackPs1Btn = noticeEl.querySelector('[data-fallback-ps1]');
      if (fallbackPs1Btn) {
        fallbackPs1Btn.addEventListener('click', () => triggerDownload('ps1'));
      }
    } finally {
      isGenerating = false;
      button.textContent = originalExeText;
      if (ps1Button) ps1Button.textContent = originalPs1Text;
      syncDisabledState();
    }
  };

  button.addEventListener('click', () => triggerDownload('exe'));
  if (ps1Button) {
    ps1Button.addEventListener('click', () => triggerDownload('ps1'));
  }
}

function initMobileNavigation() {
  const toggleBtn = document.querySelector('[data-mobile-menu-toggle]');
  const drawer = document.querySelector('[data-mobile-nav-drawer]');
  if (!toggleBtn || !drawer) return;

  const setOpen = (isOpen) => {
    drawer.classList.toggle('is-open', isOpen);
    toggleBtn.setAttribute('aria-expanded', String(isOpen));
    drawer.setAttribute('aria-hidden', String(!isOpen));
  };

  toggleBtn.addEventListener('click', () => {
    setOpen(!drawer.classList.contains('is-open'));
  });

  drawer.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => setOpen(false));
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && drawer.classList.contains('is-open')) {
      setOpen(false);
      toggleBtn.focus();
    }
  });
}

async function initInstallerPage() {
  const queueContainer = document.querySelector('[data-installer-queue]');
  if (!queueContainer) return;

  const countEl = document.querySelector('[data-installer-count]');
  const clearBtn = document.querySelector('[data-installer-clear]');
  const downloadBtn = document.querySelector('[data-download-installer]');
  const downloadPs1Btn = document.querySelector('[data-download-ps1]');
  const noticeEl = document.querySelector('[data-phase3-notice]');
  const configNoticeEl = document.querySelector('[data-installer-config-warning]');

  try {
    const data = await fetchSoftware();
    const softwareMap = new Map((data.software || []).map((item) => [item.id, item]));

    const getEligibleApps = () =>
      getSelectedIds()
        .map((id) => softwareMap.get(id))
        .filter((app) => app && app.selectable && app.wingetId && app.enabled !== false);

    const renderQueue = () => {
      const eligibleApps = getEligibleApps();

      if (countEl) countEl.textContent = String(eligibleApps.length);
      if (clearBtn) clearBtn.disabled = eligibleApps.length === 0;
      if (downloadBtn) downloadBtn.disabled = eligibleApps.length === 0;
      if (downloadPs1Btn) downloadPs1Btn.disabled = eligibleApps.length === 0;

      if (noticeEl && eligibleApps.length === 0) {
        noticeEl.classList.add('is-hidden');
      }

      if (configNoticeEl) {
        const configApps = eligibleApps.filter(
          (app) => app.availabilityStatus === 'requires_config'
        );
        if (configApps.length > 0) {
          configNoticeEl.classList.remove('is-hidden');
          configNoticeEl.textContent = `Configuration note: ${configApps
            .map((a) => a.name)
            .join(', ')} may require post-install configuration or system prerequisites.`;
        } else {
          configNoticeEl.classList.add('is-hidden');
        }
      }

      if (eligibleApps.length === 0) {
        queueContainer.innerHTML = `
          <div class="empty-box">
            <h3>No applications selected</h3>
            <p class="text-sm">Select eligible Windows applications from the catalog or bundles to generate your installer.</p>
            <div class="controls-actions">
              <a class="btn btn-primary" href="index.html">Select Software</a>
              <a class="btn" href="bundles.html">Browse Bundles</a>
            </div>
          </div>
        `;
        return;
      }

      queueContainer.innerHTML = `
        <ul class="queue-list">
          ${eligibleApps
            .map(
              (app) => `
              <li class="queue-row">
                <div class="queue-row-info">
                  <img src="${escapeHtml(app.icon)}" alt="" width="24" height="24" />
                  <div>
                    <strong>${escapeHtml(app.name)}</strong>
                    <div class="text-sm text-muted">${escapeHtml(app.category)} · WinGet ID: ${escapeHtml(app.wingetId)} · ${app.silentSupported ? 'Silent' : 'Guided'}</div>
                  </div>
                </div>
                <button
                  type="button"
                  class="btn btn-sm"
                  data-remove-queue="${escapeHtml(app.id)}"
                  aria-label="Remove ${escapeHtml(app.name)}"
                >Remove</button>
              </li>
            `
            )
            .join('')}
        </ul>
      `;

      queueContainer.querySelectorAll('[data-remove-queue]').forEach((btn) => {
        btn.addEventListener('click', () => {
          removeSelection(btn.getAttribute('data-remove-queue'));
        });
      });
    };

    if (clearBtn) {
      clearBtn.addEventListener('click', () => clearSelection());
    }

    bindInstallerDownloadButton({
      button: downloadBtn,
      ps1Button: downloadPs1Btn,
      noticeEl,
      getEligibleIds: () => getEligibleApps().map((app) => app.id)
    });

    renderQueue();
    onSelectionChange(renderQueue);
  } catch (error) {
    queueContainer.innerHTML = `
      <div class="notice-box notice-box--error" role="alert">
        ${escapeHtml(error.message)}
      </div>
    `;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  initTheme();
  initMobileNavigation();

  const currentYear = String(new Date().getFullYear());
  document.querySelectorAll('[data-current-year]').forEach((el) => {
    el.textContent = currentYear;
  });

  initInstallerPage();
});
