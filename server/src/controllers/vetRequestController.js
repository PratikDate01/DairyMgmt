import VetRequest from '../models/VetRequest.js';
import DiseaseScan from '../models/DiseaseScan.js';
import Cattle from '../models/Cattle.js';
import User from '../models/User.js';
import { sanitizeAndValidateLocation, applyLocationConsentPrivacy } from '../utils/locationUtils.js';

/**
 * Helper function to select the next suitable veterinarian using Phase 20 recommendation scoring
 */
export const findNextEligibleVeterinarian = async (scan, attemptedVetIds = []) => {
  try {
    const attemptedStrings = attemptedVetIds.map(id => (id ? id.toString() : ''));

    // Find active users with veterinarian role excluding attempted vets
    const candidateVets = await User.find({
      isActive: true,
      _id: { $nin: attemptedStrings },
      $or: [{ roles: 'veterinarian' }, { role: 'veterinarian' }]
    }).select('name phone email specialization expertise availability clinicName roles role');

    if (!candidateVets || candidateVets.length === 0) {
      return null;
    }

    const detectedCondition = scan?.detectedCondition || 'General Health Condition';
    const conditionLower = detectedCondition.toLowerCase();
    const confidence = scan?.confidence || 75;

    // Score candidates using Phase 20 criteria (Max Score: 100)
    const ranked = candidateVets.map((vet) => {
      let score = 10; // Base suitability
      const spec = vet.specialization || 'Large Animal & Cattle Specialist';
      const exp = vet.expertise && vet.expertise.length > 0 ? vet.expertise : ['Cattle Health', 'General Diagnostics'];
      const avail = vet.availability || 'available';

      const specMatch = spec.toLowerCase().includes(conditionLower) || conditionLower.split(' ').some(w => w.length > 3 && spec.toLowerCase().includes(w));
      const expMatch = exp.some(item => item.toLowerCase().includes(conditionLower) || conditionLower.split(' ').some(w => w.length > 3 && item.toLowerCase().includes(w)));
      if (specMatch || expMatch) score += 40;

      if (avail === 'available') score += 30;

      if (confidence >= 80 || conditionLower.includes('mastitis') || conditionLower.includes('critical')) {
        score += 20;
      }

      score = Math.min(100, Math.max(0, score));
      return { vet, score };
    });

    ranked.sort((a, b) => b.score - a.score);
    return ranked[0].vet;
  } catch (err) {
    console.error('Error finding next eligible veterinarian:', err);
    return null;
  }
};

/**
 * @desc    Create a new veterinarian consultation request from farmer
 * @route   POST /api/vet-requests
 * @access  Private (Farmer, Admin)
 */
