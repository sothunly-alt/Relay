export async function sendTelegram(input: {
  token: string;
  chatId: string;
  threadId?: number;
  text: string;
}): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`https://api.telegram.org/bot${input.token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        chat_id: input.chatId,
        message_thread_id: input.threadId,
        text: input.text.slice(0, 4000),
        disable_web_page_preview: true,
      }),
    });
  } catch {
    throw new Error('Telegram request failed');
  }
  const body = (await response.json()) as { ok?: boolean; description?: string };
  if (!response.ok || !body.ok) {
    const description = body.description?.replace(input.token, '[redacted]') ?? '';
    throw new Error(description || `Telegram request failed (${response.status})`);
  }
}
