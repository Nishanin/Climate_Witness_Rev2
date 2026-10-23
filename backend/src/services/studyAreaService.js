import { studyAreaRepository } from '../repositories/studyAreaRepository.js';
import { AppError } from '../middleware/errorHandler.js';

export const studyAreaService = {
  /**
   * Retrieves all registered study areas.
   *
   * @param {object} options
   * @param {boolean} [options.activeOnly=false]
   * @param {string} [options.format='json']
   * @returns {Promise<object>}
   */
  async listStudyAreas({ activeOnly = false, format = 'json' } = {}) {
    const studyAreas = await studyAreaRepository.findAll({ activeOnly });

    if (format === 'geojson') {
      const features = studyAreas.map((sa) => ({
        type: 'Feature',
        id: sa.id,
        geometry: sa.geometry,
        properties: {
          id: sa.id,
          name: sa.name,
          active: sa.active,
          timezone: sa.timezone,
          areaSqKm: sa.areaSqKm,
          bbox: sa.bboxWkt,
          configuration: sa.configuration
        }
      }));

      return {
        type: 'FeatureCollection',
        features,
        meta: {
          count: features.length,
          crs: 'urn:ogc:def:crs:OGC:1.3:CRS84'
        }
      };
    }

    return {
      data: studyAreas,
      meta: {
        count: studyAreas.length
      }
    };
  },

  /**
   * Retrieves a single study area by ID or unique name.
   *
   * @param {string} studyAreaId
   * @returns {Promise<object>}
   */
  async getStudyArea(studyAreaId) {
    const studyArea = await studyAreaRepository.findByIdOrName(studyAreaId);
    if (!studyArea) {
      throw new AppError(
        'NOT_FOUND',
        `Study area "${studyAreaId}" not found`,
        404,
        { studyAreaId }
      );
    }

    return {
      data: studyArea
    };
  },

  /**
   * Retrieves spatial units for a study area with bounded pagination and optional bbox filter.
   * Supports both GeoJSON FeatureCollection format for Leaflet and standard JSON collection format.
   *
   * @param {string} studyAreaId
   * @param {object} options
   * @param {number} [options.limit=100]
   * @param {number} [options.offset=0]
   * @param {string} [options.format='json']
   * @param {number[]} [options.bbox]
   * @returns {Promise<object>}
   */
  async listSpatialUnits(studyAreaId, { limit = 100, offset = 0, format = 'json', bbox } = {}) {
    // 1. Verify study area exists
    const studyArea = await studyAreaRepository.findByIdOrName(studyAreaId);
    if (!studyArea) {
      throw new AppError(
        'NOT_FOUND',
        `Study area "${studyAreaId}" not found`,
        404,
        { studyAreaId }
      );
    }

    // 2. Query spatial units and total count
    const [units, total] = await Promise.all([
      studyAreaRepository.findSpatialUnits(studyArea.id, { limit, offset, bbox }),
      studyAreaRepository.countSpatialUnits(studyArea.id, { bbox })
    ]);

    // 3. Format response based on requested format
    if (format === 'geojson') {
      const features = units.map((u) => ({
        type: 'Feature',
        id: u.id,
        geometry: u.geometry,
        properties: {
          id: u.id,
          studyAreaId: u.studyAreaId,
          cellKey: u.cellKey,
          cellSizeM: u.cellSizeM
        }
      }));

      return {
        type: 'FeatureCollection',
        features,
        meta: {
          studyAreaId: studyArea.id,
          studyAreaName: studyArea.name,
          gridPurpose: 'spatial_indexing_and_aggregation',
          scientificLimitation: 'The 500m grid provides spatial indexing and citizen evidence aggregation. It does NOT represent environmental rainfall resolution (~10 km) or imply downscaled street-level flood predictions.',
          pagination: {
            total,
            limit,
            offset,
            count: features.length,
            hasMore: offset + features.length < total
          },
          crs: 'urn:ogc:def:crs:OGC:1.3:CRS84'
        }
      };
    }

    return {
      data: units,
      meta: {
        studyAreaId: studyArea.id,
        studyAreaName: studyArea.name,
        gridPurpose: 'spatial_indexing_and_aggregation',
        scientificLimitation: 'The 500m grid provides spatial indexing and citizen evidence aggregation. It does NOT represent environmental rainfall resolution (~10 km) or imply downscaled street-level flood predictions.',
        pagination: {
          total,
          limit,
          offset,
          count: units.length,
          hasMore: offset + units.length < total
        }
      }
    };
  }
};

export default studyAreaService;
