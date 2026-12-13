# Gauseva — Complete Codebase File & Flow Guide

A concise reference explaining **what each file does** and **how the application flow works** end to end.

---

## High-Level Application Flow

1. **Startup & Config:** `START_PROJECT.bat` (or `npm run dev` in `server/` & `client/`) boots the React/Vite frontend (`:5173`), Express/Node backend (`:5000` -> `server/server.js` -> `server/src/app.js` -> MongoDB Atlas), and optionally the Python FastAPI AI service (`:8000` -> `ai_service/app.py`).
2. **Authentication & RBAC:** `LoginPage.jsx` + `AuthContext.jsx` + `authService.js` call `/api/auth/*` (`authRoutes.js` -> `authController.js`), verifying OTP (`OTP.js`, `emailService.js`) or Google Sign-In (`google-auth-library`) and issuing a JWT with `roles` and `activeRole`. `ProtectedRoute.jsx` and `RoleRoute.jsx` guard frontend routes; `authMiddleware.js` and `roleMiddleware.js` guard backend routes.
3. **Cattle & AI Disease Screening:** Farmers manage cattle (`MyCattle.jsx` -> `/api/cattle`), upload up to 50 MB photos (`uploadService.js` -> `/api/uploads/image` -> GridFS `gauseva_images`), and run **Image-Based** or **CSV Symptom-Based** screening (`AIDiseaseScanner.jsx` -> `/api/disease-scans` -> `aiDiseaseService.js` -> FastAPI `/predict` or `/predict-tabular`).
4. **Geolocation & Vet Consultation:** Farmers select a recommended vet (`VeterinarianRecommendations.jsx`), optionally share GPS/manual location (`LocationPicker.jsx`), and create a `VetRequest` (`/api/vet-requests`). Assigned vets view location (`LocationDisplayCard.jsx`), accept/decline (with auto-escalation), and record clinical exam, diagnosis, prescription, and follow-up (`PendingCases.jsx` + `ClinicalWorkspaceModal.jsx`).
5. **Dairy, Medicine, Fodder & Admin:** Dairy Owners manage connected farmers, milk shifts, and 10-day settlements; Medical Providers manage inventory and fulfill orders (with 50 MB `Tesseract.js` prescription OCR in `Medicines.jsx`); Farmers trade fodder; Admins oversee users, verifications, complaints, reports, and AI dataset/model status.
6. **Localization (`i18n`):** `LanguageSwitcher.jsx` toggles `en` / `mr` in `client/src/i18n/index.js` (persisted in `localStorage`), translating all 9 JSON namespaces and dynamic backend enums via `statusMap.js`.

---

## 1. Root & Documentation Files

- `.nvmrc` — Pins the required Node.js version (`v24.15.0`).
- `.gitignore` — Excludes `node_modules`, `.env`, build outputs, `*.traineddata`, raw/split dataset images, and `.pth` weights from Git.
- `.vscode/settings.json` — Configures VS Code workspace settings and points `python.defaultInterpreterPath` to Python 3.13.
- `START_PROJECT.bat` — Windows one-click batch script to launch backend and frontend dev servers.
- `README.md` — Main repository overview, features, user roles, tech stack, and setup summary.
- `SETUP_GUIDE.md` — Step-by-step local setup guide for Node.js, MongoDB, Brevo, Google OAuth, and FastAPI AI service.
- `PROJECT_WALKTHROUGH.md` — Detailed technical architecture walkthrough across all project phases.
- `docs/PROJECT_GUIDE.md` — Academic project documentation compiled for Diploma Final Year Project evaluation.
- `phase33_website_wide_localization_report.md` — Audit report for website-wide English/Marathi localization parity (1,846 keys).
- `project_cleanup_audit.md` — Project cleanup audit listing inspected, removed, and preserved files.
- `CODEBASE_FILE_GUIDE.md` — This file: short per-file explanation and system flow guide.

---

## 2. Backend (`server/`)

