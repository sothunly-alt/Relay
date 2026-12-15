export type SubtitleFormat = 'vtt' | 'srt';

export function subtitleFormatFromName(fileName: string): SubtitleFormat | null {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.vtt')) return 'vtt';
  if (lower.endsWith('.srt')) return 'srt';
  return null;
}

export function toWebVtt(input: string, format: SubtitleFormat): string {
  const text = input.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (format === 'vtt') {
    if (!text.startsWith('WEBVTT')) {
      throw new Error('VTT file must start with WEBVTT');
    }
    return `${text}\n`;
  }

  const body = text
    .replace(/^\d+\n(?=\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->)/gm, '')
    .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  return `WEBVTT\n\n${body}\n`;
}
