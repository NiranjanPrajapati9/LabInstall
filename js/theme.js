/**
 * LabInstall — Theme Manager
 * Handles Light and Dark mode persistence via localStorage.
 */

const THEME_STORAGE_KEY = 'labinstall_theme';

export function getPreferredTheme() {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
  } catch {
    // Ignore storage access errors
  }
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

export function applyTheme(theme) {
  const normalized = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', normalized);

  try {
    localStorage.setItem(THEME_STORAGE_KEY, normalized);
  } catch {
    // Ignore storage access errors
  }

  document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
    const isDark = normalized === 'dark';
    btn.setAttribute('aria-pressed', String(isDark));
    btn.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
    btn.setAttribute('title', isDark ? 'Switch to light mode' : 'Switch to dark mode');
    const label = btn.querySelector('[data-theme-label]');
    if (label) {
      label.textContent = isDark ? 'Light' : 'Dark';
    }
  });
}

export function initTheme() {
  applyTheme(getPreferredTheme());

  document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const active = document.documentElement.getAttribute('data-theme');
      applyTheme(active === 'dark' ? 'light' : 'dark');
    });
  });
}

// Apply preferred theme as early as possible on module load
applyTheme(getPreferredTheme());