export const createVetRequest = async (req, res) => {
  try {
    const {
      veterinarianId,
      diseaseScanId,
      farmerMessage = '',
      shareLocation = false,
      useSavedLocation = false,
      saveToProfile = false,
      farmerLocation = null
    } = req.body;

    if (!veterinarianId || !diseaseScanId) {
      return res.status(400).json({
        success: false,
        message: 'Veterinarian selection and disease scan reference are required.'
      });
    }

    // Load DiseaseScan & verify existence
    const scan = await DiseaseScan.findById(diseaseScanId).populate('cattle');
    if (!scan) {
      return res.status(404).json({
        success: false,
        message: 'Disease scan record not found.'
      });
    }

    // Ownership Verification: Scan must belong to the authenticated farmer
    if (req.user.role === 'farmer' && scan.farmer.toString() !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. You do not have permission to request consultation for cattle belonging to another farmer.'
      });
    }

    // Load & verify target Veterinarian user
    const targetVet = await User.findById(veterinarianId);
    if (!targetVet || !targetVet.isActive) {
      return res.status(404).json({
        success: false,
        message: 'Selected veterinarian account not found or is currently inactive.'
      });
    }

    const vetRoles = targetVet.roles && targetVet.roles.length > 0 ? targetVet.roles : [targetVet.role];
    if (!vetRoles.includes('veterinarian')) {
      return res.status(400).json({
        success: false,
        message: 'Selected user is not registered as a veterinarian.'
      });
    }

    // Duplicate Request Protection: Check if a pending request already exists for this scan and vet
    const existingPending = await VetRequest.findOne({
      farmer: req.user.id,
      veterinarian: veterinarianId,
      diseaseScan: diseaseScanId,
      status: 'pending'
    });

    if (existingPending) {
      return res.status(400).json({
        success: false,
        message: `A consultation request to Dr. ${targetVet.name} is already pending for this health screening.`
      });
    }

    // Derive fields server-side from authoritative DiseaseScan record
    const riskLevel = scan.confidence >= 88 ? 'High' : scan.confidence >= 80 ? 'Moderate' : 'Low';

    // Handle explicit farmer location sharing & consent snapshot
    let locationSnapshot = {
      consentGranted: false,
      locationSource: 'none'
    };

    if (shareLocation) {
      let sourceLoc = farmerLocation;
      if (useSavedLocation && !sourceLoc) {
        const farmerDoc = await User.findById(req.user.id).select('savedLocation');
        sourceLoc = farmerDoc?.savedLocation ? { ...farmerDoc.savedLocation.toObject?.() || farmerDoc.savedLocation, locationSource: 'saved' } : null;
      }

      try {
        const validated = sanitizeAndValidateLocation({
          ...(sourceLoc || {}),
          consentGranted: true
        });
        if (!validated) {
          return res.status(400).json({
            success: false,
            message: 'Location details are required when location sharing is enabled.'
          });
        }
        locationSnapshot = validated;

        if (saveToProfile && !useSavedLocation) {
          await User.findByIdAndUpdate(req.user.id, {
            $set: {
              savedLocation: {
                village: validated.village,
                locality: validated.locality,
                taluka: validated.taluka,
                district: validated.district,
                state: validated.state,
                postalCode: validated.postalCode,
                address: validated.address,
                landmark: validated.landmark,
                latitude: validated.latitude,
                longitude: validated.longitude,
                locationSource: validated.locationSource,
                updatedAt: new Date()
              }
            }
          });
        }
      } catch (locErr) {
        return res.status(400).json({
          success: false,
          message: locErr.message || 'Invalid location details.'
        });
      }
    }

    const newRequest = new VetRequest({
      farmer: req.user.id,
      veterinarian: targetVet._id,
      cattle: scan.cattle._id || scan.cattle,
      diseaseScan: scan._id,
      symptoms: scan.symptoms || '',
      aiCondition: scan.detectedCondition || 'General Health Concern',
      riskLevel: riskLevel,
      farmerMessage: farmerMessage.trim(),
      farmerLocation: locationSnapshot,
      status: 'pending',
      requestedAt: new Date()
    });

    await newRequest.save();

    // Update DiseaseScan record linking target veterinarian
    scan.veterinarian = targetVet._id;
    scan.veterinarianReviewStatus = 'under_review';
    scan.timeline.push({
      status: 'VET_REQUESTED',
      notes: `Consultation request sent to Dr. ${targetVet.name}`,
      updatedBy: req.user.id,
      timestamp: new Date()
    });
    await scan.save();

    const populatedRequest = await VetRequest.findById(newRequest._id)
      .populate('farmer', 'name phone email')
      .populate('veterinarian', 'name phone email specialization clinicName availability')
      .populate('cattle', 'nameTag breed gender ageYears imageUrl')
      .populate('diseaseScan', 'imageUrl detectedCondition confidence symptoms recommendations')
      .populate('escalationHistory.veterinarian', 'name phone email specialization clinicName');

    return res.status(201).json({
      success: true,
      message: `Consultation request sent successfully to Dr. ${targetVet.name}.`,
      data: populatedRequest
    });

  } catch (error) {
    console.error('Error creating vet request:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to submit veterinarian request. ' + error.message
    });
  }
};

/**
 * @desc    Get all consultation requests submitted by the logged-in farmer
 * @route   GET /api/vet-requests/farmer
 * @access  Private (Farmer, Admin)
 */
export const getFarmerRequests = async (req, res) => {
  try {
    const filter = req.user.role === 'admin' ? {} : { farmer: req.user.id };

    const requests = await VetRequest.find(filter)
      .populate('farmer', 'name phone email')
      .populate('veterinarian', 'name phone email specialization clinicName availability')
      .populate('cattle', 'nameTag breed gender ageYears imageUrl')
      .populate('diseaseScan', 'imageUrl detectedCondition confidence symptoms recommendations')
      .populate('escalationHistory.veterinarian', 'name phone email specialization clinicName')
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: requests.length,
      data: requests
    });
  } catch (error) {
    console.error('Error fetching farmer vet requests:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve your veterinarian requests.'
    });
  }
};

/**
 * @desc    Get incoming consultation requests assigned to the logged-in veterinarian
 * @route   GET /api/vet-requests/veterinarian
 * @access  Private (Veterinarian, Admin)
 */
