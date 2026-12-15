import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createReadStream, createWriteStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';

let client: S3Client | undefined;

export function getR2(): S3Client {
  if (client) return client;
  const endpoint = process.env.R2_PUBLIC_ENDPOINT;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  if (!endpoint || !accessKeyId || !secretAccessKey || !process.env.R2_BUCKET_NAME) {
    throw new Error('Missing R2 environment');
  }
  client = new S3Client({
    region: 'auto',
    endpoint,
    credentials: { accessKeyId, secretAccessKey },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
  return client;
}

export function bucket(): string {
  const name = process.env.R2_BUCKET_NAME;
  if (!name) throw new Error('Missing R2_BUCKET_NAME');
  return name;
}

export async function downloadObject(key: string, destination: string): Promise<void> {
  const response = await getR2().send(new GetObjectCommand({ Bucket: bucket(), Key: key }));
  if (!response.Body) throw new Error('Source object was empty');
  const stream =
    response.Body instanceof Readable
      ? response.Body
      : Readable.fromWeb(response.Body.transformToWebStream() as WebReadableStream);
  await pipeline(stream, createWriteStream(destination));
}

export async function uploadFile(key: string, source: string, contentType: string): Promise<number> {
  const size = (await stat(source)).size;
  await getR2().send(
    new PutObjectCommand({
      Bucket: bucket(),
      Key: key,
      Body: createReadStream(source),
      ContentLength: size,
      ContentType: contentType,
    }),
  );
  return size;
}
