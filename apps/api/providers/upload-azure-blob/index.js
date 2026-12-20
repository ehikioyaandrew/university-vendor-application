'use strict';

/**
 * Strapi upload provider for Azure Blob Storage.
 * Object keys match @strapi/provider-upload-aws-s3 ({rootPath}/{path}/{hash}{ext}) so media
 * copied from the S3 bucket keeps the same paths and only the URL host needs rewriting.
 */

const clean = (value) => (typeof value === 'string' ? value.trim() : '');

const sanitizePath = (value) =>
  clean(value)
    .replace(/\.\./g, '')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\/+/g, '/');

function createContainerClient({ connectionString, account, accountKey, containerName }) {
  const { BlobServiceClient, StorageSharedKeyCredential } = require('@azure/storage-blob');
  if (connectionString) {
    return BlobServiceClient.fromConnectionString(connectionString).getContainerClient(containerName);
  }
  if (!account || !accountKey) {
    throw new Error('Azure Blob upload: set a connection string, or both account and accountKey');
  }
  const service = new BlobServiceClient(
    `https://${account}.blob.core.windows.net`,
    new StorageSharedKeyCredential(account, accountKey),
  );
  return service.getContainerClient(containerName);
}

module.exports = {
  init(options = {}) {
    const containerName = clean(options.containerName);
    if (!containerName) throw new Error('Azure Blob upload: containerName is required');

    const container = createContainerClient({
      connectionString: clean(options.connectionString),
      account: clean(options.account),
      accountKey: clean(options.accountKey),
      containerName,
    });
    const rootPath = sanitizePath(options.rootPath);
    const publicBase = (clean(options.publicBaseUrl) || container.url).replace(/\/+$/, '');
    const cacheControl = clean(options.cacheControl) || 'public, max-age=31536000, immutable';

    const keyFor = (file) => {
      const ext = file.ext ? String(file.ext).replace(/[^a-zA-Z0-9.]/g, '') : '';
      return [rootPath, sanitizePath(file.path), `${sanitizePath(file.hash)}${ext}`]
        .filter(Boolean)
        .join('/');
    };

    const put = async (file) => {
      const key = keyFor(file);
      const blob = container.getBlockBlobClient(key);
      const headers = {
        blobHTTPHeaders: { blobContentType: file.mime, blobCacheControl: cacheControl },
      };
      if (file.stream) {
        await blob.uploadStream(file.stream, 4 * 1024 * 1024, 5, headers);
      } else {
        await blob.uploadData(file.buffer, headers);
      }
      file.url = `${publicBase}/${key}`;
    };

    return {
      uploadStream: put,
      upload: put,
      async delete(file) {
        await container.getBlockBlobClient(keyFor(file)).deleteIfExists();
      },
    };
  },
};