export const getVeterinarianRequests = async (req, res) => {
  try {
    const filter = req.user.role === 'admin' ? {} : { veterinarian: req.user.id };
    if (req.query.status && req.query.status !== 'all') {
      filter.status = req.query.status;
    }

    const requests = await VetRequest.find(filter)
      .populate('farmer', 'name phone email')
      .populate('veterinarian', 'name phone email specialization clinicName availability')
      .populate('cattle', 'nameTag breed gender ageYears imageUrl healthStatus')
      .populate('diseaseScan', 'imageUrl detectedCondition confidence symptoms recommendations')
      .populate('escalationHistory.veterinarian', 'name phone email specialization clinicName')
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: requests.length,
      data: requests.map(applyLocationConsentPrivacy)
    });
  } catch (error) {
    console.error('Error fetching vet incoming requests:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve incoming consultation requests.'
    });
  }
};

/**
 * @desc    Get single VetRequest detail
 * @route   GET /api/vet-requests/:id
 * @access  Private (Farmer, Veterinarian, Admin)
 */
export const getVetRequestById = async (req, res) => {
  try {
    const vetReq = await VetRequest.findById(req.params.id)
      .populate('farmer', 'name phone email')
      .populate('veterinarian', 'name phone email specialization clinicName availability')
      .populate('cattle', 'nameTag breed gender ageYears imageUrl healthStatus')
      .populate('diseaseScan', 'imageUrl detectedCondition confidence symptoms recommendations')
      .populate('escalationHistory.veterinarian', 'name phone email specialization clinicName');

    if (!vetReq) {
      return res.status(404).json({
        success: false,
        message: 'Veterinarian request record not found.'
      });
    }

    // Security check: Must belong to farmer or veterinarian or admin
    if (
      req.user.role === 'farmer' && vetReq.farmer._id.toString() !== req.user.id
    ) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. You do not have access to view this request.'
      });
    }

    if (
      req.user.role === 'veterinarian' && vetReq.veterinarian._id.toString() !== req.user.id
    ) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. You cannot view consultation requests assigned to another veterinarian.'
      });
    }

    return res.status(200).json({
      success: true,
      data: applyLocationConsentPrivacy(vetReq)
    });
  } catch (error) {
    console.error('Error fetching vet request detail:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch request details.'
    });
  }
};

/**
 * @desc    Update or revoke farmer location sharing consent for a specific veterinary request
 * @route   PATCH /api/vet-requests/:id/location-consent
 * @access  Private (Farmer, Admin)
 */
export const updateVetRequestLocationConsent = async (req, res) => {
  try {
    const vetReq = await VetRequest.findById(req.params.id);
    if (!vetReq) {
      return res.status(404).json({
        success: false,
        message: 'Veterinarian request record not found.'
      });
    }

    if (req.user.role === 'farmer' && vetReq.farmer.toString() !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. You can only manage location consent for your own requests.'
      });
    }

    const { consentGranted, farmerLocation } = req.body || {};
    if (consentGranted === false) {
      vetReq.farmerLocation = {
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
        sharedAt: vetReq.farmerLocation?.sharedAt || null,
        consentRevokedAt: new Date()
      };
    } else if (consentGranted === true) {
      const validated = sanitizeAndValidateLocation({
        ...(farmerLocation || {}),
        consentGranted: true
      });
      vetReq.farmerLocation = {
        ...validated,
        consentRevokedAt: null
      };
    } else {
      return res.status(400).json({
        success: false,
        message: 'consentGranted boolean is required.'
      });
    }

    await vetReq.save();

    return res.status(200).json({
      success: true,
      message: consentGranted
        ? 'Location sharing enabled for this consultation.'
        : 'Location sharing consent revoked for this consultation.',
      data: applyLocationConsentPrivacy(vetReq)
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error.message || 'Failed to update location sharing consent.'
    });
  }
};

/**
 * @desc    Accept a consultation request by Veterinarian
 * @route   PATCH /api/vet-requests/:id/accept
 * @access  Private (Veterinarian, Admin)
 */
