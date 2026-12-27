/** Names of what is sold. Generated from billing/catalogue.yaml by `npay catalogue names`; do not edit. */

export const Plans = {
  SOLO: "solo",
  STUDIO: "studio",
} as const;
export type Plans = (typeof Plans)[keyof typeof Plans];
