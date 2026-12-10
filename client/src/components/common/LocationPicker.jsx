import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MapPin, Navigation, Edit3, BookmarkCheck, AlertCircle, CheckCircle2 } from 'lucide-react';

export const LocationPicker = ({
  value,
  onChange,
  savedLocation,
  shareLocation,
  onShareLocationChange,
  saveToProfile,
  onSaveToProfileChange,
  vetName = '',
  showConsentToggle = true
}) => {
  const { t } = useTranslation(['common']);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState('');

  const loc = value || {
    village: '',
    taluka: '',
    district: '',
    state: '',
    postalCode: '',
    address: '',
    landmark: '',
    latitude: null,
    longitude: null,
    locationSource: 'manual'
  };

  const hasSavedLocation = Boolean(
    savedLocation &&
      (savedLocation.village ||
        savedLocation.district ||
        savedLocation.address ||
        (savedLocation.latitude !== null && savedLocation.latitude !== undefined))
  );

  const updateField = (field, val) => {
    onChange({
      ...loc,
      [field]: val,
      locationSource: loc.latitude !== null && loc.longitude !== null ? loc.locationSource : 'manual'
    });
  };

  const handleUseGps = () => {
    setGpsError('');
    if (!navigator.geolocation) {
      setGpsError(t('common:location.gpsUnsupported', 'GPS is not supported by your browser. Please enter your address manually.'));
      return;
    }

    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        onChange({
          ...loc,
          latitude: lat,
          longitude: lng,
          locationSource: 'gps'
        });
        if (onShareLocationChange) onShareLocationChange(true);
        setGpsLoading(false);
      },
      (err) => {
        setGpsLoading(false);
        if (err.code === 1) {
          setGpsError(t('common:location.permissionDenied', 'Location permission was denied. You can still enter your village and district manually below.'));
        } else {
          setGpsError(t('common:location.gpsFailed', 'Unable to detect GPS coordinates. Please enter your address manually.'));
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const handleUseSaved = () => {
    if (!hasSavedLocation) return;
    setGpsError('');
    onChange({
      village: savedLocation.village || '',
      taluka: savedLocation.taluka || '',
      district: savedLocation.district || '',
      state: savedLocation.state || '',
      postalCode: savedLocation.postalCode || '',
      address: savedLocation.address || '',
      landmark: savedLocation.landmark || '',
      latitude: savedLocation.latitude ?? null,
      longitude: savedLocation.longitude ?? null,
      locationSource: 'saved'
    });
    if (onShareLocationChange) onShareLocationChange(true);
  };

  const handleClearCoords = () => {
    onChange({
      ...loc,
      latitude: null,
      longitude: null,
      locationSource: 'manual'
    });
  };

  return (
    <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
      {showConsentToggle && (
        <div className="flex items-start justify-between gap-2">
          <label className="flex items-start space-x-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(shareLocation)}
              onChange={(e) => onShareLocationChange && onShareLocationChange(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <div>
              <span className="text-xs font-bold text-slate-900 flex items-center space-x-1">
                <MapPin className="w-3.5 h-3.5 text-blue-600" />
                <span>{t('common:location.shareMyLocation', 'Share My Location')}</span>
              </span>
              <span className="text-[11px] text-slate-500 block mt-0.5">
                {vetName
                  ? t('common:location.consentExplainVet', {
                      name: vetName,
                      defaultValue: `Your shared location will only be visible to Dr. ${vetName} for this consultation.`
                    })
                  : t('common:location.consentExplain', 'Your shared location will only be visible to the assigned veterinarian for this request.')}
              </span>
            </div>
          </label>
        </div>
      )}

      {(!showConsentToggle || shareLocation) && (
        <div className="space-y-3 pt-1">
          {/* Quick Action Buttons: GPS / Saved */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleUseGps}
              disabled={gpsLoading}
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold rounded-lg transition flex items-center space-x-1.5 disabled:opacity-50"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>{gpsLoading ? t('common:location.detecting', 'Detecting...') : t('common:location.currentLocation', 'Current Location (GPS)')}</span>
            </button>

            {hasSavedLocation && (
              <button
                type="button"
                onClick={handleUseSaved}
                className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-bold rounded-lg transition flex items-center space-x-1.5"
              >
                <BookmarkCheck className="w-3.5 h-3.5" />
                <span>{t('common:location.useSaved', 'Use Saved Location')}</span>
              </button>
            )}
          </div>

          {gpsError && (
            <div className="p-2.5 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg text-[11px] flex items-start space-x-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{gpsError}</span>
            </div>
          )}

          {/* GPS Coordinate Preview */}
          {loc.latitude !== null && loc.longitude !== null && (
            <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center justify-between text-[11px] text-emerald-900">
              <div className="flex items-center space-x-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>
                  GPS: <strong>{loc.latitude}, {loc.longitude}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={handleClearCoords}
                className="text-red-600 font-semibold hover:underline ml-2"
              >
                {t('common:actions.clear', 'Clear GPS')}
              </button>
            </div>
          )}

          {/* Manual Address Fields */}
          <div className="space-y-2">
            <span className="text-[11px] font-bold text-slate-600 flex items-center space-x-1">
              <Edit3 className="w-3 h-3" />
              <span>{t('common:location.enterManually', 'Enter Address Manually')}</span>
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                placeholder={t('common:location.village', 'Village / Locality')}
                value={loc.village || ''}
                onChange={(e) => updateField('village', e.target.value)}
                className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 outline-none focus:ring-2 focus:ring-blue-500"
              />
              <input
                type="text"
                placeholder={t('common:location.taluka', 'Taluka / Subdistrict')}
                value={loc.taluka || ''}
                onChange={(e) => updateField('taluka', e.target.value)}
                className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 outline-none focus:ring-2 focus:ring-blue-500"
              />
              <input
                type="text"
                placeholder={t('common:location.district', 'District')}
                value={loc.district || ''}
                onChange={(e) => updateField('district', e.target.value)}
                className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 outline-none focus:ring-2 focus:ring-blue-500"
              />
              <input
                type="text"
                placeholder={t('common:location.state', 'State')}
                value={loc.state || ''}
                onChange={(e) => updateField('state', e.target.value)}
                className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 outline-none focus:ring-2 focus:ring-blue-500"
              />
              <input
                type="text"
                placeholder={t('common:location.postalCode', 'Postal Code')}
                value={loc.postalCode || ''}
                onChange={(e) => updateField('postalCode', e.target.value)}
                className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 outline-none focus:ring-2 focus:ring-blue-500"
              />
              <input
                type="text"
                placeholder={t('common:location.landmark', 'Landmark (Optional)')}
                value={loc.landmark || ''}
                onChange={(e) => updateField('landmark', e.target.value)}
                className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <input
              type="text"
              placeholder={t('common:location.fullAddress', 'Full Address / Farm Location (Optional)')}
              value={loc.address || ''}
              onChange={(e) => updateField('address', e.target.value)}
              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {onSaveToProfileChange && (
            <label className="flex items-center space-x-2 text-[11px] text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(saveToProfile)}
                onChange={(e) => onSaveToProfileChange(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>{t('common:location.saveToProfile', 'Save this location to my profile for future requests')}</span>
            </label>
          )}
        </div>
      )}
    </div>
  );
};
