export type CoolifyGoogleRole = 'farmer' | 'customer';
export type CoolifyGoogleMobileCode = { code: string; verifier: string };

export const coolifyGoogleMobileAvailable = false;

export async function openCoolifyGoogleMobile(_role?: CoolifyGoogleRole): Promise<CoolifyGoogleMobileCode | null> {
  throw new Error('Mobile Google sign-in is unavailable on this platform.');
}
