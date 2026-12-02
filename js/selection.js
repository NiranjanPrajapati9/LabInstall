/**
 * LabInstall — Selection State Manager
 * Manages multi-application selection with duplicate prevention and localStorage persistence.
 */

const SELECTION_STORAGE_KEY = 'labinstall_selected_software';
const SELECTION_EVENT = 'labinstall:selection-changed';

export function getSelectedIds() {
  try {
    const raw = localStorage.getItem(SELECTION_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((id) => typeof id === 'string' && id.trim().length > 0))];
  } catch {
    return [];
  }
}

function saveSelectedIds(ids) {
  const uniqueIds = [...new Set(ids)];
  try {
    localStorage.setItem(SELECTION_STORAGE_KEY, JSON.stringify(uniqueIds));
  } catch {
    // Ignore storage access errors
  }
  window.dispatchEvent(
    new CustomEvent(SELECTION_EVENT, {
      detail: { selectedIds: uniqueIds }
    })
  );
  return uniqueIds;
}

export function isSelected(id) {
  return getSelectedIds().includes(id);
}

export function addSelection(ids) {
  const list = Array.isArray(ids) ? ids : [ids];
  const current = new Set(getSelectedIds());
  list.forEach((id) => {
    if (typeof id === 'string' && id.trim()) {
      current.add(id);
    }
  });
  return saveSelectedIds([...current]);
}

export function removeSelection(ids) {
  const toRemove = new Set(Array.isArray(ids) ? ids : [ids]);
  const next = getSelectedIds().filter((id) => !toRemove.has(id));
  return saveSelectedIds(next);
}

export function toggleSelection(id, forceState) {
  const currentlySelected = isSelected(id);
  const nextState = typeof forceState === 'boolean' ? forceState : !currentlySelected;
  return nextState ? addSelection(id) : removeSelection(id);
}

export function clearSelection() {
  return saveSelectedIds([]);
}

export function onSelectionChange(callback) {
  const handler = (event) => {
    const ids = event?.detail?.selectedIds || getSelectedIds();
    callback(ids);
  };
  window.addEventListener(SELECTION_EVENT, handler);
  window.addEventListener('storage', (event) => {
    if (event.key === SELECTION_STORAGE_KEY) {
      callback(getSelectedIds());
    }
  });
  return () => window.removeEventListener(SELECTION_EVENT, handler);
}
