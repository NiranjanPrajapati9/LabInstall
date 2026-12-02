import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSoftwareById } from './catalogService.js';
import { ApiError } from '../middleware/errorHandler.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TEMPLATE_PATH = path.resolve(__dirname, '../../installer/template.ps1');

const SAFE_ID_REGEX = /^[a-z0-9-]+$/;
const SAFE_WINGET_ID_REGEX = /^[A-Za-z0-9._+-]+$/;
const MAX_REQUEST_IDS = 50;
const MAX_UNIQUE_PACKAGES = 30;

const TEMPLATE_SOURCE = fs.readFileSync(TEMPLATE_PATH, 'utf8');

function toSafePowerShellJson(packages) {
  // Wrap in object so PowerShell 5.1 and 7+ both unpack @($Parsed.packages) identically
  return JSON.stringify({ packages }).replaceAll("'", '\\u0027');
}

export function validateAndResolveSelections(rawBody) {
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    throw new ApiError(400, 'Request body must be a JSON object.');
  }

  const allowedKeys = new Set(['softwareIds']);
  const extraKeys = Object.keys(rawBody).filter((key) => !allowedKeys.has(key));
  if (extraKeys.length > 0) {
    throw new ApiError(400, `Unsupported request field(s): ${extraKeys.join(', ')}.`);
  }

  const { softwareIds } = rawBody;
  if (!Array.isArray(softwareIds)) {
    throw new ApiError(400, 'Field "softwareIds" must be an array of software identifiers.');
  }

  if (softwareIds.length === 0) {
    throw new ApiError(400, 'Select at least one eligible application before generating an installer.');
  }

  if (softwareIds.length > MAX_REQUEST_IDS) {
    throw new ApiError(400, `Selection limit exceeded (maximum ${MAX_REQUEST_IDS} entries per request).`);
  }

  const normalizedIds = [];
  const seen = new Set();

  for (const rawId of softwareIds) {
    if (typeof rawId !== 'string') {
      throw new ApiError(400, 'All items in "softwareIds" must be string identifiers.');
    }
    const id = rawId.trim().toLowerCase();
    if (!id || !SAFE_ID_REGEX.test(id)) {
      throw new ApiError(400, `Invalid software identifier format: "${rawId}".`);
    }
    if (!seen.has(id)) {
      seen.add(id);
      normalizedIds.push(id);
    }
  }

  if (normalizedIds.length > MAX_UNIQUE_PACKAGES) {
    throw new ApiError(400, `Too many unique applications selected (maximum ${MAX_UNIQUE_PACKAGES}).`);
  }

  const resolvedPackages = [];
  for (const id of normalizedIds) {
    const app = getSoftwareById(id);
    if (!app) {
      throw new ApiError(400, `Unknown software identifier: "${id}".`);
    }
    if (!app.selectable || !app.wingetId || app.wingetSource !== 'winget') {
      throw new ApiError(
        400,
        `"${app.name}" is not eligible for automated WinGet installation (${app.availabilityLabel}).`
      );
    }
    if (!SAFE_WINGET_ID_REGEX.test(app.wingetId)) {
      throw new ApiError(500, `Catalog configuration error for "${app.id}".`);
    }

    resolvedPackages.push({
      Id: app.id,
      Name: app.name,
      WinGetId: app.wingetId,
      Publisher: app.publisher || '',
      Silent: Boolean(app.silentSupported),
      ConfigNote: app.availabilityStatus === 'requires_config' ? app.availabilityNote : ''
    });
  }

  return resolvedPackages;
}

export function generateInstallerScript(rawBody) {
  const packages = validateAndResolveSelections(rawBody);
  const generatedAt = new Date().toISOString();
  const packagesJson = toSafePowerShellJson(packages);

  const script = TEMPLATE_SOURCE
    .replace('{{LABINSTALL_PACKAGES_JSON}}', packagesJson)
    .replace('{{LABINSTALL_GENERATED_AT}}', generatedAt);

  return {
    filename: 'LabInstall.ps1',
    packageCount: packages.length,
    packages,
    script
  };
}
