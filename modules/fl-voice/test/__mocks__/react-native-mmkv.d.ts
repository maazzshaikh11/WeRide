export interface MMKV {
  set(key: string, value: string | number | boolean): void;
  getString(key: string): string | null;
  getNumber(key: string): number | null;
  getBoolean(key: string): boolean;
  delete(key: string): void;
  getAllKeys(): string[];
  contains(key: string): boolean;
  clearAll(): void;
}

export declare class MMKV {
  constructor(config?: { id?: string });
}

export function useMMKVString(key: string): [string, (value: string) => void];
