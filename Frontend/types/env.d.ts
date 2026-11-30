/// <reference types="expo/types" />

declare global {
  namespace NodeJS {
    interface ProcessEnv {
      EXPO_PUBLIC_API_BASE_URL?: string;
    }
  }
}

export {};
