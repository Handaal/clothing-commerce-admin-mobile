// Test stand-in for expo-constants: an installed app by default; tests switch it to Expo Go.
export enum ExecutionEnvironment {
  Bare = "bare",
  Standalone = "standalone",
  StoreClient = "storeClient",
}

const Constants = {
  expoConfig: { extra: {} } as { extra?: Record<string, unknown> },
  easConfig: null as { projectId?: string } | null,
  executionEnvironment: ExecutionEnvironment.Standalone,
};

export default Constants;
