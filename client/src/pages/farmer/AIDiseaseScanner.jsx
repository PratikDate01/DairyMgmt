import { useState, useEffect } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../context/AuthContext';
import { diseaseScanService } from '../../services/diseaseScanService';
import { cattleService } from '../../services/cattleService';
import { uploadService, validateImageFile, formatFileSize, resolveImageUrl } from '../../services/uploadService';
import { getStatusLabel, getGenderLabel, getSymptomOptionLabel } from '../../i18n/statusMap';
import { VeterinarianRecommendations } from '../../components/farmer/VeterinarianRecommendations';
import { BackButton } from '../../components/common/BackButton';
import {
  Scan,
  Upload,
  CheckCircle,
  AlertTriangle,
  Stethoscope,
  RefreshCw,
  ArrowRight,
  ArrowLeft,
  Info,
  X,
  ChevronRight,
  HeartPulse,
  ShieldAlert
} from 'lucide-react';

export const AIDiseaseScanner = () => {
  const { t } = useTranslation(['farmer', 'common']);
  const { token } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const cattleIdParam = searchParams.get('cattleId');

  const [cattleList, setCattleList] = useState([]);
  const [selectedCattle, setSelectedCattle] = useState(null);
  const [loadingCattle, setLoadingCattle] = useState(true);

  const [screeningMode, setScreeningMode] = useState('image'); // 'image' | 'symptom'
  const [symptoms, setSymptoms] = useState('');
  const [symptomForm, setSymptomForm] = useState({
    cattle_type: 'Cow',
    age_months: '',
    body_temperature_c: '',
    appetite: 'Unknown',
    milk_production: 'Unknown',
    rumination: 'Unknown',
    fever: 'Unknown',
    skin_lesions: 'Unknown',
    udder_swelling: 'Unknown',
    abnormal_milk: 'Unknown',
    lameness: 'Unknown',
    mouth_lesions: 'Unknown',
    salivation: 'Unknown',
    nasal_discharge: 'Unknown',
    diarrhea: 'Unknown',
    respiratory_distress: 'Unknown',
    abdominal_pain: 'Unknown',
    lethargy_weakness: 'Unknown'
  });
  const [selectedFile, setSelectedFile] = useState(null);
  const [imagePreview, setImagePreview] = useState(null);
  const [uploadProgress, setUploadProgress] = useState(0);

  const [loading, setLoading] = useState(false);
  const [scanResult, setScanResult] = useState(null);
  const [error, setError] = useState('');

  // Fetch Cattle List & Select Target Cattle
  useEffect(() => {
    const fetchCattle = async () => {
      try {
        setLoadingCattle(true);
        setError('');
        if (!token) return;

        const res = await cattleService.getFarmerCattle(token);
        const list = res.cattle || [];
        setCattleList(list);

        if (cattleIdParam) {
          const target = list.find((c) => c._id === cattleIdParam);
          if (target) {
            setSelectedCattle(target);
          } else {
            // Attempt direct fetch if list is empty or doesn't contain it
            try {
              const single = await cattleService.getCattleById(token, cattleIdParam);
              if (single) setSelectedCattle(single);
            } catch {
              setError('The requested cattle record could not be found or you do not have permission.');
            }
          }
        } else if (list.length > 0) {
          // Default to first cattle if available
          setSelectedCattle(list[0]);
        }
      } catch (err) {
        console.error('Error loading cattle list:', err);
        setError(err.message || 'Failed to load your registered cattle records.');
      } finally {
        setLoadingCattle(false);
      }
    };

    fetchCattle();
  }, [token, cattleIdParam]);

  // Handle local file selection (up to 50 MB)
  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const validationError = validateImageFile(file, t);
    if (validationError) {
      setError(validationError);
      return;
    }

    if (imagePreview && imagePreview.startsWith('blob:')) {
      URL.revokeObjectURL(imagePreview);
    }

    setError('');
    setSelectedFile(file);
    setUploadProgress(0);
    setImagePreview(URL.createObjectURL(file));
  };

  const handleClearImage = () => {
    if (imagePreview && imagePreview.startsWith('blob:')) {
      URL.revokeObjectURL(imagePreview);
    }
    setSelectedFile(null);
    setImagePreview(null);
    setUploadProgress(0);
    setError('');
  };

  const handleSubmitScan = async (e) => {
    e.preventDefault();
    if (loading) return;

    if (!selectedCattle) {
      setError('Please select a cattle before running the AI health check.');
      return;
    }

    if (screeningMode === 'image') {
      if (!selectedFile && !imagePreview) {
        setError('Please upload or select an image of the cattle before submitting.');
        return;
      }

      if (!symptoms || !symptoms.trim()) {
        setError(t('farmer:aiScanner.symptomsRequired', 'Observed symptoms are required. Please describe the symptoms before starting the scan.'));
        return;
      }
    } else {
      const symptomKeys = Object.keys(symptomForm).filter(
        (k) => !['cattle_type', 'age_months', 'body_temperature_c'].includes(k)
      );
      const hasAnyObservation =
        symptomKeys.some((k) => symptomForm[k] && symptomForm[k] !== 'Unknown') ||
        Boolean(symptoms.trim());
      if (!hasAnyObservation) {
        setError(t('farmer:aiScanner.selectAtLeastOneSymptom', 'Please select at least one observed symptom or enter symptom notes.'));
        return;
      }
    }

    setLoading(true);
    setError('');
    setScanResult(null);
    setUploadProgress(0);

    try {
      if (screeningMode === 'symptom') {
        const cleanedSymptomPayload = {
          ...symptomForm,
          age_months: symptomForm.age_months !== '' ? Number(symptomForm.age_months) : null,
          body_temperature_c: symptomForm.body_temperature_c !== '' ? Number(symptomForm.body_temperature_c) : null
        };
        const data = await diseaseScanService.createScan(
          {
            cattleId: selectedCattle._id,
            animalType: selectedCattle.gender === 'male' ? 'bull' : 'cow',
            animalIdTag: selectedCattle.nameTag,
            screeningMode: 'symptom',
            symptomDetails: cleanedSymptomPayload,
            symptoms: symptoms.trim()
          },
          token
        );
        setScanResult(data.data);
      } else {
        let uploadedImageUrl = imagePreview;
        if (selectedFile) {
          const uploaded = await uploadService.uploadImage(selectedFile, token, setUploadProgress);
          uploadedImageUrl = uploaded.imageUrl;
        }

        const data = await diseaseScanService.createScan(
          {
            cattleId: selectedCattle._id,
            animalType: selectedCattle.gender === 'male' ? 'bull' : 'cow',
            animalIdTag: selectedCattle.nameTag,
            screeningMode: 'image',
            imageUrl: uploadedImageUrl,
            symptoms: symptoms.trim()
          },
          token
        );

        setScanResult(data.data);
      }
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Failed to analyze screening. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const getRiskLevel = (confidence) => {
    if (confidence >= 88) return { label: t('farmer:aiScanner.highRisk', 'High / Critical Risk'), color: 'bg-red-100 text-red-800 border-red-200' };
    if (confidence >= 80) return { label: t('farmer:aiScanner.moderateRisk', 'Moderate Risk'), color: 'bg-amber-100 text-amber-800 border-amber-200' };
    return { label: t('farmer:aiScanner.lowRisk', 'Low Risk'), color: 'bg-green-100 text-green-800 border-green-200' };
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Top Header */}
      <div className="bg-gradient-to-r from-blue-700 via-blue-800 to-slate-900 rounded-2xl p-6 text-white shadow-md">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-3 mb-2">
            <div className="p-2.5 bg-white/10 backdrop-sm rounded-xl">
              <Scan className="w-6 h-6 text-blue-300" />
            </div>
            <div>
              <span className="text-xs uppercase tracking-wider text-blue-300 font-bold block">{t('farmer:aiScanner.healthTechBrand', 'Gauseva HealthTech')}</span>
              <h1 className="text-2xl font-extrabold tracking-tight">{t('farmer:aiScanner.title', 'AI Cattle Disease Scanner')}</h1>
            </div>
          </div>
          <BackButton fallback="/farmer/cattle" variant="inverse" />
        </div>
        <p className="text-xs text-blue-100 max-w-2xl mt-1">
          {t('farmer:aiScanner.subtitle', 'Upload a photo of your cattle affected area or symptoms for immediate preliminary AI screening.')}
        </p>
      </div>

      {/* Main Container */}
      {!scanResult ? (
        <form onSubmit={handleSubmitScan} className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-6">
          {error && (
            <div className="p-4 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                <span>{error}</span>
              </div>
            </div>
          )}

          {/* Section 1: Selected Cattle Details */}
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-slate-900 flex items-center justify-between">
              <span className="flex items-center space-x-2">
                <span className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-xs font-bold">1</span>
                <span>{t('farmer:aiScanner.selectCattle', 'Target Cattle for Screening')}</span>
              </span>

              {cattleList.length > 0 && (
                <span className="text-xs font-normal text-slate-500">
                  {cattleList.length} {t('farmer:dashboard.registeredCattle', 'Registered Cattle')}
                </span>
              )}
            </h3>

            {loadingCattle ? (
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 text-center text-xs text-slate-500">
                <RefreshCw className="w-4 h-4 animate-spin mx-auto mb-1 text-blue-600" />
                {t('common:status.loading', 'Loading cattle records...')}
              </div>
            ) : cattleList.length === 0 ? (
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <Info className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>{t('farmer:dashboard.noCattleRegistered', 'You have no cattle registered yet. Please register a cattle first to perform a health check.')}</span>
                </div>
                <Link
                  to="/farmer/cattle"
                  className="px-3 py-1.5 bg-amber-600 text-white rounded-lg font-bold hover:bg-amber-700 transition shrink-0 ml-2"
                >
                  + {t('farmer:cattle.registerBtn', 'Add Cattle')}
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                {/* Cattle Dropdown Select */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {t('farmer:aiScanner.selectCattle', 'Select Cattle')}
                  </label>
                  <select
                    value={selectedCattle ? selectedCattle._id : ''}
                    onChange={(e) => {
                      const found = cattleList.find((c) => c._id === e.target.value);
                      setSelectedCattle(found || null);
                    }}
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-xs text-slate-900 font-semibold focus:ring-2 focus:ring-blue-500 outline-none"
                  >
                    {cattleList.map((c) => (
                      <option key={c._id} value={c._id}>
                        🐄 {c.nameTag} — {c.breed} ({getGenderLabel(c.gender, t)}, {c.ageYears} yrs)
                      </option>
                    ))}
                  </select>
                </div>

                {/* Selected Cattle Display Card */}
                {selectedCattle && (
                  <div className="p-4 bg-gradient-to-r from-blue-50 to-indigo-50/50 border border-blue-200 rounded-2xl flex items-center justify-between shadow-xs">
                    <div className="flex items-center space-x-3.5">
                      <div className="w-12 h-12 rounded-xl bg-white border border-blue-200 text-2xl flex items-center justify-center shrink-0 shadow-xs">
                        {selectedCattle.imageUrl ? (
                          <img src={selectedCattle.imageUrl} alt={selectedCattle.nameTag} className="w-full h-full object-cover rounded-xl" />
                        ) : (
                          '🐄'
                        )}
                      </div>
                      <div>
                        <div className="flex items-center space-x-2">
                          <h4 className="text-base font-extrabold text-slate-900">{selectedCattle.nameTag}</h4>
                          <span className="px-2 py-0.5 bg-blue-100 text-blue-800 text-[10px] font-bold rounded-md capitalize">
                            {selectedCattle.breed}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 mt-0.5">
                          {getGenderLabel(selectedCattle.gender, t)} • {selectedCattle.ageYears} {t('farmer:cattle.ageYears', 'Years')}
                        </p>
                      </div>
                    </div>

                    <div className="text-right text-xs">
                      <span className="text-[10px] font-bold uppercase text-slate-400 block">{t('farmer:cattle.healthStatus', 'Current Status')}</span>
                      <span className="font-bold text-slate-800 capitalize">{getStatusLabel(selectedCattle.healthStatus, t)}</span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Screening Mode Switcher */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-1.5 bg-slate-100 rounded-2xl">
            <button
              type="button"
              onClick={() => {
                setScreeningMode('image');
                setError('');
              }}
              className={`py-2.5 px-4 rounded-xl text-xs font-bold transition flex items-center justify-center space-x-2 ${
                screeningMode === 'image'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Upload className="w-4 h-4" />
              <span>{t('farmer:aiScanner.imageBasedScreening', 'Image-Based Screening')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setScreeningMode('symptom');
                setError('');
              }}
              className={`py-2.5 px-4 rounded-xl text-xs font-bold transition flex items-center justify-center space-x-2 ${
                screeningMode === 'symptom'
                  ? 'bg-white text-emerald-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <HeartPulse className="w-4 h-4" />
              <span>{t('farmer:aiScanner.symptomBasedScreening', 'Symptom-Based Health Screening')}</span>
            </button>
          </div>

          {/* Section 2: Health / Disease Image Selection OR Structured Symptom Form */}
          {screeningMode === 'image' ? (
          <div className="space-y-4 pt-4 border-t border-slate-100">
            <h3 className="text-sm font-bold text-slate-900 flex items-center space-x-2">
              <span className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-xs font-bold">2</span>
              <span>{t('farmer:aiScanner.uploadPhoto', 'Upload Disease / Health Image')} <span className="text-red-500">*</span></span>
            </h3>

            {imagePreview ? (
              <div className="space-y-2 max-w-md mx-auto">
                <div className="relative rounded-2xl overflow-hidden border-2 border-blue-500 bg-slate-900 group">
                  <img src={imagePreview} alt="Cattle health preview" className="w-full h-64 object-cover" />
                  <div className="absolute top-3 right-3 flex space-x-2">
                    <label
                      className="px-2.5 py-1.5 bg-white/90 text-slate-800 rounded-xl hover:bg-white transition shadow-md text-[11px] font-bold cursor-pointer"
                    >
                      {t('common:upload.replaceImage', 'Replace Image')}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        capture="environment"
                        onChange={handleFileChange}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={handleClearImage}
                      className="p-2 bg-red-600/90 text-white rounded-xl hover:bg-red-700 transition shadow-md"
                      title={t('common:upload.removeImage', 'Remove Image')}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="absolute bottom-3 left-3 right-3 bg-black/60 backdrop-sm p-2 rounded-xl text-white text-xs text-center font-medium">
                    {selectedCattle?.nameTag || 'Cattle'}
                    {selectedFile && ` • ${selectedFile.name} (${formatFileSize(selectedFile.size)})`}
                  </div>
                </div>
                {loading && uploadProgress > 0 && uploadProgress < 100 && (
                  <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                    <div className="bg-blue-600 h-2 transition-all" style={{ width: `${uploadProgress}%` }} />
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <label className="border-2 border-dashed border-slate-300 hover:border-blue-500 bg-slate-50 hover:bg-blue-50/50 rounded-2xl p-8 flex flex-col items-center justify-center cursor-pointer transition text-center">
                  <div className="w-12 h-12 rounded-2xl bg-blue-100 text-blue-600 flex items-center justify-center mb-3">
                    <Upload className="w-6 h-6" />
                  </div>
                  <span className="text-xs font-bold text-slate-800 block mb-1">
                    {t('farmer:aiScanner.uploadPhoto', 'Click to Upload or Capture Health Image')}
                  </span>
                  <span className="text-[11px] text-slate-500 block">
                    {t('common:upload.maxSizeHint', 'JPG, PNG, WEBP (Max 50 MB)')}
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    capture="environment"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>
              </div>
            )}
          </div>
          ) : (
            <div className="space-y-4 pt-4 border-t border-slate-100">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 flex items-center space-x-2">
                  <span className="w-6 h-6 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center text-xs font-bold">2</span>
                  <span>{t('farmer:aiScanner.symptomBasedScreening', 'Symptom-Based Health Screening')}</span>
                </h3>
                <span className="text-[11px] text-slate-500">{t('farmer:aiScanner.csvModelBadge', 'Local CSV Dataset Model')}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{t('farmer:aiScanner.cattleType', 'Cattle Type')}</label>
                  <select
                    value={symptomForm.cattle_type}
                    onChange={(e) => setSymptomForm({ ...symptomForm, cattle_type: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs text-slate-900"
                  >
                    <option value="Cow">{t('common:status.cow', 'Cow')}</option>
                    <option value="Buffalo">{t('common:status.buffalo', 'Buffalo')}</option>
                    <option value="Cattle">{t('common:labels.cattle', 'Cattle')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{t('farmer:aiScanner.ageMonths', 'Age (Months, Optional)')}</label>
                  <input
                    type="number"
                    min="0"
                    max="360"
                    placeholder="e.g. 36"
                    value={symptomForm.age_months}
                    onChange={(e) => setSymptomForm({ ...symptomForm, age_months: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{t('farmer:aiScanner.bodyTemperature', 'Body Temperature (°C, Optional)')}</label>
                  <input
                    type="number"
                    step="0.1"
                    min="34"
                    max="44"
                    placeholder="e.g. 39.5"
                    value={symptomForm.body_temperature_c}
                    onChange={(e) => setSymptomForm({ ...symptomForm, body_temperature_c: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {[
                  { key: 'appetite', label: t('farmer:aiScanner.appetite', 'Appetite'), opts: ['Unknown', 'Normal', 'Reduced', 'Absent'] },
                  { key: 'milk_production', label: t('farmer:aiScanner.milkProduction', 'Milk Production'), opts: ['Unknown', 'Normal', 'Reduced', 'Not Applicable'] },
                  { key: 'rumination', label: t('farmer:aiScanner.rumination', 'Rumination'), opts: ['Unknown', 'Normal', 'Reduced'] },
                  { key: 'fever', label: t('farmer:aiScanner.fever', 'Fever'), opts: ['Unknown', 'Absent', 'Present'] },
                  { key: 'skin_lesions', label: t('farmer:aiScanner.skinLesions', 'Skin Lesions'), opts: ['Unknown', 'Absent', 'Present'] },
                  { key: 'udder_swelling', label: t('farmer:aiScanner.udderSwelling', 'Udder Swelling'), opts: ['Unknown', 'Absent', 'Present'] },
                  { key: 'abnormal_milk', label: t('farmer:aiScanner.abnormalMilk', 'Abnormal Milk'), opts: ['Unknown', 'Absent', 'Present'] },
                  { key: 'lameness', label: t('farmer:aiScanner.lameness', 'Lameness'), opts: ['Unknown', 'Absent', 'Present'] },
                  { key: 'mouth_lesions', label: t('farmer:aiScanner.mouthLesions', 'Mouth Lesions'), opts: ['Unknown', 'Absent', 'Present'] },
                  { key: 'salivation', label: t('farmer:aiScanner.salivation', 'Salivation'), opts: ['Unknown', 'Normal', 'Excessive'] },
                  { key: 'nasal_discharge', label: t('farmer:aiScanner.nasalDischarge', 'Nasal Discharge'), opts: ['Unknown', 'Absent', 'Present'] },
                  { key: 'diarrhea', label: t('farmer:aiScanner.diarrhea', 'Diarrhea'), opts: ['Unknown', 'Absent', 'Present'] },
                  { key: 'respiratory_distress', label: t('farmer:aiScanner.respiratoryDistress', 'Respiratory Distress'), opts: ['Unknown', 'Absent', 'Present'] },
                  { key: 'abdominal_pain', label: t('farmer:aiScanner.abdominalPain', 'Abdominal Pain / Bloat'), opts: ['Unknown', 'Absent', 'Present'] },
                  { key: 'lethargy_weakness', label: t('farmer:aiScanner.lethargyWeakness', 'Lethargy / Weakness'), opts: ['Unknown', 'Absent', 'Present'] }
                ].map((field) => (
                  <div key={field.key}>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">{field.label}</label>
                    <select
                      value={symptomForm[field.key]}
                      onChange={(e) => setSymptomForm({ ...symptomForm, [field.key]: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900"
                    >
                      {field.opts.map((opt) => (
                        <option key={opt} value={opt}>{getSymptomOptionLabel(opt, t)}</option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Section 3: Observed Symptoms */}
          <div className="space-y-3 pt-4 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 flex items-center space-x-2">
                <span className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-xs font-bold">3</span>
                <span>{t('farmer:aiScanner.describeSymptoms', 'Observed Symptoms / Notes')}</span>
                <span className="text-red-500 font-bold">*</span>
              </h3>
              <span className="text-[11px] font-semibold text-red-600 bg-red-50 border border-red-200 px-2 py-0.5 rounded-full">
                {t('common:labels.required', 'Required')}
              </span>
            </div>
            <textarea
              rows="3"
              required={screeningMode === 'image'}
              placeholder={t('farmer:aiScanner.symptomsPlaceholder', 'Enter symptoms (e.g. skin rash, udder swelling, limping, fever, loss of appetite)...')}
              value={symptoms}
              onChange={(e) => {
                setSymptoms(e.target.value);
                if (error) setError('');
              }}
              className={`w-full p-3 bg-white border ${!symptoms.trim() && error && screeningMode === 'image' ? 'border-red-400 ring-1 ring-red-400' : 'border-slate-300'} rounded-xl text-xs text-slate-900 focus:ring-2 focus:ring-blue-500 outline-none`}
            />
            <p className="text-[11px] text-slate-500 flex items-center space-x-1">
              <span className="text-red-500 font-bold">*</span>
              <span>{t('farmer:aiScanner.symptomsHelp', 'Please record observed signs, behavioral changes, or affected areas to aid diagnostic accuracy.')}</span>
            </p>
          </div>

          {/* Submit Button */}
          <div className="pt-4 border-t border-slate-100 flex items-center justify-end">
            <button
              type="submit"
              disabled={loading || !selectedCattle || (screeningMode === 'image' && (!imagePreview || !symptoms.trim()))}
              className="w-full sm:w-auto px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-md transition disabled:opacity-50 flex items-center justify-center space-x-2"
            >
              {loading ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>{t('farmer:aiScanner.analyzing', 'Analyzing Health Status...')}</span>
                </>
              ) : (
                <>
                  <Scan className="w-4 h-4" />
                  <span>{t('farmer:aiScanner.startScan', 'Analyze Cattle Health')}</span>
                </>
              )}
            </button>
          </div>
        </form>
      ) : (
        /* SCREENING RESULT REPORT */
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-6">
          {/* Status Header */}
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 rounded-xl bg-green-100 text-green-700 flex items-center justify-center">
                <CheckCircle className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">{t('farmer:aiScanner.resultsTitle', 'AI Screening Completed')}</h2>
                <span className="text-xs text-slate-500">Scan ID: #{scanResult._id?.slice(-8)}</span>
              </div>
            </div>
            <span className="px-3 py-1 bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold rounded-full flex items-center space-x-1">
              <Stethoscope className="w-3.5 h-3.5 text-amber-600" />
              <span>{getStatusLabel(scanResult.veterinarianReviewStatus || 'pending_review', t)}</span>
            </span>
          </div>

          {/* Cattle Info Summary */}
          <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 flex items-center justify-between">
            <div className="flex items-center space-x-3">
              <div className="w-12 h-12 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-2xl shrink-0">
                🐄
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-blue-600 block">{t('farmer:aiScanner.selectCattle', 'Screened Cattle')}</span>
                <h3 className="text-sm font-bold text-slate-900">{selectedCattle?.nameTag}</h3>
                <p className="text-xs text-slate-500">
                  {selectedCattle?.breed} • {getGenderLabel(selectedCattle?.gender, t)} • {selectedCattle?.ageYears} {t('farmer:cattle.ageYears', 'Years')}
                </p>
              </div>
            </div>
            <div className="text-right">
              <span className="text-[10px] text-slate-400 font-bold uppercase block">{t('farmer:scanHistory.scanDate', 'Screening Date')}</span>
              <span className="text-xs font-bold text-slate-700">{new Date(scanResult.createdAt).toLocaleDateString()}</span>
            </div>
          </div>

          {/* Result Details */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              {scanResult.imageUrl ? (
                <img src={resolveImageUrl(scanResult.imageUrl)} alt="Scanned cattle" className="w-full h-64 object-cover rounded-2xl border border-slate-200" />
              ) : (
                <div className="w-full h-64 rounded-2xl border border-emerald-200 bg-emerald-50/60 flex flex-col items-center justify-center p-6 text-center space-y-2">
                  <HeartPulse className="w-10 h-10 text-emerald-600" />
                  <h4 className="text-sm font-bold text-emerald-950">
                    {t('farmer:aiScanner.symptomBasedScreening', 'Symptom-Based Health Screening')}
                  </h4>
                  <p className="text-xs text-emerald-800">
                    {t('farmer:aiScanner.csvModelResultNote', 'Evaluated using the local CSV cattle-health symptom dataset model (not image analysis).')}
                  </p>
                </div>
              )}
            </div>

            <div className="space-y-4">
              <div className="p-4 bg-blue-50/80 border border-blue-200 rounded-2xl space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] uppercase font-extrabold tracking-wider text-blue-600 block">{t('farmer:aiScanner.detectedCondition', 'Possible Disease')}</span>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-white border border-blue-200 text-blue-700">
                    {scanResult.inferenceSource === 'pytorch_model'
                      ? t('farmer:aiScanner.pytorchModel', 'PyTorch Image Model')
                      : scanResult.inferenceSource === 'tabular_csv_model'
                      ? t('farmer:aiScanner.csvModelBadge', 'CSV Symptom Model')
                      : t('farmer:aiScanner.preliminaryEngine', 'Preliminary Screening')}
                  </span>
                </div>
                <h3 className="text-lg font-extrabold text-blue-950">{scanResult.detectedCondition}</h3>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-xs text-slate-600 font-semibold">{t('farmer:aiScanner.confidence', 'Model Confidence')}:</span>
                  <span className="px-2.5 py-0.5 bg-blue-600 text-white font-bold text-xs rounded-lg">
                    {scanResult.confidence}%
                  </span>
                  <span className={`px-2.5 py-0.5 border font-bold text-xs rounded-lg ${getRiskLevel(scanResult.confidence).color}`}>
                    {scanResult.isInconclusive ? t('farmer:aiScanner.inconclusive', 'Inconclusive — Veterinary Examination Recommended') : getRiskLevel(scanResult.confidence).label}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500">
                  {t('farmer:aiScanner.confidenceNote', 'Model confidence is a preliminary screening score, not a clinically validated probability.')}
                </p>
              </div>

              {scanResult.isAmbiguous && scanResult.overlappingConditions?.length > 0 && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 space-y-1">
                  <span className="font-bold block">
                    {t('farmer:aiScanner.overlappingTitle', 'Overlapping Symptoms Across Multiple Conditions')}
                  </span>
                  <p className="text-[11px]">
                    {t('farmer:aiScanner.overlappingDesc', {
                      conditions: scanResult.overlappingConditions.join(', '),
                      defaultValue: `In the reference dataset, these symptoms overlap across: ${scanResult.overlappingConditions.join(', ')}. Veterinary examination is needed to distinguish between them.`
                    })}
                  </p>
                </div>
              )}

              <div className="space-y-2">
                <span className="text-xs font-bold text-slate-700 block">{t('farmer:aiScanner.describeSymptoms', 'Symptoms / Observations')}:</span>
                <p className="text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-200 leading-relaxed">
                  {scanResult.symptoms || '—'}
                </p>
              </div>

              <div className="space-y-2">
                <span className="text-xs font-bold text-slate-700 block">{t('farmer:aiScanner.recommendations', 'Preliminary AI Guidance')}:</span>
                <p className="text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-200 leading-relaxed">
                  {scanResult.recommendations}
                </p>
              </div>
            </div>
          </div>

          {/* Medical Disclaimer Alert (AUTHORITATIVE REQUIREMENT) */}
          <div className="p-4 bg-amber-50 border border-amber-300 text-amber-950 rounded-2xl flex items-start space-x-3 text-xs shadow-xs">
            <Info className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
            <div>
              <span className="font-bold block text-amber-900 mb-0.5">{t('farmer:aiScanner.disclaimer', 'Important Medical Disclaimer')}</span>
              <span>
                {t('farmer:aiScanner.disclaimer', 'Medical Disclaimer: AI diagnostic screening provides preliminary guidance and does not replace professional examination by a licensed veterinarian.')}
              </span>
            </div>
          </div>

          {/* Recommended Veterinarians (Phase 20) */}
          <VeterinarianRecommendations scanId={scanResult._id} conditionName={scanResult.detectedCondition} />

          {/* Action Footer */}
          <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3">
            <button
              onClick={() => {
                setScanResult(null);
                setImagePreview(null);
                setSymptoms('');
              }}
              className="w-full sm:w-auto px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition flex items-center justify-center space-x-2"
            >
              <RefreshCw className="w-4 h-4" />
              <span>{t('farmer:dashboard.scanDisease', 'Run Another Scan')}</span>
            </button>

            <div className="flex items-center space-x-2 w-full sm:w-auto">
              <Link
                to="/farmer/cattle"
                className="w-full sm:w-auto px-5 py-2.5 border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold text-xs rounded-xl transition flex items-center justify-center"
              >
                {t('farmer:cattle.title', 'Back to My Cattle')}
              </Link>
              <button
                onClick={() => navigate('/farmer/scan-history')}
                className="w-full sm:w-auto px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-xs transition flex items-center justify-center space-x-2"
              >
                <span>{t('farmer:scanHistory.title', 'View Health History')}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
