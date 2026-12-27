import type { Files } from '../types.ts';

export const files: Files = {
  pick: (contentTypes) =>
    new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = contentTypes.join(',');
      input.addEventListener('cancel', () => resolve(null));
      input.addEventListener('change', () => {
        const file = input.files?.[0];
        if (file === undefined) return resolve(null);
        resolve({
          name: file.name,
          contentType: file.type === '' ? 'application/octet-stream' : file.type,
          size: file.size,
          async send(address, headers, signal) {
            const response = await fetch(address, {
              method: 'PUT',
              headers,
              body: file,
              credentials: 'omit',
              ...(signal === undefined ? {} : { signal }),
            });
            if (!response.ok) throw new Error(`The file was not taken (${response.status})`);
          },
        });
      });
      input.click();
    }),

  /** The link answers with a file to save, so the page stays where it is. */
  async save({ name, link }) {
    const anchor = document.createElement('a');
    anchor.href = link;
    anchor.download = name;
    anchor.rel = 'noopener noreferrer';
    anchor.click();
  },
};
