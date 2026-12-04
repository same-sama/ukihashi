import type { UkihashiBridge } from '../main/preload';

declare global {
  interface Window {
    ukihashi: UkihashiBridge;
  }
}
