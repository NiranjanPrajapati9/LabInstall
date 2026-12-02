import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '../../data');

function loadJsonFile(filename) {
  const fullPath = path.join(DATA_DIR, filename);
  const raw = fs.readFileSync(fullPath, 'utf8');
  return JSON.parse(raw);
}

const catalogRaw = loadJsonFile('software.json');
const bundlesRaw = loadJsonFile('bundles.json');

const CATEGORIES = Array.isArray(catalogRaw.categories) ? catalogRaw.categories : [];
const SOFTWARE = Array.isArray(catalogRaw.software)
  ? catalogRaw.software.filter((item) => item.enabled !== false)
  : [];
const BUNDLES = Array.isArray(bundlesRaw.bundles) ? bundlesRaw.bundles : [];

const SOFTWARE_BY_ID = new Map(SOFTWARE.map((item) => [item.id, item]));
const CATEGORY_BY_ID = new Map(CATEGORIES.map((cat) => [cat.id, cat]));

export function getCatalogMeta() {
  return {
    schemaVersion: catalogRaw.schemaVersion || '2.0',
    targetOperatingSystems: catalogRaw.targetOperatingSystems || ['Windows 10', 'Windows 11'],
    installationMode: catalogRaw.installationMode || 'Online only'
  };
}

export function getCategories() {
  return CATEGORIES.map((cat) => {
    const items = SOFTWARE.filter((app) => app.categoryId === cat.id);
    return {
      ...cat,
      softwareCount: items.length,
      selectableCount: items.filter((app) => Boolean(app.selectable)).length
    };
  });
}

export function getSoftwareList({ search = '', category = 'all', availability = 'all', selectable } = {}) {
  const normalizedSearch = search.trim().toLowerCase();

  return SOFTWARE.filter((app) => {
    if (category && category !== 'all' && app.categoryId !== category) {
      return false;
    }
    if (availability && availability !== 'all' && app.availabilityStatus !== availability) {
      return false;
    }
    if (typeof selectable === 'boolean' && Boolean(app.selectable) !== selectable) {
      return false;
    }
    if (!normalizedSearch) {
      return true;
    }
    return (
      app.name.toLowerCase().includes(normalizedSearch) ||
      app.description.toLowerCase().includes(normalizedSearch) ||
      app.category.toLowerCase().includes(normalizedSearch)
    );
  });
}

export function getSoftwareById(id) {
  return SOFTWARE_BY_ID.get(id) || null;
}

export function categoryExists(id) {
  return CATEGORY_BY_ID.has(id);
}

export function getBundles() {
  return BUNDLES.map((bundle) => {
    const resolvedSoftware = (bundle.softwareIds || [])
      .map((id) => SOFTWARE_BY_ID.get(id))
      .filter(Boolean);

    const selectableIds = resolvedSoftware
      .filter((app) => Boolean(app.selectable))
      .map((app) => app.id);

    return {
      ...bundle,
      selectableSoftwareIds: selectableIds,
      selectableCount: selectableIds.length,
      manualCount: resolvedSoftware.length - selectableIds.length,
      software: resolvedSoftware.map((app) => ({
        id: app.id,
        name: app.name,
        icon: app.icon,
        selectable: Boolean(app.selectable),
        availabilityStatus: app.availabilityStatus,
        availabilityLabel: app.availabilityLabel,
        installationType: app.installationType,
        wingetId: app.wingetId ?? null
      }))
    };
  });
}