export const acceptVetRequest = async (req, res) => {
  try {
    const vetReq = await VetRequest.findById(req.params.id);

    if (!vetReq) {
      return res.status(404).json({
        success: false,
        message: 'Veterinarian request record not found.'
      });
    }

    // Security check: Veterinarian can only accept requests assigned to them
    if (req.user.role === 'veterinarian' && vetReq.veterinarian.toString() !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. You cannot accept a consultation request assigned to another veterinarian.'
      });
    }

    vetReq.status = 'accepted';
    vetReq.respondedAt = new Date();

    if (!vetReq.clinicalTimeline || vetReq.clinicalTimeline.length === 0) {
      vetReq.clinicalTimeline = [];
    }
    vetReq.clinicalTimeline.push({
      stage: 'ACCEPTED',
      title: 'Consultation Request Accepted',
      notes: `Consultation request accepted by Dr. ${req.user.name || 'Veterinarian'}`,
      performedBy: req.user.id,
      timestamp: new Date()
    });

    await vetReq.save();

    // Update DiseaseScan timeline
    const scan = await DiseaseScan.findById(vetReq.diseaseScan);
    if (scan) {
      scan.veterinarianReviewStatus = 'under_review';
      scan.timeline.push({
        status: 'VET_ACCEPTED',
        notes: `Consultation request accepted by Dr. ${req.user.name || 'Veterinarian'}`,
        updatedBy: req.user.id,
        timestamp: new Date()
      });
      await scan.save();
    }

    const updated = await VetRequest.findById(vetReq._id)
      .populate('farmer', 'name phone email')
      .populate('veterinarian', 'name phone email specialization clinicName availability')
      .populate('cattle', 'nameTag breed gender ageYears imageUrl healthStatus')
      .populate('diseaseScan', 'imageUrl detectedCondition confidence symptoms recommendations')
      .populate('escalationHistory.veterinarian', 'name phone email specialization clinicName');

    return res.status(200).json({
      success: true,
      message: 'Consultation request accepted successfully.',
      data: updated
    });
  } catch (error) {
    console.error('Error accepting vet request:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to accept consultation request.'
    });
  }
};

/**
 * @desc    Record clinical examination findings
 * @route   PATCH /api/vet-requests/:id/examination
 * @access  Private (Veterinarian, Admin)
 */
export const saveClinicalExamination = async (req, res) => {
  try {
    const { observations = '', physicalSymptoms = '', temperature = '', appetite = '', additionalNotes = '' } = req.body;
    const vetReq = await VetRequest.findById(req.params.id);

    if (!vetReq) {
      return res.status(404).json({ success: false, message: 'Veterinarian request record not found.' });
    }

    if (req.user.role === 'veterinarian' && vetReq.veterinarian.toString() !== req.user.id) {
      return res.status(403).json({ success: false, message: 'Forbidden. You cannot edit clinical records assigned to another veterinarian.' });
    }

    vetReq.clinicalExamination = {
      observations: observations.trim(),
      physicalSymptoms: physicalSymptoms.trim(),
      temperature: temperature.trim(),
      appetite: appetite.trim(),
      additionalNotes: additionalNotes.trim(),
      examinedAt: new Date()
    };

    if (['accepted', 'pending'].includes(vetReq.status)) {
      vetReq.status = 'examination';
    }

    vetReq.clinicalTimeline.push({
      stage: 'EXAMINATION',
      title: 'Clinical Examination Recorded',
      notes: observations || physicalSymptoms || 'Clinical examination findings saved by veterinarian.',
      performedBy: req.user.id,
      timestamp: new Date()
    });

    await vetReq.save();

    const updated = await VetRequest.findById(vetReq._id)
      .populate('farmer', 'name phone email')
      .populate('veterinarian', 'name phone email specialization clinicName availability')
      .populate('cattle', 'nameTag breed gender ageYears imageUrl healthStatus')
      .populate('diseaseScan', 'imageUrl detectedCondition confidence symptoms recommendations')
      .populate('escalationHistory.veterinarian', 'name phone email specialization clinicName');

    return res.status(200).json({
      success: true,
      message: 'Clinical examination findings saved successfully.',
      data: updated
    });
  } catch (error) {
    console.error('Error saving clinical examination:', error);
    return res.status(500).json({ success: false, message: 'Failed to save clinical examination findings.' });
  }
};

/**
 * @desc    Record Veterinarian Final Diagnosis
 * @route   PATCH /api/vet-requests/:id/diagnosis
 * @access  Private (Veterinarian, Admin)
 */
