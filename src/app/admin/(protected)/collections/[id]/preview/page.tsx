import Link from "next/link";
import { notFound } from "next/navigation";

import { EditorialCollectionView } from "@/components/archive/editorial-collection-view";
import { buttonVariants } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form";
import { getEditorialCollectionById } from "@/db/queries/editorial-collections";
import { requireAdminUser } from "@/lib/auth/admin-auth";
import { reviewCollectionAction } from "../../actions";

export default async function CollectionPreviewPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  await requireAdminUser();
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const collection = await getEditorialCollectionById(id);
  if (!collection || (collection.authorId !== null && collection.reviewStatus !== "pending")) notFound();
  const review = collection.authorId !== null;
  const error = (await searchParams).error;
  return <div className="grid gap-4">
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-amber-50 p-3 text-sm">
      <span>Предпросмотр. Эта страница доступна только администратору.</span>
      <Link className={buttonVariants({ size: "sm", variant: "outline" })} href={review ? "/admin/collections/review" : `/admin/collections/${id}/edit`}>
        {review ? "К очереди" : "Вернуться к редактированию"}
      </Link>
    </div>
    <div className="archive-page rounded-md p-3"><EditorialCollectionView collection={collection} currentAuthor={false} /></div>
    {review && <section className="grid justify-items-start gap-4 rounded-md border bg-white p-4">
      <form action={reviewCollectionAction}>
        <input type="hidden" name="collectionId" value={id} />
        <input type="hidden" name="version" value={collection.version} />
        <button className={buttonVariants()} name="decision" value="approve">Одобрить и опубликовать</button>
      </form>
      <form action={reviewCollectionAction} className="grid w-full justify-items-start gap-2">
        <input type="hidden" name="collectionId" value={id} />
        <input type="hidden" name="version" value={collection.version} />
        <label htmlFor="reason">Причина возврата для автора</label>
        <Textarea id="reason" name="reason" required maxLength={1000} />
        {error === "reason" && <p role="alert">Укажите причину возврата длиной до 1 000 символов.</p>}
        <button className={buttonVariants({ variant: "outline" })} name="decision" value="reject">Вернуть на доработку</button>
      </form>
    </section>}
  </div>;
}
