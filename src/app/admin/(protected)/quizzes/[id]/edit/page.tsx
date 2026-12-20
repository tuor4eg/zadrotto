import { getAdminAnswerGroups } from "@/db/queries/quiz-answer-groups";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { buttonVariants } from "@/components/ui/button";
import { getAdminQuizById } from "@/db/queries/quizzes";
import { getPublishedFranchiseOptions } from "@/db/queries/franchises";
import { getAllMediaTypeOptions } from "@/db/queries/media-types";
import { getQuizQuestionTemplates } from "@/db/queries/quiz-question-templates";

import { PageHeader } from "../../../admin-ui";
import { updateQuizAction } from "../../actions";
import { QuizForm } from "../../quiz-form";

export default async function EditQuizPage({
  params, searchParams,
}: {
  searchParams: Promise<{ invalidAnswers?: string }>;
  params: Promise<{ id: string }>;
}) {
  const { id: idValue } = await params;
  const id = Number(idValue);
  const [item, mediaTypes, questionTemplates, series] = await Promise.all([
    getAdminQuizById(id),
    getAllMediaTypeOptions(),
    getQuizQuestionTemplates(),
    getPublishedFranchiseOptions(),
  ]);

  if (!item) notFound();

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Редактирование квиза"
        description={item.audioUrl ? "Угадай мелодию" : item.question ?? "Квиз с изображением"}
        aside={(
          <Link className={buttonVariants({ variant: "outline" })} href="/admin/quizzes">
            <ArrowLeft />
            Назад
          </Link>
        )}
      />
      {(await searchParams).invalidAnswers === "1" ? (
        <p role="alert">Не удалось включить квиз. Проверьте доступность записей и пересечения между ответами, затем сохраните изменения.</p>
      ) : null}
      <QuizForm
        action={updateQuizAction}
        item={item}
        initialGroups={item.type === "guess-all" ? await getAdminAnswerGroups(id) : []}
        series={series}
        mediaTypes={mediaTypes}
        questionTemplates={questionTemplates}
      />
    </div>
  );
}
