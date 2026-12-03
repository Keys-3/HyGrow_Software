import { getCountryCallingCode, isSupportedCountry, parsePhoneNumberFromString } from 'libphonenumber-js/min';
import { HttpError } from '../utils/errors.js';

export function normalizePhone(region, input) {
  if (typeof input !== 'string' || input.length > 30) throw new HttpError(400, 'Enter a valid mobile number.');
  const value = input.trim();
  if (!value) return { international: null, region: null, countryCode: null, nationalNumber: null };
  if (typeof region !== 'string' || !isSupportedCountry(region)) throw new HttpError(400, 'Select a country code.');
  if (!/^[0-9 ().-]+$/.test(value)) throw new HttpError(400, 'Enter the mobile number without its country code.');
  const number = parsePhoneNumberFromString(value, { defaultCountry: region, extract: false });
  if (!number?.isPossible() || number.countryCallingCode !== getCountryCallingCode(region) ||
    (number.country && number.country !== region)) throw new HttpError(400, 'Enter a valid number for the selected country.');
  return { international: number.number, region, countryCode: '+' + number.countryCallingCode, nationalNumber: number.nationalNumber };
}
