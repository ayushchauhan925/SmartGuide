/** Shared helpers for an artefact's voice / audio guide. */

export const AUDIO_ACCEPT =
  "audio/mpeg,audio/mp3,audio/wav,audio/ogg,audio/mp4,audio/x-m4a,audio/aac,audio/webm,.mp3,.m4a,.wav,.ogg,.aac,.webm";
export const AUDIO_HINT = "MP3, M4A (phone voice memo), WAV, OGG, AAC — up to 20MB";

export interface AudioRecord {
  audioUrl: string;
  duration: number | null;
  createdAt: string;
}

/** Reads the clip's length in the browser so the visitor player can show it before loading. */
export function measureDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const el = new Audio();
    let settled = false;
    const done = (v: number | null) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      resolve(v);
    };
    el.preload = "metadata";
    el.onloadedmetadata = () => done(isFinite(el.duration) ? Math.round(el.duration) : null);
    el.onerror = () => done(null);
    setTimeout(() => done(null), 5000);
    el.src = url;
  });
}

/** Uploads (or replaces) the artefact's audio. Returns null on success, else an error message. */
export async function uploadArtefactAudio(artefactId: number | string, file: File): Promise<string | null> {
  const fd = new FormData();
  fd.append("audio", file);
  const duration = await measureDuration(file);
  if (duration) fd.append("duration", String(duration));
  const res = await fetch(`/api/v1/artefacts/${artefactId}/audio`, { method: "POST", body: fd });
  if (res.ok) return null;
  const data = await res.json().catch(() => ({}));
  return data.error?.message ?? "Audio upload failed";
}

export async function deleteArtefactAudio(artefactId: number | string): Promise<boolean> {
  const res = await fetch(`/api/v1/artefacts/${artefactId}/audio`, { method: "DELETE" });
  return res.ok;
}

export function formatDuration(s: number | null | undefined): string {
  if (!s) return "";
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
