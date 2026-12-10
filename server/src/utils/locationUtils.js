/**
 * Location validation & privacy helpers for Gauseva.
 * Never logs exact GPS coordinates.
 */

export const isValidLatitude = (lat) =>
  typeof lat === 'number' && Number.isFinite(lat) && lat >= -90 && lat <= 90;

export const isValidLongitude = (lng) =>
  typeof lng === 'number' && Number.isFinite(lng) && lng >= -180 && lng <= 180;

const cleanStr = (val, maxLen = 200) => {
  if (val === undefined || val === null) return '';
  return String(val).trim().slice(0, maxLen);
};

/**
 * Validates and normalizes a location payload from client or saved profile.
 * Throws an Error on invalid coordinates.
 */
export const sanitizeAndValidateLocation = (rawLocation, { requireConsent = true } = {}) => {
  if (!rawLocation || typeof rawLocation !== 'object') {
    return null;
  }

  const consentGranted = Boolean(rawLocation.consentGranted);
  if (requireConsent && !consentGranted) {
    return {
      village: '',
      locality: '',
      taluka: '',
      district: '',
      state: '',
      postalCode: '',
      address: '',
      landmark: '',
      latitude: null,
      longitude: null,
      locationSource: 'none',
      consentGranted: false,
      sharedAt: null
    };
  }

  let latitude = null;
  let longitude = null;

  const hasLat = rawLocation.latitude !== undefined && rawLocation.latitude !== null && rawLocation.latitude !== '';
  const hasLng = rawLocation.longitude !== undefined && rawLocation.longitude !== null && rawLocation.longitude !== '';

  if (hasLat || hasLng) {
    if (!hasLat || !hasLng) {
      throw new Error('Both latitude and longitude must be provided together.');
    }
    const parsedLat = Number(rawLocation.latitude);
    const parsedLng = Number(rawLocation.longitude);
    if (!isValidLatitude(parsedLat) || !isValidLongitude(parsedLng)) {
      throw new Error('Invalid GPS coordinates. Latitude must be between -90 and 90, and longitude between -180 and 180.');
    }
    latitude = Number(parsedLat.toFixed(6));
    longitude = Number(parsedLng.toFixed(6));
  }

  const allowedSources = ['gps', 'manual', 'saved', 'none'];
  const locationSource = allowedSources.includes(rawLocation.locationSource)
    ? rawLocation.locationSource
    : latitude !== null
      ? 'gps'
      : 'manual';

  const normalized = {
    village: cleanStr(rawLocation.village, 120),
    locality: cleanStr(rawLocation.locality, 120),
    taluka: cleanStr(rawLocation.taluka, 120),
    district: cleanStr(rawLocation.district, 120),
    state: cleanStr(rawLocation.state, 120),
    postalCode: cleanStr(rawLocation.postalCode, 20),
    address: cleanStr(rawLocation.address, 300),
    landmark: cleanStr(rawLocation.landmark, 200),
    latitude,
    longitude,
    locationSource,
    consentGranted,
    sharedAt: consentGranted ? (rawLocation.sharedAt ? new Date(rawLocation.sharedAt) : new Date()) : null
  };

  const hasTextAddress = Boolean(
    normalized.village ||
    normalized.locality ||
    normalized.taluka ||
    normalized.district ||
    normalized.state ||
    normalized.postalCode ||
    normalized.address ||
    normalized.landmark
  );

  if (consentGranted && !hasTextAddress && latitude === null) {
    throw new Error('Please provide at least a village/district, address, or valid GPS coordinates to share your location.');
  }

  return normalized;
};

/**
 * Redacts private location fields if consent has been revoked or not granted.
 */
export const applyLocationConsentPrivacy = (reqDoc) => {
  if (!reqDoc) return reqDoc;
  const obj = typeof reqDoc.toObject === 'function' ? reqDoc.toObject() : { ...reqDoc };
  if (obj.farmerLocation && !obj.farmerLocation.consentGranted) {
    obj.farmerLocation = {
      village: '',
      locality: '',
      taluka: '',
      district: '',
      state: '',
      postalCode: '',
      address: '',
      landmark: '',
      latitude: null,
      longitude: null,
      locationSource: 'none',
      consentGranted: false,
      sharedAt: null,
      consentRevokedAt: obj.farmerLocation.consentRevokedAt || null
    };
  }
  return obj;
};