### Entry, Config & Middleware
- `server/package.json` & `server/package-lock.json` — Backend dependencies (`express`, `mongoose`, `multer`, `tesseract.js`, `jsonwebtoken`, `google-auth-library`, etc.) and `npm test` script.
- `server/.env` & `server/.env.example` — Environment variables (`MONGODB_URI`, `JWT_SECRET`, `BREVO_API_KEY`, `AI_DISEASE_MODEL_URL`, etc.).
- `server/server.js` — Loads `.env` and starts the HTTP server on `PORT` (default `5000`).
- `server/src/app.js` — Initializes Express, MongoDB (`connectDB`), CORS, 50 MB JSON/URL-encoded limits, mounts all `/api/*` routes, and handles 413/JSON errors.
- `server/src/config/db.js` — Connects Mongoose to MongoDB Atlas using `MONGODB_URI`.
- `server/src/middleware/authMiddleware.js` — Verifies Bearer JWT tokens and attaches `req.user` (`id`, `role`, `roles`, `activeRole`).
- `server/src/middleware/roleMiddleware.js` — Enforces RBAC (`requireRole(...)`) against `req.user.role`.
- `server/src/seed_admin.js` — CLI utility script to seed an initial Admin user into MongoDB.
- `server/eng.traineddata` & `server/mar.traineddata` — Local Tesseract.js OCR language data caches (gitignored).

### Mongoose Models (`server/src/models/`)
- `User.js` — Multi-role user schema (`farmer`, `dairyOwner`, `veterinarian`, `medicalProvider`, `admin`), verification fields, and `savedLocation`.
- `OTP.js` — Stores SHA-256 hashed 6-digit OTPs with TTL expiration and attempt tracking.
- `Cattle.js` — Farmer-owned cattle profiles (`nameTag`, `breed`, `gender`, `ageYears`, `healthStatus`, `imageUrl`, `lastHealthCheck`).
- `DiseaseScan.js` — Stores image or symptom AI screening results (`screeningMode`, `symptomDetails`, `detectedCondition`, `isInconclusive`, `isAmbiguous`, `overlappingConditions`, `modelVersion`, `datasetVersion`, vet review timeline).
- `VetRequest.js` — Consultation lifecycle (`pending` -> `accepted` -> `examination` -> `diagnosed` -> `prescription_created` -> `completed` / `rejected` / `escalated`), `farmerLocation` snapshot + consent, clinical exam, diagnosis, Rx, and follow-up.
- `DairyFarmerConnection.js` — Links farmers and dairy owners (`pending`, `approved`, `rejected`, `disconnected`).
- `MilkCollection.js` — Daily morning/evening cow/buffalo milk logs (liters, FAT %, SNF %, rate, total amount, settlement link).
- `Payment.js` — Dairy-to-farmer payout settlement records across unpaid milk collections.
- `Medicine.js` — Medical provider inventory catalog (name, generic name, category, price, stock, unit, availability).
- `MedicineRequest.js` — Farmer medicine order workflow (`requested` -> `accepted` -> `packed` -> `ready` -> `fulfilled` / `cancelled` / `rejected`).
- `FodderListing.js` — Farmer-to-farmer fodder marketplace listings with price, quantity, photo, and moderation status.
- `Complaint.js` — User dispute/support tickets and admin resolution notes.