export const saveFinalDiagnosis = async (req, res) => {
  try {
    const { diagnosis = '', notes = '', severity = 'Moderate', treatmentAdvice = '', additionalAdvice = '' } = req.body;

    if (!diagnosis || !diagnosis.trim()) {
      return res.status(400).json({ success: false, message: 'Veterinarian final diagnosis is required.' });
    }

    const vetReq = await VetRequest.findById(req.params.id);
    if (!vetReq) {
      return res.status(404).json({ success: false, message: 'Veterinarian request record not found.' });
    }

    if (req.user.role === 'veterinarian' && vetReq.veterinarian.toString() !== req.user.id) {
      return res.status(403).json({ success: false, message: 'Forbidden. You cannot enter diagnosis for a case assigned to another veterinarian.' });
    }

    vetReq.finalDiagnosis = {
      diagnosis: diagnosis.trim(),
      notes: notes.trim(),
      severity: severity || 'Moderate',
      treatmentAdvice: treatmentAdvice.trim(),
      additionalAdvice: additionalAdvice.trim(),
      diagnosedAt: new Date()
    };

    vetReq.status = 'diagnosed';

    vetReq.clinicalTimeline.push({
      stage: 'DIAGNOSIS',
      title: 'Veterinarian Final Diagnosis Confirmed',
      notes: `Final Diagnosis: ${diagnosis.trim()}`,
      performedBy: req.user.id,
      timestamp: new Date()
    });

    await vetReq.save();

    // Sync diagnosis notes to DiseaseScan
    const scan = await DiseaseScan.findById(vetReq.diseaseScan);
    if (scan) {
      scan.veterinarianNotes = notes.trim() || `Final Doctor Diagnosis: ${diagnosis.trim()}`;
      scan.veterinarianRecommendation = treatmentAdvice.trim() || additionalAdvice.trim() || 'Follow doctor clinical advice.';
      scan.veterinarianReviewStatus = 'under_review';
      scan.timeline.push({
        status: 'VET_DIAGNOSED',
        notes: `Doctor Final Diagnosis: ${diagnosis.trim()}`,
        updatedBy: req.user.id,
        timestamp: new Date()
      });
      await scan.save();
    }

    const updated = await VetRequest.findById(vetReq._id)
      .populate('farmer', 'name phone email')
      .populate('veterinarian', 'name phone email specialization clinicName availability')
      .populate('cattle', 'nameTag breed gender ageYears imageUrl healthStatus')
      .populate('diseaseScan', 'imageUrl detectedCondition confidence symptoms recommendations')
      .populate('escalationHistory.veterinarian', 'name phone email specialization clinicName');

    return res.status(200).json({
      success: true,
      message: 'Veterinarian final diagnosis saved successfully.',
      data: updated
    });
  } catch (error) {
    console.error('Error saving final diagnosis:', error);
    return res.status(500).json({ success: false, message: 'Failed to save final diagnosis.' });
  }
};

/**
 * @desc    Issue / Save Prescription
 * @route   PATCH /api/vet-requests/:id/prescription
 * @access  Private (Veterinarian, Admin)
 */
export const savePrescription = async (req, res) => {
  try {
    const { medicines = [], generalInstructions = '', dietaryAdvice = '' } = req.body;
    const vetReq = await VetRequest.findById(req.params.id);

    if (!vetReq) {
      return res.status(404).json({ success: false, message: 'Veterinarian request record not found.' });
    }

    if (req.user.role === 'veterinarian' && vetReq.veterinarian.toString() !== req.user.id) {
      return res.status(403).json({ success: false, message: 'Forbidden. You cannot create a prescription for a case assigned to another veterinarian.' });
    }

    const formattedMedicines = medicines
      .filter(m => m && m.medicineName && m.medicineName.trim())
      .map(m => ({
        medicineName: m.medicineName.trim(),
        dosage: (m.dosage || '').trim(),
        frequency: (m.frequency || '').trim(),
        duration: (m.duration || '').trim(),
        instructions: (m.instructions || '').trim()
      }));

    vetReq.prescription = {
      medicines: formattedMedicines,
      generalInstructions: generalInstructions.trim(),
      dietaryAdvice: dietaryAdvice.trim(),
      prescribedAt: new Date()
    };

    vetReq.status = 'prescription_created';

    vetReq.clinicalTimeline.push({
      stage: 'PRESCRIPTION',
      title: 'Prescription Issued',
      notes: `${formattedMedicines.length} medicine(s) prescribed with treatment instructions.`,
      performedBy: req.user.id,
      timestamp: new Date()
    });

    await vetReq.save();

    const updated = await VetRequest.findById(vetReq._id)
      .populate('farmer', 'name phone email')
      .populate('veterinarian', 'name phone email specialization clinicName availability')
      .populate('cattle', 'nameTag breed gender ageYears imageUrl healthStatus')
      .populate('diseaseScan', 'imageUrl detectedCondition confidence symptoms recommendations')
      .populate('escalationHistory.veterinarian', 'name phone email specialization clinicName');

    return res.status(200).json({
      success: true,
      message: 'Prescription issued and saved successfully.',
      data: updated
    });
  } catch (error) {
    console.error('Error saving prescription:', error);
    return res.status(500).json({ success: false, message: 'Failed to save prescription.' });
  }
};

