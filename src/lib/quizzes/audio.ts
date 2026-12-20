import { randomUUID } from "node:crypto";
import { uploadS3Object } from "@/lib/services/minio";
import { sanitizeQuizMp3 } from "./mp3";

export function isQuizAudioObjectKey(key: string | null): key is string {
  return !!key && /^quizzes\/audio\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.mp3$/.test(key);
}

export function quizAudioFields(key: string | null) {
  return isQuizAudioObjectKey(key)
    ? { hintFormat: "audio" as const, audioUrl: `/quiz-images/${key}` }
    : { hintFormat: "image" as const, audioUrl: null };
}

export async function uploadQuizAudio(file: File) {
  if (file.size > 2 * 1024 * 1024) return { ok: false, error: "audio-too-large" } as const;
  const body = sanitizeQuizMp3(Buffer.from(await file.arrayBuffer()));
  if (!body) return { ok: false, error: "audio-invalid" } as const;
  const objectKey = `quizzes/audio/${randomUUID()}.mp3`;
  await uploadS3Object({ body, contentType: "audio/mpeg", objectKey });
  return { ok: true, objectKey } as const;
}
