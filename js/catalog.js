/**
 * LabInstall — Software Catalog & Inline Installer Summary Controller
 * Connects directly to /api/categories and /api/software.
 */

import {
  fetchCategories,
  fetchSoftware,
  bindInstallerDownloadButton,
  escapeHtml
} from './app.js';
import {
  getSelectedIds,
  addSelection,
  removeSelection,
  toggleSelection,
  clearSelection,
  onSelectionChange
} from './selection.js';

const state = {
  categories: [],
  allSoftware: [],
  visibleSoftware: [],
  searchQuery: '',
  activeCategory: 'all',
  requestToken: 0,
  searchTimer: null
};

function renderCategoryFilters(container) {
  if (!container) return;
  const totalCount = state.allSoftware.length;
  const allActive = state.activeCategory === 'all';

  container.innerHTML = [
    `<button type="button" class="filter-pill ${allActive ? 'is-active' : ''}" data-category-filter="all" aria-pressed="${allActive}">
      All (${totalCount})
    </button>`,
    ...state.categories.map((cat) => {
      const isActive = state.activeCategory === cat.id;
      return `<button type="button" class="filter-pill ${isActive ? 'is-active' : ''}" data-category-filter="${escapeHtml(cat.id)}" aria-pressed="${isActive}">
        ${escapeHtml(cat.name)} (${cat.softwareCount})
      </button>`;
    })
  ].join('');

  container.querySelectorAll('[data-category-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeCategory = btn.getAttribute('data-category-filter') || 'all';
      loadFilteredSoftware();
    });
  });
}

function getFlagMarkup(app) {
  if (!app.selectable) {
    return `<span class="software-flag software-flag--manual">${escapeHtml(app.availabilityLabel)}</span>`;
  }
  if (app.availabilityStatus === 'requires_config') {
    return `<span class="software-flag">${escapeHtml(app.availabilityLabel)}</span>`;
  }
  return '';
}

function renderCatalogColumns() {
  const container = document.querySelector('[data-catalog-columns]');
  const selectAllBtn = document.querySelector('[data-select-visible]');
  const filterContainer = document.querySelector('[data-category-filters]');

  renderCategoryFilters(filterContainer);

  if (selectAllBtn) {
    const selectableVisible = state.visibleSoftware.filter((app) => app.selectable);
    selectAllBtn.disabled = selectableVisible.length === 0;
  }

  if (!container) return;

  if (state.visibleSoftware.length === 0) {
    container.innerHTML = `
      <div class="empty-box">
        <h3>No matching software found</h3>
        <p class="text-sm">Try a different search term or reset the category filter.</p>
        <button type="button" class="btn btn-sm" data-reset-filters>Reset Filters</button>
      </div>
    `;
    const resetBtn = container.querySelector('[data-reset-filters]');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        state.searchQuery = '';
        state.activeCategory = 'all';
        const input = document.querySelector('[data-catalog-search]');
        if (input) input.value = '';
        loadFilteredSoftware();
      });
    }
    return;
  }

  const selectedSet = new Set(getSelectedIds());

  const blocksHtml = state.categories
    .map((cat) => {
      const items = state.visibleSoftware.filter((app) => app.categoryId === cat.id);
      if (items.length === 0) return '';

      return `
        <section class="category-block" aria-labelledby="cat-${escapeHtml(cat.id)}">
          <h2 class="category-heading" id="cat-${escapeHtml(cat.id)}">
            <span>${escapeHtml(cat.name)}</span>
            <span class="category-count">${items.length}</span>
          </h2>
          <ul class="software-list">
            ${items
              .map((app) => {
                const isSelected = selectedSet.has(app.id);
                const isDisabled = !app.selectable;
                const titleAttr = app.availabilityNote ? ` title="${escapeHtml(app.availabilityNote)}"` : '';
                return `
                  <li class="software-row ${isSelected ? 'is-selected' : ''} ${isDisabled ? 'is-unavailable' : ''}"${titleAttr}>
                    <label class="software-label">
                      <input
                        type="checkbox"
                        class="software-checkbox"
                        data-software-checkbox="${escapeHtml(app.id)}"
                        ${isSelected ? 'checked' : ''}
                        ${isDisabled ? 'disabled' : ''}
                      />
                      <img class="software-icon" src="${escapeHtml(app.icon)}" alt="" width="20" height="20" loading="lazy" />
                      <span class="software-info">
                        <span class="software-name">${escapeHtml(app.name)}</span>
                        ${getFlagMarkup(app)}
                      </span>
                    </label>
                    ${
                      app.officialUrl
                        ? `<a class="software-site-link" href="${escapeHtml(app.officialUrl)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(app.name)} official website">Site</a>`
                        : ''
                    }
                  </li>
                `;
              })
              .join('')}
          </ul>
        </section>
      `;
    })
    .join('');

  container.innerHTML = `<div class="catalog-columns">${blocksHtml}</div>`;

  container.querySelectorAll('[data-software-checkbox]').forEach((checkbox) => {
    checkbox.addEventListener('change', (event) => {
      const id = event.target.getAttribute('data-software-checkbox');
      toggleSelection(id, event.target.checked);
    });
  });
}

