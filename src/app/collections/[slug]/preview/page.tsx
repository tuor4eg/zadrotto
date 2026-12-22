import { notFound } from "next/navigation";

import { CollectionPageView } from "../collection-page-view";
import { getPublicSiteHeaderState } from "@/lib/archive/public-site-header";
import { getOwnedCollection } from "@/db/queries/user-collections";
import { getCurrentAuthor } from "@/lib/auth/author-auth";

export const metadata = { title: "Предпросмотр подборки", robots: { index: false } };

export default async function CollectionPreviewPage({ params }: { params: Promise<{ slug: string }> }) {
  const author = await getCurrentAuthor();
  if (!author) notFound();
  const collection = await getOwnedCollection((await params).slug, author.id);
  if (!collection) notFound();
  const header = await getPublicSiteHeaderState(author);
  return <CollectionPageView collection={{ ...collection, authorName: author.name, authorAvatarObjectKey: author.avatarObjectKey }} header={header} />;
}
