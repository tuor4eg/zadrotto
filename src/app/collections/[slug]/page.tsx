import { buildPublicPageMetadata, NO_INDEX_METADATA } from "@/lib/seo/metadata";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CollectionPageView } from "./collection-page-view";
import { getPublishedEditorialCollectionBySlug } from "@/db/queries/editorial-collections";
import { getPublicSiteHeaderState } from "@/lib/archive/public-site-header";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const collection = await getPublishedEditorialCollectionBySlug((await params).slug);
  if (!collection) return NO_INDEX_METADATA;
  return buildPublicPageMetadata(
    `/collections/${encodeURIComponent(collection.slug)}`,
    collection.title,
    collection.description || `Подборка «${collection.title}» в Гикотеке. Открывай произведения, читай рецензии и пополняй свой архив.`,
    collection.coverUrl,
  );
}

export default async function CollectionPage({ params }: { params: Promise<{ slug: string }> }) {
  const header = await getPublicSiteHeaderState();
  const collection = await getPublishedEditorialCollectionBySlug((await params).slug, header.author?.id);
  if (!collection) notFound();
  return <CollectionPageView collection={collection} header={header} />;
}
