import { Router } from 'express';
import {
  getCatalogMeta,
  getCategories,
  getSoftwareList,
  getSoftwareById,
  getBundles
} from '../services/catalogService.js';
import { generateInstallerScript } from '../services/installerService.js';
import { createExeBuilderService } from '../services/exeBuilderService.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { ApiError, apiNotFoundHandler } from '../middleware/errorHandler.js';

const SAFE_SLUG_REGEX = /^[a-z0-9-]+$/i;
const ALLOWED_AVAILABILITY = new Set([
  'all',
  'verified_winget',
  'planned_online',
  'requires_config',
  'manual_setup',
  'requires_license_manual'
]);

export function createApiRouter({
  exeBuilder = createExeBuilderService(),
  exeRateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 10 })
} = {}) {
  const router = Router();

  router.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'LabInstall API',
      phase: 5,
      timestamp: new Date().toISOString()
    });
  });

  router.get('/categories', (_req, res) => {
    const categories = getCategories();
    res.json({
      meta: getCatalogMeta(),
      total: categories.length,
      categories
    });
  });

  router.get('/software', (req, res, next) => {
    try {
      const rawSearch = req.query.search ?? '';
      const rawCategory = req.query.category ?? 'all';
      const rawAvailability = req.query.availability ?? 'all';
      const rawSelectable = req.query.selectable;

      if (typeof rawSearch !== 'string' || rawSearch.length > 100) {
        throw new ApiError(400, 'Query parameter "search" must be a string up to 100 characters.');
      }

      if (
        typeof rawCategory !== 'string' ||
        (rawCategory !== 'all' && !SAFE_SLUG_REGEX.test(rawCategory))
      ) {
        throw new ApiError(400, 'Query parameter "category" has an invalid format.');
      }

      if (typeof rawAvailability !== 'string' || !ALLOWED_AVAILABILITY.has(rawAvailability)) {
        throw new ApiError(400, 'Query parameter "availability" is not recognized.');
      }

      let selectableFilter;
      if (rawSelectable !== undefined) {
        if (rawSelectable === 'true') {
          selectableFilter = true;
        } else if (rawSelectable === 'false') {
          selectableFilter = false;
        } else {
          throw new ApiError(400, 'Query parameter "selectable" must be "true" or "false".');
        }
      }

      const software = getSoftwareList({
        search: rawSearch,
        category: rawCategory.toLowerCase(),
        availability: rawAvailability,
        selectable: selectableFilter
      });

      res.json({
        meta: getCatalogMeta(),
        total: software.length,
        software
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/software/:id', (req, res, next) => {
    try {
      const id = req.params.id;
      if (!id || !SAFE_SLUG_REGEX.test(id)) {
        throw new ApiError(400, 'Invalid software identifier format.');
      }

      const software = getSoftwareById(id.toLowerCase());
      if (!software) {
        throw new ApiError(404, `Software entry "${id}" was not found.`);
      }

      res.json({
        meta: getCatalogMeta(),
        software
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/bundles', (_req, res) => {
    const bundles = getBundles();
    res.json({
      meta: getCatalogMeta(),
      total: bundles.length,
      bundles
    });
  });

  router.post('/installer/generate', (req, res, next) => {
    try {
      const result = generateInstallerScript(req.body);
      res.status(200);
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-LabInstall-Package-Count', String(result.packageCount));
      res.send(result.script);
    } catch (error) {
      next(error);
    }
  });

  router.post('/installer/exe', exeRateLimiter, async (req, res, next) => {
    try {
      const result = await exeBuilder.buildOrGetCachedExe(req.body);
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-LabInstall-Package-Count', String(result.packageCount));
      res.setHeader('X-LabInstall-Cache', result.cacheStatus);
      res.setHeader('X-LabInstall-Build-Key', result.cacheKey.slice(0, 12));
      res.sendFile(result.exePath, (err) => {
        if (err && !res.headersSent) {
          next(err);
        }
      });
    } catch (error) {
      if (error?.statusCode === 503) {
        res.setHeader('Retry-After', '5');
      }
      next(error);
    }
  });

  router.use(apiNotFoundHandler);

  return router;
}

export default createApiRouter();
