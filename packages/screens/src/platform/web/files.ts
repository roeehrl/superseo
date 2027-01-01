import { systemClock } from '@superseo/api-contract/primitives';
import type { Files } from '../types.ts';

/** The browser reads the text after the click, and says nowhere that it is done. */
const keepFor = 60_000;

export const files: Files = {
  measureFolder: () =>
    new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.webkitdirectory = true;
      input.multiple = true;
      input.addEventListener('cancel', () => resolve(null));
      input.addEventListener('change', () => {
        if (!input.files?.length) return resolve(null);
        let bytes = 0;
        for (const file of Array.from(input.files)) bytes += file.size;
        resolve(Number.isSafeInteger(bytes) ? { bytes, files: input.files.length } : null);
      });
      input.click();
    }),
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
  async save(file) {
    const { name, contentType } = file;
    const isMade = 'text' in file;
    const address = isMade ? URL.createObjectURL(new Blob([file.text], { type: contentType })) : file.link;
    const anchor = document.createElement('a');
    anchor.href = address;
    anchor.download = name;
    anchor.rel = 'noopener noreferrer';
    anchor.click();
    if (isMade) void systemClock.wait(keepFor).then(() => URL.revokeObjectURL(address));
  },
};
