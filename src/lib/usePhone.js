import { useSyncExternalStore } from 'react';

// True on phone-width screens (the same width the phone styles in style.css use).
const mq = matchMedia('(max-width:760px)');
export const usePhone = () => useSyncExternalStore(f => { mq.addEventListener('change', f); return () => mq.removeEventListener('change', f); }, () => mq.matches);
