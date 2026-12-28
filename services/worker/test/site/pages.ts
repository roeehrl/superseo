/** A site in the form in which sites are served. */
export const html = (
  title: string,
  body: string,
  { head = '', lang = 'en' }: { head?: string; lang?: string } = {},
): string => `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>${title}</title>${head}</head>
  <body><header><a href="/">Home</a></header><nav><a href="/pricing">Pricing</a></nav>
  <main><h1>${title}</h1>${body}</main><footer>Made in 2027</footer></body></html>`;

export const words = (about: string): string => `<p>${`${about} `.repeat(40)}</p>`;

export const sitemap = (...pages: readonly (readonly [url: string, lastmod?: string])[]): string =>
  `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${pages
    .map(
      ([url, lastmod]) =>
        `<url><loc>${url}</loc>${lastmod === undefined ? '' : `<lastmod>${lastmod}</lastmod>`}</url>`,
    )
    .join('')}</urlset>`;
