/** The one thing of Vite that the gallery uses in its own code. */
interface ImportMeta {
  glob<Module>(pattern: string, options: { eager: true }): Record<string, Module>;
}
declare module '*.css' {}
