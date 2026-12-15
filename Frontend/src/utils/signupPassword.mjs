export function signupChecks(password, minimum) {
  const remaining = Math.max(0, minimum - Array.from(password).length);
  return [
    { hint: remaining + ' more character' + (remaining === 1 ? '' : 's'), met: !remaining },
    { hint: 'a capital letter', met: /[A-Z]/.test(password) },
    { hint: 'a lowercase letter', met: /[a-z]/.test(password) },
    { hint: 'a number', met: /[0-9]/.test(password) },
  ];
}

export function passwordGuidance(checks) {
  const missing = checks.filter(item => !item.met).map(item => item.hint);
  if (!missing.length) return 'Password meets all requirements.';
  if (missing.length > 2 && !checks[0].met) missing.shift();
  if (missing.length === 3) return 'Add a capital, a lowercase letter and a number.';
  return 'Add ' + missing.join(' and ') + '.';
}

export function signupPasswordError(password, confirmation, minimum) {
  const checks = signupChecks(password, minimum);
  if (!checks.every(check => check.met)) {
    return 'Use at least ' + minimum + ' characters with an uppercase letter, a lowercase letter and a number.';
  }
  if (!confirmation) return 'Confirm your password.';
  return password === confirmation ? '' : 'Passwords do not match.';
}
