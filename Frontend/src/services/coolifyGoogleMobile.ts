export type CoolifyGoogleRole = 'farmer' | 'customer';
export type CoolifyGoogleMobileCode = { code: string; verifier: string };
export type CoolifyGoogleMobilePurpose = 'password' | 'account';

export const coolifyGoogleMobileAvailable = false;

export async function openCoolifyGoogleMobile(_role?: CoolifyGoogleRole, _purpose?: CoolifyGoogleMobilePurpose): Promise<CoolifyGoogleMobileCode | null> {
  throw new Error('Mobile Google sign-in is unavailable on this platform.');
}
