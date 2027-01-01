declare module '@env' {
  export const SOCKET_URL: string;
  export const ROUTING_URL: string;
  /** Go realtime gateway (native WebSocket), e.g. ws://10.0.2.2:8080 */
  export const WS_GATEWAY_URL: string;
  /**
   * Ola Maps key used ONLY to load map styles/tiles. It must be a separate key
   * from the server's routing key and restricted to this app. There is no
   * fallback: a release build must never contain the server key.
   */
  export const OLA_MAPS_CLIENT_KEY: string;
  /** Android-restricted key for Google Places route stop search. */
  export const GOOGLE_MAPS_API_KEY: string;
  /** 'true' in QA builds: turns the in-app dev ride simulator on (M1.6). */
  export const ENABLE_MAP_SIM: string;
}