### Routes & Controllers (`server/src/routes/` & `server/src/controllers/`)
- `authRoutes.js` & `authController.js` — Email/phone check, registration, OTP request/verify, Google Sign-In, `getMe`, `switchRole`, and `PUT /api/auth/location`.
- `cattleRoutes.js` & `cattleController.js` — Farmer cattle CRUD and ownership-protected health record retrieval.
- `diseaseScanRoutes.js` & `diseaseScanController.js` — Creates image/symptom AI scans, fetches farmer scan history, and ranks recommended veterinarians.
- `vetRequestRoutes.js` & `vetRequestController.js` — Creates vet requests with location consent, handles accept/reject/auto-escalation, location consent revocation, and 4-stage clinical case updates.
- `veterinarianRoutes.js` — Veterinarian case queue (`/cases`) and review endpoints (backed by `diseaseScanController.js`).
- `dairyFarmerRoutes.js` & `dairyFarmerController.js` — Farmer-dairy connection requests, approvals, and connected farmer listings.
- `milkCollectionRoutes.js` & `milkCollectionController.js` — Logs milk shifts, enforces duplicate-shift protection, and generates 10-day billing summaries.
- `paymentRoutes.js` & `paymentController.js` — Previews unpaid milk collections, records settlements, and tracks farmer payout receipts.
- `reportRoutes.js` & `reportController.js` — Aggregates date-filtered analytics for farmers, dairy owners, and admins.
- `medicineRoutes.js` & `medicineController.js` — Medicine inventory CRUD, stock updates, and 50 MB multipart/Base64 prescription OCR matching.
- `medicineRequestRoutes.js` & `medicineRequestController.js` — Creates medicine orders, atomically deducts/restores stock, and updates fulfillment status.
- `fodderListingRoutes.js` & `fodderListingController.js` — Fodder listing CRUD, marketplace browsing, and status updates.
- `complaintRoutes.js` & `complaintController.js` — Submits and lists user complaints.
- `adminRoutes.js` & `adminController.js` — System overview stats, user status/verification, cattle/vet/medicine/fodder/complaint moderation, and `GET /api/admin/ai-dataset-info`.
- `uploadRoutes.js` & `uploadController.js` — Streams up to 50 MB images via `multer` into MongoDB GridFS (`POST/GET/DELETE /api/uploads/image`).

### Services & Utilities (`server/src/services/` & `server/src/utils/`)
- `aiDiseaseService.js` — Calls FastAPI `/predict` (`analyzeCattleImage`) and `/predict-tabular` (`analyzeCattleSymptoms`) with safe offline inconclusive fallbacks.
- `emailService.js` — Sends OTP emails via Brevo HTTP API (with dev console fallback when unconfigured).
- `prescriptionOcrService.js` — Validates image magic bytes (up to 50 MB), runs `Tesseract.js` OCR, parses medicine lines, and matches inventory via Levenshtein similarity.
- `imageValidation.js` — Validates JPEG/PNG/WEBP magic bytes on disk and enforces the 50 MB per-image size limit.
- `locationUtils.js` — Validates latitude/longitude bounds, sanitizes manual addresses, and redacts coordinates when consent is revoked.
- `otpUtils.js` — Generates 6-digit OTPs, SHA-256 hashes them, and performs timing-safe comparisons.
- `phoneUtils.js` — Normalizes Indian mobile numbers and email identities.

### Backend Tests (`server/test/`)
- `datasetAndAi.test.js` — Tests dataset manifest, label mapping, CSV validity, `LogisticRegression` evaluation report, `DiseaseScan` symptom mode, and offline fallback.
- `imageUpload50mb.test.js` — Tests 50 MB size limit, magic-byte validation, executable/PDF rejection, and OCR buffer limits.
- `locationSharing.test.js` — Tests manual/GPS location validation, invalid coordinate rejection, consent redaction, and schema compatibility.
- `prescriptionOcr.test.js` — Tests pixel-driven OCR extraction, magic-byte checks, fuzzy inventory matching, and blank-image safety.
- `regression.test.js` — Tests User/Cattle schemas, admin registration protection, stock transitions, and multi-word medicine matching.

---

## 3. Frontend (`client/`)

