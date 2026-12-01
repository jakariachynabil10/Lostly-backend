// Detection thresholds are backend-only; a match is investigative only.
export const SUSPICIOUS_DETECTION_CONFIG = {
  claimBurst24h: { medium: 5, high: 8 },
  repeatedRejections7d: { medium: 3, high: 5 },
  repeatedFailedVerification7d: { medium: 4, high: 8 },
  newAccountHours: 48,
  newAccountClaims: 3,
  multipleClaimsOnItem: 3,
  userReported30d: 3,
} as const;