/**
 * @desc    Save Follow-Up Advice & Complete Case
 * @route   PATCH /api/vet-requests/:id/follow-up
 * @access  Private (Veterinarian, Admin)
 */
export const saveFollowUpAndComplete = async (req, res) => {
  try {
    const { required = false, date = null, instructions = '', notes = '', completeCase = false } = req.body;
    const vetReq = await VetRequest.findById(req.params.id);

    if (!vetReq) {
      return res.status(404).json({ success: false, message: 'Veterinarian request record not found.' });
    }

    if (req.user.role === 'veterinarian' && vetReq.veterinarian.toString() !== req.user.id) {
      return res.status(403).json({ success: false, message: 'Forbidden. You cannot update follow-up advice for a case assigned to another veterinarian.' });
    }

    const isReq = Boolean(required);
    vetReq.followUp = {
      required: isReq,
      date: date ? new Date(date) : null,
      instructions: (instructions || '').trim(),
      notes: (notes || '').trim(),
      status: isReq ? 'scheduled' : 'not_required'
    };

    if (req.body.physicalExamination) {
      const pe = req.body.physicalExamination;
      const isConducted = Boolean(pe.conducted ?? true);
      vetReq.followUp.physicalExamination = {
        conducted: isConducted,
        examinedAt: pe.examinedAt ? new Date(pe.examinedAt) : new Date(),
        temperature: (pe.temperature || '').trim(),
        appetite: (pe.appetite || '').trim(),
        physicalFindings: (pe.physicalFindings || '').trim(),
        recoveryStatus: pe.recoveryStatus || 'improving',
        observations: (pe.observations || '').trim()
      };
      if (isConducted) {
        vetReq.followUp.status = 'completed';
      }
    }

    if (completeCase) {
      vetReq.status = 'completed';
    }

    if (req.body.physicalExamination && req.body.physicalExamination.conducted) {
      vetReq.clinicalTimeline.push({
        stage: 'FOLLOW_UP_EXAM',
        title: 'Follow-up Physical Examination Conducted',
        notes: `Clinical examination findings updated. Status: ${req.body.physicalExamination.recoveryStatus || 'Improving'}. Findings: ${req.body.physicalExamination.physicalFindings || 'Normal recovery'}.`,
        performedBy: req.user.id,
        timestamp: new Date()
      });
    }

    vetReq.clinicalTimeline.push({
      stage: 'FOLLOW_UP',
      title: completeCase ? 'Clinical Case Completed' : 'Follow-Up Advice Updated',
      notes: instructions.trim() || notes.trim() || (isReq ? `Follow-up requested for ${new Date(date).toLocaleDateString()}` : 'No follow-up required.'),
      performedBy: req.user.id,
      timestamp: new Date()
    });

    await vetReq.save();

    if (completeCase) {
      const scan = await DiseaseScan.findById(vetReq.diseaseScan);
      if (scan) {
        scan.veterinarianReviewStatus = 'review_completed';
        scan.followUpRequired = isReq;
        scan.timeline.push({
          status: 'VET_REVIEW_COMPLETED',
          notes: `Clinical case closed by Dr. ${req.user.name || 'Veterinarian'}.`,
          updatedBy: req.user.id,
          timestamp: new Date()
        });
        await scan.save();
      }
    }

    const updated = await VetRequest.findById(vetReq._id)
      .populate('farmer', 'name phone email')
      .populate('veterinarian', 'name phone email specialization clinicName availability')
      .populate('cattle', 'nameTag breed gender ageYears imageUrl healthStatus')
      .populate('diseaseScan', 'imageUrl detectedCondition confidence symptoms recommendations')
      .populate('escalationHistory.veterinarian', 'name phone email specialization clinicName');

    return res.status(200).json({
      success: true,
      message: completeCase ? 'Clinical case completed and closed successfully.' : 'Follow-up advice saved successfully.',
      data: updated
    });
  } catch (error) {
    console.error('Error saving follow-up advice:', error);
    return res.status(500).json({ success: false, message: 'Failed to save follow-up details.' });
  }
};

/**
 * @desc    Reject a consultation request by Veterinarian & automatically escalate to next suitable vet
 * @route   PATCH /api/vet-requests/:id/reject
 * @access  Private (Veterinarian, Admin)
 */