function renderSummaryPanel() {
  const softwareMap = new Map(state.allSoftware.map((app) => [app.id, app]));
  const selectedApps = getSelectedIds()
    .map((id) => softwareMap.get(id))
    .filter((app) => app && app.selectable);

  const counterEls = document.querySelectorAll('[data-selected-count]');
  counterEls.forEach((el) => {
    el.textContent = String(selectedApps.length);
  });

  const clearBtn = document.querySelector('[data-deselect-all]');
  if (clearBtn) {
    clearBtn.disabled = selectedApps.length === 0;
  }

  const downloadBtn = document.querySelector('[data-summary-download]');
  if (downloadBtn) {
    downloadBtn.disabled = selectedApps.length === 0;
  }

  const ps1Btn = document.querySelector('[data-summary-download-ps1]');
  if (ps1Btn) {
    ps1Btn.disabled = selectedApps.length === 0;
  }

  const summaryNotice = document.querySelector('[data-summary-notice]');
  if (summaryNotice && selectedApps.length === 0) {
    summaryNotice.classList.add('is-hidden');
  }

  const namesContainer = document.querySelector('[data-selected-names]');
  if (!namesContainer) return;

  if (selectedApps.length === 0) {
    namesContainer.innerHTML =
      '<span class="text-sm text-muted">No eligible applications selected yet.</span>';
    return;
  }

  namesContainer.innerHTML = selectedApps
    .map(
      (app) => `
      <span class="selected-tag">
        <span>${escapeHtml(app.name)}</span>
        <button
          type="button"
          class="selected-tag-remove"
          data-remove-selected="${escapeHtml(app.id)}"
          aria-label="Remove ${escapeHtml(app.name)}"
        >&times;</button>
      </span>
    `
    )
    .join('');

  namesContainer.querySelectorAll('[data-remove-selected]').forEach((btn) => {
    btn.addEventListener('click', () => {
      removeSelection(btn.getAttribute('data-remove-selected'));
    });
  });
}

async function loadFilteredSoftware() {
  const container = document.querySelector('[data-catalog-columns]');
  const token = ++state.requestToken;

  try {
    const data = await fetchSoftware({
      search: state.searchQuery,
      category: state.activeCategory
    });
    if (token !== state.requestToken) return;
    state.visibleSoftware = data.software || [];
    renderCatalogColumns();
    renderSummaryPanel();
  } catch (error) {
    if (token !== state.requestToken) return;
    if (container) {
      container.innerHTML = `
        <div class="notice-box notice-box--error" role="alert">
          ${escapeHtml(error.message)}
        </div>
      `;
    }
  }
}

async function initCatalogPage() {
  const container = document.querySelector('[data-catalog-columns]');
  if (!container) return;

  const searchInput = document.querySelector('[data-catalog-search]');
  const selectAllBtn = document.querySelector('[data-select-visible]');
  const clearBtn = document.querySelector('[data-deselect-all]');
  const summaryDownloadBtn = document.querySelector('[data-summary-download]');
  const summaryPs1Btn = document.querySelector('[data-summary-download-ps1]');
  const summaryNotice = document.querySelector('[data-summary-notice]');

  try {
    const [categoriesPayload, softwarePayload] = await Promise.all([
      fetchCategories(),
      fetchSoftware()
    ]);

    state.categories = categoriesPayload.categories || [];
    state.allSoftware = softwarePayload.software || [];
    state.visibleSoftware = [...state.allSoftware];

    // Sanitize any stale non-selectable IDs from localStorage
    const eligibleSet = new Set(
      state.allSoftware.filter((app) => app.selectable).map((app) => app.id)
    );
    const invalidIds = getSelectedIds().filter((id) => !eligibleSet.has(id));
    if (invalidIds.length > 0) {
      removeSelection(invalidIds);
    }

    const totalAppsEl = document.querySelector('[data-total-apps]');
    const totalCatsEl = document.querySelector('[data-total-categories]');
    if (totalAppsEl) totalAppsEl.textContent = String(state.allSoftware.length);
    if (totalCatsEl) totalCatsEl.textContent = String(state.categories.length);

    if (searchInput) {
      searchInput.addEventListener('input', (event) => {
        state.searchQuery = event.target.value;
        clearTimeout(state.searchTimer);
        state.searchTimer = setTimeout(() => {
          loadFilteredSoftware();
        }, 140);
      });
    }

    if (selectAllBtn) {
      selectAllBtn.addEventListener('click', () => {
        const selectableIds = state.visibleSoftware
          .filter((app) => app.selectable)
          .map((app) => app.id);
        addSelection(selectableIds);
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        clearSelection();
      });
    }

    if (summaryDownloadBtn && summaryNotice) {
      bindInstallerDownloadButton({
        button: summaryDownloadBtn,
        ps1Button: summaryPs1Btn,
        noticeEl: summaryNotice,
        getEligibleIds: () =>
          getSelectedIds().filter((id) => eligibleSet.has(id))
      });
    }

    onSelectionChange(() => {
      renderCatalogColumns();
      renderSummaryPanel();
    });

    renderCatalogColumns();
    renderSummaryPanel();
  } catch (error) {
    container.innerHTML = `
      <div class="notice-box notice-box--error" role="alert">
        ${escapeHtml(error.message)}
      </div>
    `;
  }
}

document.addEventListener('DOMContentLoaded', initCatalogPage);
