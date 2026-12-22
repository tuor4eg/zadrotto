import { Suspense } from "react";
import { ArchiveToasts } from "@/components/ui/archive-toasts";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { CollectionForm } from "@/app/admin/(protected)/collections/collection-form";
import { PublicSiteHeader } from "@/components/archive/public-site-header";
import { buttonVariants } from "@/components/ui/button";
import { getCollectionSettings } from "@/db/queries/collection-settings";
import { getAccessibleMediaTypeOptions } from "@/db/queries/media-types";
import { getOwnedCollection } from "@/db/queries/user-collections";
import { getPublicSiteHeaderState } from "@/lib/archive/public-site-header";
import { getCurrentAuthor } from "@/lib/auth/author-auth";
import { getCollectionEditorBlocks } from "@/lib/collections/editor-blocks";
import { saveUserCollectionAction } from "./actions";

export async function CollectionEditor({ slug, saved }: { slug?: string; saved?: boolean }) {
  const author = await getCurrentAuthor();
  if (!author) notFound();
  const collection = slug ? await getOwnedCollection(slug, author.id) : null;
  if (slug && !collection) notFound();
  if (collection && !["draft", "rejected", "approved"].includes(collection.reviewStatus)) redirect("/collections?tab=mine");

  const [header, mediaTypes, limits] = await Promise.all([
    getPublicSiteHeaderState(),
    getAccessibleMediaTypeOptions(author.id),
    getCollectionSettings(),
  ]);
  const target = collection ? { slug: collection.slug, version: collection.version } : null;
  return <main className="archive-page flex min-h-0 flex-1 flex-col px-3 pb-3 pt-3 text-stone-950 sm:px-5 sm:pb-5 lg:px-7 lg:pb-7">
    <div className="mx-auto flex w-full max-w-[1480px] flex-1 flex-col gap-3">
      <PublicSiteHeader {...header.headerProps} />
      <section
        className="archive-paper archive-panel archive-panel-overflow-visible relative z-10 flex min-w-0 flex-1 flex-col p-5 sm:p-6 media-carrier-font-pc-steam [&_*]:[font-family:inherit]"
        data-seasonal-surface={collection ? "collection-edit" : "collection-new"}
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-serif text-3xl leading-none text-stone-950 sm:text-4xl">
              {collection ? "Редактирование подборки" : "Новая подборка"}
            </h1>
            <p className="mt-2 text-sm text-stone-600">
              {author.canPublishCollectionsWithoutReview
                ? "Черновик можно сохранить или сразу опубликовать."
                : "Черновик можно сохранить или отправить на проверку."}
            </p>
          </div>
          <nav className="flex flex-wrap items-center gap-2">
            {collection && <Link target="_blank" rel="noopener" className={buttonVariants({ variant: "outline", size: "sm" })} href={`/collections/${collection.slug}/preview`}>Предпросмотр</Link>}
            <Link className={buttonVariants({ variant: "outline", size: "sm" })} href="/collections?tab=mine">Назад к подборкам</Link>
          </nav>
        </div>
        {saved && <Suspense fallback={null}>
          <ArchiveToasts clearParams={["saved"]} messages={[{ id: "collection-saved", tone: "success", text: collection?.reviewStatus === "approved" ? "Подборка сохранена." : "Черновик подборки сохранён." }]} />
        </Suspense>}
        {collection?.reviewStatus === "rejected" && <p className="mt-4 whitespace-pre-wrap break-words text-sm text-amber-900">Подборка отклонена. {collection.reviewReason}</p>}
        <CollectionForm
          archive
          key={collection?.version ?? "new"}
          action={saveUserCollectionAction.bind(null, target)}
          canPublishWithoutReview={author.canPublishCollectionsWithoutReview}
          reviewStatus={collection?.reviewStatus === "rejected" || collection?.reviewStatus === "approved" ? collection.reviewStatus : "draft"}
          limits={limits}
          mediaTypes={mediaTypes}
          series={[]}
          initial={collection ? {
            id: collection.id,
            title: collection.title,
            description: collection.description,
            coverUrl: collection.coverUrl,
            blocks: getCollectionEditorBlocks(collection.blocks, mediaTypes),
          } : undefined}
        />
      </section>
    </div>
  </main>;
}
