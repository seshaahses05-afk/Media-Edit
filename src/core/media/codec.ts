// Friendly names for codec codes found in MP4/MOV headers (pure, used by UI and app process).

export function codecName(code?: string): string | undefined {
  if (!code) return undefined;
  const names: Record<string, string> = {
    avc1: 'H.264', avc3: 'H.264', hvc1: 'H.265', hev1: 'H.265', av01: 'AV1', vp09: 'VP9',
    apch: 'ProRes 422 HQ', apcn: 'ProRes 422', apcs: 'ProRes 422 LT', apco: 'ProRes 422 Proxy', ap4h: 'ProRes 4444',
    mp4a: 'AAC', 'ac-3': 'AC-3', lpcm: 'PCM', sowt: 'PCM', twos: 'PCM', Opus: 'Opus', mp4v: 'MPEG-4',
  };
  return names[code] ?? code.trim();
}
