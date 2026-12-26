import 'server-only';

export async function telegramApi<T>(method: string, body: Record<string, unknown>, timeoutMs = 15_000): Promise<T> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN is missing');
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const payload = (await response.json()) as { ok?: boolean; result?: T; description?: string };
  if (!payload.ok) {
    throw new Error(String(payload.description ?? 'Telegram request failed').replaceAll(token, '[redacted]'));
  }
  return payload.result as T;
}

export function appBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_BASE_URL || 'http://localhost:3001').replace(/\/$/, '');
}

export function miniAppReady(): boolean {
  return appBaseUrl().startsWith('https://');
}
