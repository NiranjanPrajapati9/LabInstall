/**
 * LabInstall — Software Bundles Controller
 * Connects directly to /api/bundles and syncs with localStorage selection.
 */

import { fetchBundles, escapeHtml } from './app.js';
import {
  getSelectedIds,
  addSelection,
  removeSelection,
  onSelectionChange
} from './selection.js';

async function initBundlesPage() {
  const grid = document.querySelector('[data-bundles-grid]');
  if (!grid) return;

  const selectedCountEl = document.querySelector('[data-bundles-selected-count]');
  const prepareLink = document.querySelector('[data-bundles-prepare]');

  try {
    const payload = await fetchBundles();
    const bundles = payload.bundles || [];

    const renderBundles = () => {
      const selectedSet = new Set(getSelectedIds());

      if (selectedCountEl) {
        selectedCountEl.textContent = String(selectedSet.size);
      }

      if (prepareLink) {
        prepareLink.classList.toggle('is-disabled', selectedSet.size === 0);
      }

      grid.innerHTML = bundles
        .map((bundle) => {
          const apps = bundle.software || [];
          const selectableIds = bundle.selectableSoftwareIds || [];
          const selectedInBundle = selectableIds.filter((id) => selectedSet.has(id));
          const isFullySelected =
            selectableIds.length > 0 && selectedInBundle.length === selectableIds.length;

          return `
            <article class="bundle-card">
              <div>
                <div class="bundle-header">
                  <div>
                    <h2>${escapeHtml(bundle.name)}</h2>
                    <div class="text-sm text-muted">${escapeHtml(bundle.targetAudience)}</div>
                  </div>
                  <span class="selection-counter">${selectedInBundle.length}/${selectableIds.length} selected</span>
                </div>

                <p class="text-sm">${escapeHtml(bundle.description)}</p>

                <div class="bundle-apps" aria-label="Applications in ${escapeHtml(bundle.name)}">
                  ${apps
                    .map((app) => {
                      const isAppSelected = selectedSet.has(app.id);
                      return `
                        <span class="bundle-app-item ${isAppSelected ? 'is-selected' : ''}">
                          <img src="${escapeHtml(app.icon)}" alt="" width="16" height="16" />
                          <span>${escapeHtml(app.name)}</span>
                          ${!app.selectable ? '<span class="text-muted">(Manual)</span>' : ''}
                        </span>
                      `;
                    })
                    .join('')}
                </div>
              </div>

              <div class="bundle-footer">
                <span class="text-sm text-muted">
                  ${selectableIds.length} eligible app${selectableIds.length === 1 ? '' : 's'}${
                    bundle.manualCount > 0 ? ` · ${bundle.manualCount} manual` : ''
                  }
                </span>
                ${
                  isFullySelected
                    ? `<button type="button" class="btn btn-sm" data-bundle-remove="${escapeHtml(bundle.id)}">Remove Bundle</button>`
                    : `<button type="button" class="btn btn-primary btn-sm" data-bundle-select="${escapeHtml(bundle.id)}">Select Bundle</button>`
                }
              </div>
            </article>
          `;
        })
        .join('');

      grid.querySelectorAll('[data-bundle-select]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-bundle-select');
          const bundle = bundles.find((b) => b.id === id);
          if (!bundle) return;
          addSelection(bundle.selectableSoftwareIds || []);
        });
      });

      grid.querySelectorAll('[data-bundle-remove]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-bundle-remove');
          const bundle = bundles.find((b) => b.id === id);
          if (!bundle) return;
          removeSelection(bundle.softwareIds || []);
        });
      });
    };

    renderBundles();
    onSelectionChange(renderBundles);
  } catch (error) {
    grid.innerHTML = `
      <div class="notice-box notice-box--error" role="alert">
        ${escapeHtml(error.message)}
      </div>
    `;
  }
}

document.addEventListener('DOMContentLoaded', initBundlesPage);
