export function isValidSignupEmail(email) {
  const address = email.trim();
  const [local, domain, extra] = address.split('@');
  return address.length <= 254 && extra === undefined && local.length <= 64 &&
    /^[^\s<>@(),:;\\"\[\]]+$/u.test(local) && !local.startsWith('.') && !local.endsWith('.') && !local.includes('..') &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])$/iu.test(domain ?? '');
}
