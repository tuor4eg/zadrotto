import { getGuessAllAnswers } from "@/db/queries/guess-all-answers";
import { getCurrentAuthor, getPersonalDataConsentDenial } from "@/lib/auth/author-auth";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const denial = await getPersonalDataConsentDenial();
  if (denial) return denial;
  const author = await getCurrentAuthor();
  if (!author) return Response.json(null, { status: 401 });
  const quizId = Number((await params).id);
  const offset = Number(new URL(request.url).searchParams.get("offset") ?? 0);
  if (!Number.isInteger(quizId) || quizId < 1 || quizId > 2147483647 ||
    !Number.isInteger(offset) || offset < 0 || offset > 2147483647) return Response.json(null, { status: 400 });
  const result = await getGuessAllAnswers(quizId, author.id, offset);
  if (!result) return Response.json(null, { status: 404 });
  return Response.json({ ...result, ratingAuthor: { name: author.name, code: author.code } },
    { headers: { "Cache-Control": "private, no-store" } });
}
