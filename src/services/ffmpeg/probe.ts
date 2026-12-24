// Technical details from the user's ffprobe (a separate program, never bundled): container,
// codecs, bitrates, colour, timecode, audio. Returns null when ffprobe is not available.
import { execFile } from 'node:child_process';
import type { TechMeta } from '../../shared/types.js';

interface ProbeStream {
  codec_type?: string; codec_name?: string; codec_long_name?: string; profile?: string; level?: number;
  width?: number; height?: number; sample_aspect_ratio?: string; display_aspect_ratio?: string;
  pix_fmt?: string; bits_per_raw_sample?: string; color_range?: string; color_space?: string; color_transfer?: string;
  color_primaries?: string; field_order?: string; r_frame_rate?: string; avg_frame_rate?: string; bit_rate?: string;
  sample_rate?: string; channels?: number; channel_layout?: string; bits_per_sample?: number; nb_frames?: string;
  tags?: Record<string, string>; side_data_list?: Array<{ side_data_type?: string; rotation?: number }>;
}

const rate = (r?: string) => {
  const [a, b] = (r ?? '').split('/').map(Number);
  return a && b ? Math.round((a / b) * 1000) / 1000 : undefined;
};

export function ffprobeTech(ffprobePath: string, file: string): Promise<TechMeta | null> {
  return new Promise((resolve) => {
    execFile(ffprobePath, ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', file],
      { windowsHide: true, timeout: 10000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => {
        if (err) { resolve(null); return; }
        try {
          const j = JSON.parse(stdout) as { format?: { format_long_name?: string; duration?: string; bit_rate?: string; tags?: Record<string, string> }; streams?: ProbeStream[] };
          const v = j.streams?.find((s) => s.codec_type === 'video' && !/^(mjpeg|png)$/.test(s.codec_name ?? ''));
          const audios = j.streams?.filter((s) => s.codec_type === 'audio') ?? [];
          const data = j.streams?.filter((s) => s.codec_type === 'data') ?? [];
          const tags: Record<string, string> = { ...(j.format?.tags ?? {}) };
          const timecode = tags.timecode ?? v?.tags?.timecode ?? data.find((d) => d.tags?.timecode)?.tags?.timecode;
          const pix = v?.pix_fmt ?? '';
          const depth = Number(v?.bits_per_raw_sample) || (/p(\d+)/.exec(pix) ? Number(/p(\d+)/.exec(pix)![1]) : pix ? 8 : undefined);
          const chroma = /444/.test(pix) ? '4:4:4' : /422/.test(pix) ? '4:2:2' : /420|nv12|p010/.test(pix) ? '4:2:0' : undefined;
          const rotation = v?.side_data_list?.find((s) => typeof s.rotation === 'number')?.rotation;
          resolve({
            container: j.format?.format_long_name,
            durationSec: Number(j.format?.duration) || undefined,
            overallBitrate: Number(j.format?.bit_rate) || undefined,
            video: v ? {
              codec: v.codec_long_name ?? v.codec_name, profile: v.profile, level: v.level,
              width: v.width, height: v.height, displayAspect: v.display_aspect_ratio, pixelAspect: v.sample_aspect_ratio,
              pixelFormat: v.pix_fmt, bitDepth: depth, chroma,
              colorRange: v.color_range, colorSpace: v.color_space, colorTransfer: v.color_transfer, colorPrimaries: v.color_primaries,
              scan: v.field_order, fps: rate(v.r_frame_rate), avgFps: rate(v.avg_frame_rate),
              bitrate: Number(v.bit_rate) || undefined, frames: Number(v.nb_frames) || undefined,
              rotation, encoder: v.tags?.encoder, handler: v.tags?.handler_name,
            } : undefined,
            audio: audios.map((a) => ({
              codec: a.codec_long_name ?? a.codec_name, profile: a.profile, sampleRate: Number(a.sample_rate) || undefined,
              channels: a.channels, layout: a.channel_layout, bitDepth: a.bits_per_sample || Number(a.bits_per_raw_sample) || undefined,
              bitrate: Number(a.bit_rate) || undefined, language: a.tags?.language,
              // Track name: MKV `title`, MP4 `name`, else a handler name a person gave (not the usual default ones).
              title: a.tags?.title || a.tags?.TITLE || a.tags?.name || (/^(sound ?handler|sound media handler|core media audio|ISO Media file.*|)$/i.test(a.tags?.handler_name?.trim() ?? '') ? undefined : a.tags?.handler_name),
            })),
            timecode,
            tags,
          });
        } catch {
          resolve(null);
        }
      });
  });
}
