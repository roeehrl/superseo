import { getDocumentAsync } from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { shareAsync } from 'expo-sharing';
import type { Files } from '../types.ts';

export const files: Files = {
  async pick(contentTypes) {
    const { canceled, assets } = await getDocumentAsync({
      type: contentTypes.length === 0 ? '*/*' : [...contentTypes],
      copyToCacheDirectory: true,
    });
    const asset = assets?.[0];
    if (canceled || asset === undefined) return null;
    const file = new File(asset.uri);
    return {
      name: asset.name,
      contentType: asset.mimeType ?? 'application/octet-stream',
      size: asset.size ?? file.size,
      async send(address, headers, signal) {
        const { status } = await file.upload(address, {
          httpMethod: 'PUT',
          headers: { ...headers },
          ...(signal === undefined ? {} : { signal }),
        });
        if (status < 200 || status > 299) throw new Error(`The file was not taken (${status})`);
      },
    };
  },

  async save(given) {
    const { name, contentType } = given;
    const folder = new Directory(Paths.cache, 'downloads');
    // What an earlier download left goes first: the sheet of the system is done with it.
    if (folder.exists) folder.delete();
    folder.create({ intermediates: true });
    const file = new File(folder, name);
    if ('text' in given) {
      file.create();
      file.write(given.text);
    } else await File.downloadFileAsync(given.link, file);
    await shareAsync(file.uri, { mimeType: contentType, dialogTitle: name });
  },
};
