import { CollectionEditor } from "../../editor";

export const metadata = { title: "Редактирование подборки", robots: { index: false } };

export default async function EditCollectionPage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  return <CollectionEditor slug={(await params).slug} saved={(await searchParams).saved === "1"} />;
}
