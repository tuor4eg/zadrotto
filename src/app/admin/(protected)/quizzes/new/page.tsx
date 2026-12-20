import { ArrowLeft } from "lucide-react";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import { getPublishedFranchiseOptions } from "@/db/queries/franchises";
import { getAllMediaTypeOptions } from "@/db/queries/media-types";
import { getQuizQuestionTemplates } from "@/db/queries/quiz-question-templates";
import { getDefaultQuizPeriod } from "@/lib/quizzes/admin-time";

import { PageHeader } from "../../admin-ui";
import { createQuizAction } from "../actions";
import { QuizForm } from "../quiz-form";

export default async function NewQuizPage() {
  const [mediaTypes, questionTemplates, series] = await Promise.all([
    getAllMediaTypeOptions(),
    getQuizQuestionTemplates(),
    getPublishedFranchiseOptions(),
  ]);
  const defaultPeriod = getDefaultQuizPeriod();

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Новый квиз"
        description="Создайте вопрос и укажите правильные ответы."
        aside={(
          <Link className={buttonVariants({ variant: "outline" })} href="/admin/quizzes">
            <ArrowLeft />
            Назад
          </Link>
        )}
      />
      <QuizForm
        action={createQuizAction}
        defaultEndsAt={defaultPeriod.endsAt}
        defaultStartsAt={defaultPeriod.startsAt}
        series={series}
        mediaTypes={mediaTypes}
        questionTemplates={questionTemplates}
      />
    </div>
  );
}
