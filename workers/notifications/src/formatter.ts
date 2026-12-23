import { telegramMiniAppLink, type Json, type NotificationType } from '@relay/shared';

export function formatNotification(input: {
  type: NotificationType | null;
  payload: Json;
  projectId: string;
  projectName: string;
  appBaseUrl: string;
  botUsername?: string;
}): string {
  const payload = asRecord(input.payload);
  const projectId = text(payload.projectId) || input.projectId;
  const batchId = text(payload.batchId);
  const webLink = batchId ? `${input.appBaseUrl}/projects/${projectId}/batches/${batchId}` : input.appBaseUrl;
  const startParam = `p${projectId.replaceAll('-', '')}`;
  const link = input.botUsername ? telegramMiniAppLink(input.botUsername, startParam) : webLink;
  const batchTitle = text(payload.batchTitle) || 'a batch';
  const videoTitle = text(payload.videoTitle) || 'a video';
  const count = Number(payload.count ?? 1);

  switch (input.type) {
    case 'batch_ready':
      return `Relay: "${batchTitle}" in ${input.projectName} is ready for review.\n${link}`;
    case 'new_comment':
      return `Relay: ${count} new comment${count === 1 ? '' : 's'} in ${input.projectName}.\n${link}`;
    case 'approved':
      return `Relay: "${videoTitle}" was approved in ${input.projectName}.\n${link}`;
    case 'revisions_requested':
      return `Relay: revisions requested on "${videoTitle}" in ${input.projectName}.\n${link}`;
    default:
      return `Relay update in ${input.projectName}.\n${link}`;
  }
}

function asRecord(value: Json): Record<string, Json | undefined> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value;
}

function text(value: Json | undefined): string {
  return typeof value === 'string' ? value : '';
}
