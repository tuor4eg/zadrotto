import type { ComponentProps } from "react";
import { EditorialCollectionView } from "@/components/archive/editorial-collection-view";
import { PublicSiteHeader } from "@/components/archive/public-site-header";
import type { getPublicSiteHeaderState } from "@/lib/archive/public-site-header";

type Props = {
  collection: ComponentProps<typeof EditorialCollectionView>["collection"];
  header: Awaited<ReturnType<typeof getPublicSiteHeaderState>>;
};

export function CollectionPageView({ collection, header }: Props) {
  const { author, headerProps } = header;
  return (
    <main className="archive-page min-h-screen px-3 py-4 text-stone-950 sm:px-5 lg:px-7">
      <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-3">
        <PublicSiteHeader {...headerProps} />
        <div className="w-full min-w-0">
          <EditorialCollectionView
            collection={collection}
            currentAuthor={Boolean(author)}
            ratingAuthor={author ? { name: author.name, code: author.code } : null}
            viewerAuthorId={author?.id ?? null}
          />
        </div>
      </div>
    </main>
  );
}