export const rejectVetRequest = async (req, res) => {
  try {
    const { rejectionReason = '' } = req.body;
    const vetReq = await VetRequest.findById(req.params.id);

    if (!vetReq) {
      return res.status(404).json({
        success: false,
        message: 'Veterinarian request record not found.'
      });
    }

    // Security check: Veterinarian can only reject requests assigned to them
    if (req.user.role === 'veterinarian' && vetReq.veterinarian.toString() !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. You cannot reject a consultation request assigned to another veterinarian.'
      });
    }

    const previousVetId = vetReq.veterinarian;
    const reasonText = rejectionReason.trim() || 'Veterinarian is currently unavailable for new cases.';

    // Record rejection in escalation history
    vetReq.escalationHistory.push({
      veterinarian: previousVetId,
      status: 'rejected',
      reason: reasonText,
      assignedAt: vetReq.requestedAt || vetReq.updatedAt || new Date(),
      respondedAt: new Date()
    });

    // Gather all attempted vet IDs
    const attemptedVetIds = [
      previousVetId,
      ...vetReq.escalationHistory.map(h => h.veterinarian)
    ];

    // Find disease scan for recommendation criteria
    const scan = await DiseaseScan.findById(vetReq.diseaseScan);

    // Attempt escalation to next eligible veterinarian
    const nextVet = await findNextEligibleVeterinarian(scan, attemptedVetIds);

    if (nextVet) {
      // Escalation success: Assign next vet and revert to pending
      vetReq.veterinarian = nextVet._id;
      vetReq.status = 'pending';
      vetReq.requestedAt = new Date();
      vetReq.rejectionReason = '';

      await vetReq.save();

      if (scan) {
        scan.veterinarian = nextVet._id;
        scan.veterinarianReviewStatus = 'under_review';
        scan.timeline.push({
          status: 'VET_ESCALATED',
          notes: `Consultation declined by Dr. ${req.user.name || 'Veterinarian'}. Request automatically escalated to Dr. ${nextVet.name}.`,
          updatedBy: req.user.id,
          timestamp: new Date()
        });
        await scan.save();
      }

      const updated = await VetRequest.findById(vetReq._id)
        .populate('farmer', 'name phone email')
        .populate('veterinarian', 'name phone email specialization clinicName availability')
        .populate('cattle', 'nameTag breed gender ageYears imageUrl')
        .populate('diseaseScan', 'imageUrl detectedCondition confidence symptoms')
        .populate('escalationHistory.veterinarian', 'name phone email specialization clinicName');

      return res.status(200).json({
        success: true,
        escalated: true,
        message: `Consultation request declined and automatically forwarded to Dr. ${nextVet.name}.`,
        data: updated
      });
    } else {
      // No available veterinarian: terminal rejected state
      vetReq.status = 'rejected';
      vetReq.rejectionReason = `${reasonText} (No other suitable veterinarian is currently available.)`;
      vetReq.respondedAt = new Date();

      await vetReq.save();

      if (scan) {
        scan.timeline.push({
          status: 'VET_REJECTED',
          notes: `Consultation request declined by Dr. ${req.user.name || 'Veterinarian'}: ${reasonText}. No other suitable veterinarian available.`,
          updatedBy: req.user.id,
          timestamp: new Date()
        });
        await scan.save();
      }

      const updated = await VetRequest.findById(vetReq._id)
        .populate('farmer', 'name phone email')
        .populate('veterinarian', 'name phone email specialization clinicName availability')
        .populate('cattle', 'nameTag breed gender ageYears imageUrl')
        .populate('diseaseScan', 'imageUrl detectedCondition confidence symptoms')
        .populate('escalationHistory.veterinarian', 'name phone email specialization clinicName');

      return res.status(200).json({
        success: true,
        escalated: false,
        message: 'Consultation request declined. No other suitable veterinarian is currently available.',
        data: updated
      });
    }
  } catch (error) {
    console.error('Error rejecting vet request:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to process veterinarian request decline.'
    });
  }
};

/**
 * @desc    Escalate a pending consultation request to the next available veterinarian (timeout / manual trigger)
 * @route   POST /api/vet-requests/:id/escalate
 * @access  Private (Farmer, Admin)
 */