### Config, Entry & Styles
- `client/package.json` & `client/package-lock.json` — Frontend dependencies (`react`, `react-router-dom`, `axios`, `i18next`, `react-i18next`, `lucide-react`, `tailwindcss`) and scripts.
- `client/vite.config.js` — Vite + React + Tailwind v4 config with `/api` proxy to `http://localhost:5000`.
- `client/eslint.config.js` — ESLint rules for React hooks and refresh.
- `client/.env` & `client/.env.example` — Frontend env config (`VITE_GOOGLE_CLIENT_ID`).
- `client/index.html` — Root HTML document loading Google Identity Services and `src/main.jsx`.
- `client/public/favicon.svg` — Application favicon.
- `client/README.md` — Default Vite + React template readme.
- `client/src/index.css` — Tailwind v4 import, light-theme base styles, custom scrollbars, and Devanagari (`:lang(mr)`) typography rules.
- `client/src/main.jsx` — Mounts React app, initializes `i18n`, and wraps with `AuthProvider`.
- `client/src/App.jsx` — Defines all React Router routes wrapped in `ErrorBoundary`, `ProtectedRoute`, `RoleRoute`, and `DashboardLayout`.

### Auth, Context & Localization
- `client/src/context/AuthContext.jsx` — Manages JWT session, active user/role state, login, logout, and role switching.
- `client/src/components/LoginPage.jsx` — OTP login, Google Sign-In, multi-role selection, and registration form.
- `client/src/components/ProtectedRoute.jsx` — Redirects unauthenticated users to `/login`.
- `client/src/components/RoleRoute.jsx` — Restricts routes to authorized `activeRole` values.
- `client/src/pages/DashboardRedirect.jsx` — Redirects `/` or `/dashboard` to the active role's dashboard.
- `client/src/i18n/index.js` — Configures `i18next` with 9 EN/MR namespaces and `localStorage` persistence (`gauseva_language`).
- `client/src/i18n/statusMap.js` — Maps backend enums (`status`, `roles`, `session`, `gender`, `animalType`, `disease`, `datePresets`) to localized labels.
- `client/src/i18n/locales/en/*.json` & `client/src/i18n/locales/mr/*.json` — 9 synchronized English & Marathi JSON translation files (`admin`, `auth`, `common`, `complaints`, `dairyOwner`, `farmer`, `medicalProvider`, `validation`, `veterinarian`; 1,846 keys each).

### Shared & Layout Components (`client/src/components/`)
- `layout/DashboardLayout.jsx`, `Header.jsx`, `Sidebar.jsx`, `MobileNavigation.jsx` — Responsive shell with role navigation, `LanguageSwitcher`, and role switcher.
- `common/BackButton.jsx` — Smart back navigation with role-dashboard fallback.
- `common/LanguageSwitcher.jsx` — Toggles English / मराठी immediately.
- `common/LocationPicker.jsx` — Farmer GPS/manual/saved location selector with explicit consent checkbox.
- `common/LocationDisplayCard.jsx` — Displays farmer location and validated OpenStreetMap **View on Map** link for authorized vets.
- `common/PageHeader.jsx`, `SectionCard.jsx`, `StatCard.jsx`, `EmptyState.jsx`, `ErrorBoundary.jsx` — Reusable UI layout and error-handling primitives.
- `farmer/VeterinarianRecommendations.jsx` — Displays ranked vets for a scan and opens the consultation request modal with `LocationPicker`.
- `farmer/FarmerCaseDetailModal.jsx` — Shows full vet diagnosis, clinical exam, prescription, and follow-up details to the farmer.
- `farmer/PrescriptionProcurementModal.jsx` — Lets farmers request matched medicines directly from medical stores.
- `veterinarian/ClinicalWorkspaceModal.jsx` — 6-tab vet workspace (Overview + Farmer Location, Clinical Exam, Diagnosis, Prescription, Follow-up, Timeline).

