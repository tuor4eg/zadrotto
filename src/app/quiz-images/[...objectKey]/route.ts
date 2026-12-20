import { getCurrentAdminUser } from "@/lib/auth/admin-auth";
import { getCurrentAuthor } from "@/lib/auth/author-auth";
import { isActiveQuizImageObjectKey, isAssignedQuizImageObjectKey } from "@/db/queries/quizzes";
import { isQuizAudioObjectKey } from "@/lib/quizzes/audio";
import { isQuizImageObjectKey } from "@/lib/quizzes/images";
import { fetchS3Object } from "@/lib/services/minio";
type Context = { params: Promise<{ objectKey: string[] }> };
export async function GET(request: Request, { params }: Context) {
  const segments = (await params).objectKey; const objectKey = segments.join("/");
  const audio = isQuizAudioObjectKey(objectKey);
  if (!audio && !isQuizImageObjectKey(objectKey)) return new Response("Файл не найден.", { status: 404 });
  const authorized = Boolean((await getCurrentAuthor()) || (await getCurrentAdminUser()));
  const accessible = authorized
    ? await isAssignedQuizImageObjectKey(objectKey)
    : await isActiveQuizImageObjectKey(objectKey);
  if (!accessible) return new Response("Файл не найден.", { status: 404 });
  if (process.env.NODE_ENV !== "development") return new Response(null, { headers: { "Cache-Control": "private, max-age=3600", "X-Accel-Redirect": `/_quiz-images/${segments.map(encodeURIComponent).join("/")}` } });
  const range = audio ? request.headers.get("range") : null;
  const response = await fetchS3Object({
    objectKey,
    range: range && /^bytes=(?:\d+-\d*|-\d+)$/.test(range) ? range : undefined,
  });
  if (!response) return new Response("Файл не найден.", { status: 404 });
  const headers = new Headers({
    "Cache-Control": "private, max-age=3600",
    "Content-Type": audio ? "audio/mpeg" : "image/webp",
    "X-Content-Type-Options": "nosniff",
  });
  for (const name of ["accept-ranges", "content-length", "content-range"]) {
    const value = response.headers.get(name);
    if (value) headers.set(name, value);
  }
  if (response.status === 416) {
    await response.body?.cancel();
    headers.delete("content-length");
    return new Response(null, { status: 416, headers });
  }
  return new Response(response.body, { status: response.status, headers });
}