export const escalateVetRequest = async (req, res) => {
  try {
    const vetReq = await VetRequest.findById(req.params.id);

    if (!vetReq) {
      return res.status(404).json({
        success: false,
        message: 'Veterinarian request record not found.'
      });
    }

    // Security check: Must belong to farmer or admin
    if (req.user.role === 'farmer' && vetReq.farmer.toString() !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. You can only escalate consultation requests submitted for your own cattle.'
      });
    }

    if (vetReq.status !== 'pending') {
      return res.status(400).json({
        success: false,
        message: `Only pending requests can be escalated. Current status is "${vetReq.status}".`
      });
    }

    // Response Timeout verification
    const timeoutMinutes = parseInt(process.env.VET_REQUEST_TIMEOUT_MINUTES || '30', 10);
    const requestedTime = new Date(vetReq.requestedAt || vetReq.createdAt).getTime();
    const elapsedMinutes = (Date.now() - requestedTime) / (1000 * 60);

    const isForce = req.body.force === true || req.user.role === 'admin';

    if (elapsedMinutes < timeoutMinutes && !isForce) {
      const remainingMins = Math.ceil(timeoutMinutes - elapsedMinutes);
      return res.status(400).json({
        success: false,
        message: `Veterinarian response timeout has not been reached yet. Please wait ${remainingMins} more minute(s) before escalating, or request manual escalation.`
      });
    }

    const previousVetId = vetReq.veterinarian;
    const currentVetUser = await User.findById(previousVetId);

    // Add current vet to escalation history
    vetReq.escalationHistory.push({
      veterinarian: previousVetId,
      status: 'timeout',
      reason: req.body.reason || `No response received within ${timeoutMinutes} minutes timeout limit.`,
      assignedAt: vetReq.requestedAt || vetReq.createdAt,
      respondedAt: new Date()
    });

    const attemptedVetIds = [
      previousVetId,
      ...vetReq.escalationHistory.map(h => h.veterinarian)
    ];

    const scan = await DiseaseScan.findById(vetReq.diseaseScan);

    // Find next eligible vet
    const nextVet = await findNextEligibleVeterinarian(scan, attemptedVetIds);

    if (nextVet) {
      vetReq.veterinarian = nextVet._id;
      vetReq.status = 'pending';
      vetReq.requestedAt = new Date();

      await vetReq.save();

      if (scan) {
        scan.veterinarian = nextVet._id;
        scan.veterinarianReviewStatus = 'under_review';
        scan.timeline.push({
          status: 'VET_ESCALATED_TIMEOUT',
          notes: `Request escalated due to response timeout from Dr. ${currentVetUser?.name || 'Veterinarian'}. Reassigned to Dr. ${nextVet.name}.`,
          updatedBy: req.user.id,
          timestamp: new Date()
        });
        await scan.save();
      }

      const updated = await VetRequest.findById(vetReq._id)
        .populate('farmer', 'name phone email')
        .populate('veterinarian', 'name phone email specialization clinicName availability')
        .populate('cattle', 'nameTag breed gender ageYears imageUrl')
        .populate('diseaseScan', 'imageUrl detectedCondition confidence symptoms')
        .populate('escalationHistory.veterinarian', 'name phone email specialization clinicName');

      return res.status(200).json({
        success: true,
        escalated: true,
        message: `Request successfully escalated and reassigned to Dr. ${nextVet.name}.`,
        data: updated
      });
    } else {
      vetReq.status = 'rejected';
      vetReq.rejectionReason = `Response timeout elapsed for Dr. ${currentVetUser?.name || 'Veterinarian'}. No other suitable veterinarian is currently available.`;
      vetReq.respondedAt = new Date();

      await vetReq.save();

      if (scan) {
        scan.timeline.push({
          status: 'VET_ESCALATION_FAILED',
          notes: `Response timeout elapsed. Escalation attempted but no other suitable veterinarian is available.`,
          updatedBy: req.user.id,
          timestamp: new Date()
        });
        await scan.save();
      }

      const updated = await VetRequest.findById(vetReq._id)
        .populate('farmer', 'name phone email')
        .populate('veterinarian', 'name phone email specialization clinicName availability')
        .populate('cattle', 'nameTag breed gender ageYears imageUrl')
        .populate('diseaseScan', 'imageUrl detectedCondition confidence symptoms')
        .populate('escalationHistory.veterinarian', 'name phone email specialization clinicName');

      return res.status(200).json({
        success: true,
        escalated: false,
        message: 'No other suitable veterinarian is currently available to accept this escalated request.',
        data: updated
      });
    }
  } catch (error) {
    console.error('Error escalating vet request:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to escalate veterinarian request. ' + error.message
    });
  }
};
