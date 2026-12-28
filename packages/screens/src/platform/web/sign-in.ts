import type { SignInWay } from '../types.ts';

export const signInWay: SignInWay = {
  kind: 'browser',
  leaveFor: (address) => window.location.assign(address),
  withGoogle: () => Promise.reject(new Error('A browser leaves for the page of Google')),
};
