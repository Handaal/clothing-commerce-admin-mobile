// Test stand-in for expo-local-authentication. Tests set what the phone supports and whether the
// next Face ID check passes through `localAuthTest`.
export enum AuthenticationType {
  FINGERPRINT = 1,
  FACIAL_RECOGNITION = 2,
  IRIS = 3,
}
export enum SecurityLevel {
  NONE = 0,
  SECRET = 1,
  BIOMETRIC_WEAK = 2,
  BIOMETRIC_STRONG = 3,
}

export const localAuthTest = {
  hardware: true,
  enrolled: true,
  types: [AuthenticationType.FACIAL_RECOGNITION] as AuthenticationType[],
  level: SecurityLevel.BIOMETRIC_STRONG as SecurityLevel,
  pass: true,
  prompts: [] as string[],
  /** Set to keep the system prompt open until this settles. */
  hold: null as Promise<void> | null,
};

export const hasHardwareAsync = async () => localAuthTest.hardware;
export const isEnrolledAsync = async () => localAuthTest.enrolled;
export const supportedAuthenticationTypesAsync = async () => localAuthTest.types;
export const getEnrolledLevelAsync = async () => localAuthTest.level;
export async function authenticateAsync(options?: { promptMessage?: string }) {
  localAuthTest.prompts.push(options?.promptMessage ?? "");
  await localAuthTest.hold;
  return localAuthTest.pass
    ? ({ success: true } as const)
    : ({ success: false, error: "user_cancel" } as const);
}
