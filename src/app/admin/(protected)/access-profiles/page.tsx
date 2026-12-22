import Link from "next/link";
import { Edit3, Plus, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { Table, TBody, TD, TH, THead, TR, TableWrap } from "@/components/ui/table";
import { Tooltip } from "@/components/ui/tooltip";
import { getAdminAuthorAccessProfiles } from "@/db/queries/author-access-profiles";
import { AdminToasts, type AdminToast } from "../admin-toasts";
import { EmptyState, PageHeader } from "../admin-ui";
import { deleteAuthorAccessProfileAction } from "./actions";
import { getAuthorAccessProfileErrorMessage } from "./messages";

type AccessProfilesPageProps = {
  searchParams: Promise<{
    created?: string;
    deleted?: string;
    error?: string;
  }>;
};

function getSuccessMessage(input: { created?: string; deleted?: string }) {
  if (input.created === "1") {
    return "Профиль создан.";
  }

  if (input.deleted === "1") {
    return "Профиль удален.";
  }

  return null;
}

function AccessProfileActions({
  canDelete,
  profile,
}: {
  canDelete: boolean;
  profile: Awaited<ReturnType<typeof getAdminAuthorAccessProfiles>>[number];
}) {
  return (
    <div className="flex flex-nowrap justify-end gap-1.5">
      <Tooltip label="Изменить">
        <Link
          href={`/admin/access-profiles/${profile.id}/edit`}
          className={buttonVariants({ variant: "outline", size: "icon" })}
          aria-label={`Изменить профиль ${profile.name}`}
        >
          <Edit3 />
        </Link>
      </Tooltip>
      <Tooltip label={canDelete ? "Удалить" : "Нельзя удалить: профиль назначен авторам"}>
        <ConfirmAction
          action={deleteAuthorAccessProfileAction}
          disabled={!canDelete}
          fields={[{ name: "profileId", value: profile.id }]}
          title="Удалить профиль?"
          description={`Профиль «${profile.name}» будет удален. Это возможно только если он не назначен ни одному автору.`}
          triggerLabel="Удалить"
          triggerAriaLabel={`Удалить профиль ${profile.name}`}
          triggerIcon={<Trash2 />}
          triggerSize="icon"
          confirmLabel="Удалить профиль"
        />
      </Tooltip>
    </div>
  );
}

export default async function AccessProfilesPage({ searchParams }: AccessProfilesPageProps) {
  const [profiles, params] = await Promise.all([
    getAdminAuthorAccessProfiles(),
    searchParams,
  ]);
  const errorMessage = getAuthorAccessProfileErrorMessage(params.error);
  const successMessage = getSuccessMessage(params);
  const toastMessages = [
    ...(successMessage ? [{ id: "success", tone: "success" as const, text: successMessage }] : []),
    ...(errorMessage ? [{ id: "error", tone: "error" as const, text: errorMessage }] : []),
  ] satisfies AdminToast[];

  return (
    <div className="flex flex-col gap-5">
      <AdminToasts clearParams={["created", "deleted", "error"]} messages={toastMessages} />

      <PageHeader
        title="Профили доступа"
        description="Наборы правил и лимитов для авторов."
        aside={
          <>
            <Badge variant="outline">{profiles.length} всего</Badge>
            <Link
              href="/admin/access-profiles/new"
              className={buttonVariants({ variant: "default" })}
            >
              <Plus />
              Создать
            </Link>
          </>
        }
      />

      {profiles.length === 0 ? (
        <EmptyState>Профили доступа пока не добавлены.</EmptyState>
      ) : (
        <>
          <div className="grid gap-3 sm:hidden">
            {profiles.map((profile) => {
              const canDelete = profile.authorsCount === 0;

              return (
                <div
                  key={profile.id}
                  className="rounded-lg border border-stone-200 bg-white p-4 shadow-sm"
                >
                  <div className="min-w-0">
                    <div className="break-words font-medium text-stone-950">{profile.name}</div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <Badge variant={profile.canPublishMediaWithoutReview ? "positive" : "outline"}>
                        Записи: {profile.canPublishMediaWithoutReview ? "без проверки" : "с проверкой"}
                      </Badge>
                      <Badge variant={profile.canPublishFranchisesWithoutReview ? "positive" : "outline"}>
                        Серии: {profile.canPublishFranchisesWithoutReview ? "без проверки" : "с проверкой"}
                      </Badge>
                      <Badge variant={profile.canPublishCollectionsWithoutReview ? "positive" : "outline"}>
                        Подборки: {profile.canPublishCollectionsWithoutReview ? "без проверки" : "с проверкой"}
                      </Badge>
                      <Badge variant={profile.canPublishReviewsWithoutReview ? "positive" : "outline"}>
                        Рецензии: {profile.canPublishReviewsWithoutReview ? "без проверки" : "с проверкой"}
                      </Badge>
                      <Badge variant="outline">{profile.authorsCount} авторов</Badge>
                    </div>
                  </div>

                  <div className="mt-4 border-t border-stone-100 pt-3">
                    <AccessProfileActions canDelete={canDelete} profile={profile} />
                  </div>
                </div>
              );
            })}
          </div>

          <TableWrap className="hidden sm:block">
            <Table className="table-fixed">
              <THead>
                <tr>
                  <TH>Профиль</TH>
                  <TH className="w-80">Публикация</TH>
                  <TH className="w-28">Авторы</TH>
                  <TH className="w-28 px-2 text-right">Действия</TH>
                </tr>
              </THead>
              <TBody>
                {profiles.map((profile) => {
                  const canDelete = profile.authorsCount === 0;

                  return (
                    <TR key={profile.id}>
                      <TD className="min-w-0 overflow-hidden">
                        <div className="truncate font-medium text-stone-950">{profile.name}</div>
                      </TD>
                      <TD>
                        <div className="flex flex-wrap gap-1.5">
                          <Badge variant={profile.canPublishMediaWithoutReview ? "positive" : "outline"}>
                            Записи: {profile.canPublishMediaWithoutReview ? "без проверки" : "с проверкой"}
                          </Badge>
                          <Badge variant={profile.canPublishFranchisesWithoutReview ? "positive" : "outline"}>
                            Серии: {profile.canPublishFranchisesWithoutReview ? "без проверки" : "с проверкой"}
                          </Badge>
                          <Badge variant={profile.canPublishCollectionsWithoutReview ? "positive" : "outline"}>
                            Подборки: {profile.canPublishCollectionsWithoutReview ? "без проверки" : "с проверкой"}
                          </Badge>
                          <Badge variant={profile.canPublishReviewsWithoutReview ? "positive" : "outline"}>
                            Рецензии: {profile.canPublishReviewsWithoutReview ? "без проверки" : "с проверкой"}
                          </Badge>
                        </div>
                      </TD>
                      <TD>
                        <Badge variant="outline">{profile.authorsCount}</Badge>
                      </TD>
                      <TD className="px-2">
                        <AccessProfileActions canDelete={canDelete} profile={profile} />
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </TableWrap>
        </>
      )}
    </div>
  );
}
