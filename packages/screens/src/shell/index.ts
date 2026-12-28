/** The frame around every screen, and what a page tells it. Chapter 18a sections 1 to 6. */
export { Frame, type FrameProps } from './frame.tsx';
export {
  type BareFrameLook,
  type CrumbPart,
  type PhoneHeadWords,
  useBareFrame,
  useCrumbs,
  usePhoneHead,
} from './page-frame.tsx';
export { PhonePage, type PhonePageProps } from './phone-page.tsx';
export { type Product, productKeyOf, useAllProducts, useProducts } from './products.ts';
