import { rollSnowflake } from "@/db/queries/quiz-bonus";
import { getCurrentAuthor, getPersonalDataConsentDenial } from "@/lib/auth/author-auth";

export async function POST(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return new Response(null, { status: 403 });
  const denied = await getPersonalDataConsentDenial();
  const author = denied ? null : await getCurrentAuthor();
  return Response.json(await rollSnowflake(author?.id ?? null),
    { headers: { "Cache-Control": "private, no-store" } });
}
