import { useTranslation } from 'react-i18next';
import { MapPin, ExternalLink, Navigation } from 'lucide-react';

const isValidCoordinate = (lat, lng) =>
  typeof lat === 'number' &&
  typeof lng === 'number' &&
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  lat >= -90 &&
  lat <= 90 &&
  lng >= -180 &&
  lng <= 180;

export const LocationDisplayCard = ({ location, compact = false }) => {
  const { t } = useTranslation(['common']);

  if (!location || !location.consentGranted) {
    return (
      <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[11px] text-slate-500 flex items-center space-x-1.5">
        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        <span>{t('common:location.notAvailable', 'Location Not Available (not shared by farmer)')}</span>
      </div>
    );
  }

  const hasValidCoords = isValidCoordinate(location.latitude, location.longitude);
  const mapUrl = hasValidCoords
    ? `https://www.openstreetmap.org/?mlat=${location.latitude}&mlon=${location.longitude}#map=15/${location.latitude}/${location.longitude}`
    : null;

  const summaryParts = [
    location.village || location.locality,
    location.taluka,
    location.district,
    location.state,
    location.postalCode
  ].filter(Boolean);

  return (
    <div className={`p-3 bg-blue-50/60 border border-blue-200 rounded-xl space-y-1.5 ${compact ? 'text-[11px]' : 'text-xs'}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold text-blue-900 flex items-center space-x-1.5">
          <MapPin className="w-3.5 h-3.5 text-blue-600 shrink-0" />
          <span>{t('common:location.farmerLocation', 'Farmer Location')}</span>
        </span>
        {mapUrl && (
          <a
            href={mapUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center space-x-1 px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-[11px] font-bold transition shrink-0"
          >
            <Navigation className="w-3 h-3" />
            <span>{t('common:location.viewOnMap', 'View on Map')}</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        )}
      </div>

      {summaryParts.length > 0 && (
        <p className="text-slate-800 font-medium">{summaryParts.join(', ')}</p>
      )}
      {location.address && (
        <p className="text-slate-600">{location.address}</p>
      )}
      {location.landmark && (
        <p className="text-slate-600">
          {t('common:location.landmark', 'Landmark')}: {location.landmark}
        </p>
      )}
      {hasValidCoords && (
        <p className="text-[11px] text-slate-500 font-mono">
          GPS: {location.latitude}, {location.longitude}
        </p>
      )}
    </div>
  );
};
