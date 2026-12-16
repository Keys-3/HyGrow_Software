import { getDetails, lookup } from '@devzoy/indian-pincode-geo';

const titleCase = text => text.toLowerCase().replace(/\b[a-z]/g, letter => letter.toUpperCase())
  .replace(/\bAnd\b/g, 'and');

function areaName(office) {
  // India Post includes the office type and sometimes the district after it.
  const name = office.officeName.replace(/\s+(?:G\.?P|[HSB])\.?O\b.*$/i, '').trim();
  return name === name.toUpperCase() ? titleCase(name) : name;
}

export function postalAreas(pincode) {
  if (!/^[1-9]\d{5}$/.test(pincode)) return null;
  const details = getDetails(pincode);
  if (!details?.state) return null;
  const offices = lookup(pincode).filter(office => office.state === details.state);
  const delivery = offices.find(office => office.deliveryStatus === 'Delivery');
  const district = delivery?.district || offices.find(office => office.district)?.district;
  const state = titleCase(details.state.replace(/^THE /, ''));
  // Delhi districts can be just "EAST" or "SOUTH". Elsewhere a district
  // is a useful, editable fallback when the directory lacks a town name.
  const city = state === 'Delhi' && district !== 'NEW DELHI' ? state
    : titleCase((district || '').replace(/ URBAN$/, ''));
  const areas = [...new Set(offices.map(areaName).filter(name => name && name !== city))];
  return { pincode, city, state, areas };
}