### Role Pages & Dashboards (`client/src/pages/`)
- **Dashboards:** `FarmerDashboard.jsx`, `DairyOwnerDashboard.jsx`, `VeterinarianDashboard.jsx`, `MedicalProviderDashboard.jsx`, `AdminDashboard.jsx` (includes AI Dataset & Model Status card).
- **Farmer:** `MyCattle.jsx` (cattle CRUD + 50 MB upload), `AIDiseaseScanner.jsx` (Image + CSV Symptom screening), `ScanHistory.jsx`, `FarmerVetRequests.jsx`, `DairyConnections.jsx`, `MilkCollections.jsx` (10-day cycles), `Payments.jsx`, `Reports.jsx`, `Medicines.jsx` (catalog + 50 MB OCR), `MedicineRequests.jsx`, `FodderMarketplace.jsx` (listings + 50 MB upload).
- **Dairy Owner:** `dairy/ConnectedFarmers.jsx`, `dairy/MilkCollection.jsx`, `dairy/Payments.jsx`, `dairy/Reports.jsx`.
- **Veterinarian:** `veterinarian/PendingCases.jsx` (incoming requests with `LocationDisplayCard` + case queue), `veterinarian/CaseDetailModal.jsx`.
- **Medical Provider:** `medical/Inventory.jsx`, `medical/MedicineRequests.jsx`.
- **Admin & Shared:** `admin/Reports.jsx`, `common/Complaints.jsx`.

### Frontend Services, Scripts & Tests
- `client/src/services/*.js` — API client wrappers (`adminService`, `authService`, `cattleService`, `complaintService`, `dairyFarmerService`, `diseaseScanService`, `fodderListingService`, `medicineRequestService`, `medicineService`, `milkCollectionService`, `paymentService`, `reportService`, `uploadService`, `veterinarianService`, `vetRequestService`).
- `client/scripts/*.cjs` & `audit_report.json` — Historical localization helper/audit scripts used during i18n migration.
- `client/test/localization.test.js`, `navigation.test.js`, `statusMap.test.js` — Automated client test suite (22 tests) checking EN/MR key parity, JSX key resolution, BackButton logic, and `statusMap` helpers.

---

## 4. Python AI Microservice & Datasets (`ai_service/` & `dataset/`)

- `ai_service/app.py` — FastAPI service exposing `/health`, `/model-info`, `/predict` (PyTorch CNN image screening), and `/predict-tabular` (`LogisticRegression` CSV symptom screening with `0.30` inconclusive threshold & conflict ambiguity detection).
- `ai_service/requirements.txt` — Python dependencies (`fastapi`, `uvicorn`, `torch`, `pillow`, `numpy`, `pandas`, `scikit-learn`, `joblib`).
- `ai_service/models/cattle_health_tabular_model.joblib` — Trained `LogisticRegression` pipeline (`gauseva-tabular-logreg-v2.0`) with embedded `conflict_map`.
- `dataset/README.md` — Documents image & CSV dataset sources, licenses, folder structure, and training commands.
- `dataset/cattle_health_dataset.csv` — Local 448-record deduplicated cattle-health CSV dataset across 26 disease classes.
- `dataset/metadata/dataset_manifest.json` & `label_mapping.json` — Image dataset provenance/licenses and label-to-recommendation mappings.
- `dataset/metadata/csv_dataset_report.json` — Validation report (`448` valid records, `26` classes, `187` distinct symptom profiles).
- `dataset/metadata/conflicting_profiles_report.json` — Documents the `25` conflicting 15-symptom signatures (`127` records).
- `dataset/metadata/tabular_evaluation_report.json` — 5-fold `GroupKFold` CV selection & held-out test metrics (`0.8193` accuracy, `0.8042` weighted F1).
- `dataset/metadata/phase31_audit_report.md` & `phase32_model_reliability_report.md` — Detailed dataset quality, leakage, baseline, and reliability audit reports.
- `dataset/scripts/build_csv_dataset.py` — Builds and deduplicates `cattle_health_dataset.csv`.
- `dataset/scripts/validate_csv_dataset.py` — Validates CSV schema, ranges, duplicates, and outputs `csv_dataset_report.json`.
- `dataset/scripts/train_tabular_model.py` — Performs `GroupKFold` CV model selection, trains `LogisticRegression`, and saves `.joblib` + `tabular_evaluation_report.json`.
- `dataset/scripts/download_dataset.py`, `prepare_dataset.py`, `train_model.py` — Acquisition, SHA-256 deduplicated splitting, and PyTorch CNN training scripts for the image dataset.
