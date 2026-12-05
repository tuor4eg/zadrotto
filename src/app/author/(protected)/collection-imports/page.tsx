import { isCollectionImportEnabled, listCollectionImports } from "@/db/queries/collection-imports";
import { validImportId } from "@/lib/collection-import/http-api";
import { requireAuthor } from "@/lib/auth/author-auth";
import { CollectionImportScreen } from "./screen";

export default async function CollectionImportPage({ searchParams }: { searchParams: Promise<{ import?: string }> }) {
  const author = await requireAuthor();
  const [enabled, history, params] = await Promise.all([isCollectionImportEnabled(), listCollectionImports(author.id, 0), searchParams]);
  return <CollectionImportScreen authorId={author.id} enabled={enabled} initialHistory={history} initialId={params.import && validImportId(params.import) ? params.import : undefined} />;
}
