import { AUTHOR_EMAIL_MAX_LENGTH } from "@/lib/auth/author-account";

const reasons = {
  turnstile: "Не пройдена проверка Turnstile",
  empty_identity: "Не указан логин или email",
  empty_password: "Не указан пароль",
  lookup_failed: "Не удалось уточнить причину отказа",
  unknown: "Аккаунт не найден",
  blocked: "Автор заблокирован",
  merged: "Профиль объединён с другим",
  system: "Системный профиль",
  pending_email: "Ожидается подтверждение email",
  pending_approval: "Регистрация ожидает одобрения",
  rejected: "Регистрация отклонена",
  unverified: "Email не подтверждён",
  secondary: "Email не является основным",
  unavailable: "Аккаунт недоступен для входа",
  mismatch: "Неверный пароль",
} as const;

type RejectedAccount = {
  status: string;
  blockedAt: Date | null;
  mergedIntoAuthorId: number | null;
  isSystem: boolean;
  verifiedAt?: Date | null;
  isPrimary?: boolean;
};

export function rejectedAccountReason(account: RejectedAccount | null): keyof typeof reasons {
  if (!account) return "unknown";
  if (account.blockedAt) return "blocked";
  if (account.mergedIntoAuthorId) return "merged";
  if (account.isSystem) return "system";
  const { status } = account;
  if (status === "pending_email" || status === "pending_approval" || status === "rejected") return status;
  if (account.verifiedAt === null) return "unverified";
  if (account.isPrimary === false) return "secondary";
  return "unavailable";
}

export function authorLoginFailure(identity: string, reason: keyof typeof reasons, authorId?: number) {
  const login = identity.slice(0, AUTHOR_EMAIL_MAX_LENGTH);
  return {
    action: "author.login.failed",
    actorType: "author",
    status: "failure",
    entityType: authorId ? "author" : null,
    entityId: authorId ?? null,
    entityLabel: authorId ? `Автор #${authorId}` : null,
    message: `Неудачный вход автора. ${reasons[reason]}.`,
    metadata: {
      authMethod: "password",
      reason,
      login,
      accountFound: reason === "turnstile" || reason === "lookup_failed" || !identity ? null : Boolean(authorId),
      ...(reason === "turnstile" ? { challengeRequired: true } : {}),
    },
  } as const;
}
