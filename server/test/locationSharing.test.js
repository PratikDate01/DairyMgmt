import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeAndValidateLocation,
  applyLocationConsentPrivacy,
  isValidLatitude,
  isValidLongitude
} from '../src/utils/locationUtils.js';
import User from '../src/models/User.js';
import VetRequest from '../src/models/VetRequest.js';

describe('Farmer Location Sharing & Privacy Suite', () => {
  it('1. Accepts manual village and district without GPS coordinates', () => {
    const loc = sanitizeAndValidateLocation({
      village: 'Baramati',
      taluka: 'Baramati',
      district: 'Pune',
      state: 'Maharashtra',
      postalCode: '413102',
      consentGranted: true
    });

    assert.equal(loc.village, 'Baramati');
    assert.equal(loc.district, 'Pune');
    assert.equal(loc.latitude, null);
    assert.equal(loc.longitude, null);
    assert.equal(loc.locationSource, 'manual');
    assert.equal(loc.consentGranted, true);
  });

  it('2. Accepts valid GPS coordinates when consent is granted', () => {
    const loc = sanitizeAndValidateLocation({
      village: 'Anand',
      district: 'Anand',
      latitude: 22.564517,
      longitude: 72.928871,
      locationSource: 'gps',
      consentGranted: true
    });

    assert.equal(loc.latitude, 22.564517);
    assert.equal(loc.longitude, 72.928871);
    assert.equal(loc.locationSource, 'gps');
  });

  it('3. Rejects invalid or out-of-range GPS coordinates', () => {
    assert.equal(isValidLatitude(91), false);
    assert.equal(isValidLatitude(-91), false);
    assert.equal(isValidLongitude(181), false);
    assert.throws(() => {
      sanitizeAndValidateLocation({
        latitude: 95.5,
        longitude: 72.9,
        consentGranted: true
      });
    }, /Invalid GPS coordinates/);

    assert.throws(() => {
      sanitizeAndValidateLocation({
        latitude: 18.5,
        consentGranted: true
      });
    }, /Both latitude and longitude/);
  });

  it('4. Redacts location details when consent is not granted or revoked', () => {
    const redacted = applyLocationConsentPrivacy({
      _id: 'req1',
      farmerLocation: {
        village: 'Secret Village',
        latitude: 18.52,
        longitude: 73.85,
        consentGranted: false
      }
    });

    assert.equal(redacted.farmerLocation.village, '');
    assert.equal(redacted.farmerLocation.latitude, null);
    assert.equal(redacted.farmerLocation.longitude, null);
    assert.equal(redacted.farmerLocation.consentGranted, false);
  });

  it('5. User and VetRequest schemas support savedLocation and farmerLocation backward-compatibly', () => {
    const user = new User({ name: 'Ramesh', phone: '9876543210', role: 'farmer' });
    assert.equal(user.savedLocation.locationSource, 'none');

    const vetReq = new VetRequest({
      farmer: user._id,
      veterinarian: user._id,
      cattle: user._id,
      diseaseScan: user._id
    });
    assert.equal(vetReq.farmerLocation.consentGranted, false);
  });
});
