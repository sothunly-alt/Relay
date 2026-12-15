import 'server-only';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { ApiError } from './http';
import { getServerEnv } from './env';

let client: S3Client | undefined;

export function getR2(): S3Client {
  if (client) return client;
  const env = getServerEnv();
  client = new S3Client({
    region: 'auto',
    endpoint: env.r2Endpoint,
    credentials: {
      accessKeyId: env.r2AccessKeyId,
      secretAccessKey: env.r2SecretAccessKey,
    },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
  return client;
}

export async function createMultipartUpload(key: string, contentType: string): Promise<string> {
  const env = getServerEnv();
  try {
    const created = await getR2().send(
      new CreateMultipartUploadCommand({
        Bucket: env.r2Bucket,
        Key: key,
        ContentType: contentType,
      }),
    );
    if (!created.UploadId) throw new Error('R2 did not return an upload id');
    return created.UploadId;
  } catch (error) {
    throw storageError(error);
  }
}

export async function presignUploadParts(key: string, uploadId: string, partCount: number): Promise<string[]> {
  const env = getServerEnv();
  const urls: string[] = [];
  for (let partNumber = 1; partNumber <= partCount; partNumber += 1) {
    try {
      const url = await getSignedUrl(
        getR2(),
        new UploadPartCommand({
          Bucket: env.r2Bucket,
          Key: key,
          UploadId: uploadId,
          PartNumber: partNumber,
        }),
        { expiresIn: env.uploadTtlSeconds },
      );
      urls.push(url);
    } catch (error) {
      throw storageError(error);
    }
  }
  return urls;
}

export async function completeMultipartUpload(
  key: string,
  uploadId: string,
  parts: { partNumber: number; etag: string }[],
): Promise<void> {
  const env = getServerEnv();
  try {
    await getR2().send(
      new CompleteMultipartUploadCommand({
        Bucket: env.r2Bucket,
        Key: key,
        UploadId: uploadId,
        MultipartUpload: {
          Parts: [...parts]
            .sort((a, b) => a.partNumber - b.partNumber)
            .map((part) => ({ PartNumber: part.partNumber, ETag: part.etag })),
        },
      }),
    );
  } catch (error) {
    if (error instanceof Error && error.name === 'NoSuchUpload') {
      if (await objectExists(key)) return;
      throw new ApiError(409, 'CONFLICT', 'This upload expired. Start the upload again.');
    }
    throw storageError(error);
  }
}

async function objectExists(key: string): Promise<boolean> {
  const env = getServerEnv();
  try {
    await getR2().send(new HeadObjectCommand({ Bucket: env.r2Bucket, Key: key }));
    return true;
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    if (status === 404) return false;
    throw storageError(error);
  }
}

export async function abortMultipartUpload(key: string, uploadId: string): Promise<void> {
  const env = getServerEnv();
  await getR2().send(
    new AbortMultipartUploadCommand({ Bucket: env.r2Bucket, Key: key, UploadId: uploadId }),
  );
}

export async function presignGet(key: string): Promise<string> {
  const env = getServerEnv();
  try {
    return await getSignedUrl(
      getR2(),
      new GetObjectCommand({ Bucket: env.r2Bucket, Key: key }),
      { expiresIn: env.playbackTtlSeconds },
    );
  } catch (error) {
    throw storageError(error);
  }
}

export async function putObject(key: string, body: Uint8Array, contentType: string): Promise<void> {
  const env = getServerEnv();
  try {
    await getR2().send(
      new PutObjectCommand({
        Bucket: env.r2Bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        ContentLength: body.byteLength,
      }),
    );
  } catch (error) {
    throw storageError(error);
  }
}

function storageError(error: unknown): ApiError {
  console.error(error instanceof Error ? error.name : 'R2Error');
  return new ApiError(502, 'STORAGE_ERROR', 'Storage request failed');
}
