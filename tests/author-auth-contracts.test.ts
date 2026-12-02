import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const queries = readFileSync("src/db/queries/author-auth.ts", "utf8");
const operations = readFileSync("src/db/operations/author-auth.ts", "utf8");
const loginActions = readFileSync("src/app/author/login/actions.ts", "utf8");
const loginForm = readFileSync("src/app/author/login/author-login-form.tsx", "utf8");
const registrationActions = readFileSync("src/app/author/register/actions.ts", "utf8");
const registrationPage = readFileSync("src/app/author/register/page.tsx", "utf8");
const registrationForm = readFileSync("src/app/author/register/author-registration-form.tsx", "utf8");
const authFeatures = readFileSync("src/lib/auth/features.ts", "utf8");
const profilePage = readFileSync("src/app/author/(protected)/profile/page.tsx", "utf8");
const profileLayout = readFileSync("src/app/author/(protected)/profile/layout.tsx", "utf8");
const profileNavigation = readFileSync("src/app/author/(protected)/profile/profile-nav.tsx", "utf8");
const profileSessionsPage = readFileSync(
  "src/app/author/(protected)/profile/sessions/page.tsx",
  "utf8",
);
const legacyOnboardingPage = readFileSync("src/app/author/onboarding/page.tsx", "utf8");
const resetPasswordPage = readFileSync("src/app/author/reset-password/page.tsx", "utf8");
const legacySecurityPage = readFileSync("src/app/author/(protected)/settings/security/page.tsx", "utf8");
const passwordField = readFileSync("src/components/auth/password-field.tsx", "utf8");
const registrationTimestamp = readFileSync(
  "src/app/author/register/registration-started-at-input.tsx",
  "utf8",
);
const profileActions = readFileSync("src/app/author/(protected)/profile/actions.ts", "utf8");
const onboardingForm = readFileSync("src/app/author/(protected)/profile/author-onboarding-form.tsx", "utf8");
const reviewForm = readFileSync("src/app/reviews/review-form.tsx", "utf8");
const mediaTypeSettingsPage = readFileSync("src/app/author/(protected)/profile/interests/page.tsx", "utf8");
const forgotActions = readFileSync("src/app/author/forgot-password/actions.ts", "utf8");
const verifyPage = readFileSync("src/app/author/verify-email/page.tsx", "utf8");
const verifyActions = readFileSync("src/app/author/verify-email/actions.ts", "utf8");
const adminNavigation = readFileSync("src/app/admin/(protected)/admin-nav-menu.tsx", "utf8");
const outboxQueries = readFileSync("src/db/queries/email-outbox.ts", "utf8");
const migration = readFileSync("drizzle-archive/pre-baseline/0032_yielding_blockbuster.sql", "utf8");

function functionSource(source: string, name: string, nextName?: string) {
  const start = source.indexOf(`export async function ${name}`);
  const end = nextName ? source.indexOf(`export async function ${nextName}`, start) : source.length;
  assert.notEqual(start, -1, `${name} must exist`);
  return source.slice(start, end === -1 ? source.length : end);
}

describe("author auth persistence contracts", () => {
  it("emits registration only after activation and atomically with the account", () => {
    const register = functionSource(operations, "registerAuthorAccount", "replacePendingAuthorRegistrationEmail");
    const verify = functionSource(operations, "verifyAuthorEmailChallenge", "requestAuthorEmailChange");
    for (const source of [register, verify]) {
      assert.match(source, /runInDomainEventTransaction\(async \(tx, appendEvent\)/);
      assert.equal(source.match(/type: "author\.registration\.submitted"/g)?.length, 1);
    }
    assert.match(register, /if \(!bypassEmailVerification\) \{[\s\S]*insertVerificationChallenge[\s\S]*\} else \{\s*await appendEvent/);
    assert.match(register, /payload: \{ authorId: author\.id \}/);
    assert.match(verify, /if \(!activatedAccount\) return null;[\s\S]*if \(!registrationEvent\) \{\s*await appendEvent/);
    assert.match(verify, /payload: \{ authorId: activatedAccount\.authorId \}/);
    const emailChange = verify.slice(verify.indexOf('if (challenge.purpose === "change_email")'), verify.indexOf('purpose: "change_email" as const'));
    assert.doesNotMatch(emailChange, /appendEvent/);
    for (const source of [
      functionSource(operations, "replacePendingAuthorRegistrationEmail", "verifyAuthorEmailChallenge"),
      functionSource(operations, "resendAuthorEmailVerification", "resetAuthorPassword"),
    ]) {
      assert.doesNotMatch(source, /appendEvent|author\.registration\.submitted/);
    }
  });

  it("gates sessions by expiry, revocation and account state", () => {
    const source = functionSource(queries, "getActiveAuthorSessionByTokenHash", "touchAuthorSession");

    assert.match(source, /isNull\(authorSessions\.revokedAt\)/);
    assert.match(source, /gt\(authorSessions\.expiresAt, now\)/);
    assert.match(source, /isNull\(authorAccounts\.authorId\)/);
    assert.match(source, /eq\(authorAccounts\.status, "active"\)/);
    assert.match(source, /eq\(authorSessions\.authMethod, "access_token"\)[\s\S]*eq\(authorAccounts\.status, "pending_email"\)/);
    assert.doesNotMatch(source, /pending_approval|rejected/);
  });

  it("consumes challenges once and strictly before expiry", () => {
    const generic = functionSource(queries, "consumeAuthorAuthChallenge", "insertAuthorSession");
    assert.match(generic, /isNull\(authorAuthChallenges\.consumedAt\)/);
    assert.match(generic, /gt\(authorAuthChallenges\.expiresAt, now\)/);

    for (const name of ["verifyAuthorEmailChallenge", "resetAuthorPassword"]) {
      const source = functionSource(operations, name);
      assert.match(source, /\.set\(\{ consumedAt: now \}\)/);
      assert.match(source, /isNull\(authorAuthChallenges\.consumedAt\)/);
      assert.match(source, /gt\(authorAuthChallenges\.expiresAt, now\)/);
    }
  });

  it("activates every author immediately after verifying the registration email", () => {
    const verify = functionSource(operations, "verifyAuthorEmailChallenge", "requestAuthorEmailChange");
    assert.match(verify, /set\(\{ status: "active", updatedAt: now \}\)/);
    assert.match(verify, /eq\(authorAccounts\.status, "pending_email"\)/);
    assert.match(verify, /if \(!activatedAccount\) return null/);
    assert.match(verify, /status: "active" as const, purpose: "verify_email" as const/);
    assert.doesNotMatch(verify, /legacyToken|pending_approval|registration_approved|registration_rejected/);
    assert.match(verifyActions, /result \? "\/author\/login\?verified=1"/);
    assert.doesNotMatch(verifyActions, /pending=1/);
    assert.match(operations, /status: bypassEmailVerification \? "active" : "pending_email"/);
    assert.match(profileActions, /current\.session\.authMethod !== "access_token"/);
    assert.doesNotMatch(profileActions, /isFreshAccessTokenSession|15 \* 60/);
    assert.match(profileActions, /getAuthorAccountByAuthorId\(current\.author\.id\)/);
    assert.match(registrationActions, /\/author\/register\?sent=1&email=\$\{encodeURIComponent\(email\)\}/);
    assert.match(registrationActions, /getAuthorAccountByNormalizedLogin\(normalizedLogin\)/);
    assert.match(registrationActions, /verifyPasswordOrDummy\(password, account\?\.passwordHash\)/);
    assert.match(registrationActions, /account\?\.status === "pending_email" && passwordMatches/);
    assert.match(registrationActions, /replacePendingAuthorRegistrationEmail/);
    assert.match(registrationActions, /getUniqueViolationConstraint\(error\)/);
    assert.match(registrationActions, /author_accounts_normalized_login_unique[\s\S]*error: "login-taken"/);
    assert.match(registrationActions, /author_emails_normalized_email_unique[\s\S]*error: "email-taken"/);
    assert.match(registrationActions, /console\.error\("Failed to register author account", error\)[\s\S]*error: "unavailable"/);
    assert.match(registrationForm, /Этот логин уже занят/);
    assert.match(registrationForm, /Этот email уже используется другим аккаунтом/);
    assert.match(registrationForm, /Регистрация временно недоступна\. Попробуй позже/);
    assert.match(registrationForm, /useActionState\(registerAuthorAction, null\)/);
    assert.match(registrationForm, /<AuthorToasts/);
    assert.doesNotMatch(registrationForm, /<Alert/);
    for (const field of ["name", "login", "email", "password", "passwordConfirmation"]) {
      assert.match(registrationForm, new RegExp(`value=\\{${field}\\}`));
    }
    const correction = functionSource(operations, "replacePendingAuthorRegistrationEmail", "verifyAuthorEmailChallenge");
    assert.match(correction, /eq\(authorAccounts\.status, "pending_email"\)/);
    assert.match(correction, /eq\(authorEmails\.isPrimary, true\)/);
    assert.match(correction, /set\(\{ consumedAt: now \}\)[\s\S]*eq\(authorAuthChallenges\.purpose, "verify_email"\)/);
    assert.match(correction, /insertVerificationChallenge/);
    assert.match(registrationPage, /Письмо с подтверждением отправлено[\s\S]*query\.email[\s\S]*На сайт/);
    assert.match(registrationPage, /export const dynamic = "force-dynamic"/);
    assert.match(registrationPage, /if \(!isAuthorRegistrationEnabled\(\)\) notFound\(\)/);
    assert.match(registrationPage, /Регистрация временно недоступна: отправка писем ещё не настроена/);
    assert.doesNotMatch(
      registrationPage,
      /!isAuthorRegistrationEnabled\(\) \|\| !\(await isAuthorEmailDeliveryConfigured\(\)\)\) notFound/,
    );
  });

  it("uses the informative password strength field only for new passwords", () => {
    for (const page of [registrationForm, resetPasswordPage, profilePage]) {
      assert.match(page, /<PasswordField[\s\S]*name="password"/);
      assert.match(page, /autoComplete="new-password"/);
      assert.match(page, /minLength=\{AUTHOR_PASSWORD_MIN_LENGTH\}/);
      assert.match(page, /maxLength=\{AUTHOR_PASSWORD_MAX_LENGTH\}/);
    }
    assert.match(registrationForm, /name="passwordConfirmation"[\s\S]*minLength=\{AUTHOR_PASSWORD_MIN_LENGTH\}[\s\S]*maxLength=\{AUTHOR_PASSWORD_MAX_LENGTH\}/);
    assert.match(onboardingForm, /name="passwordConfirmation"[\s\S]*minLength=\{AUTHOR_PASSWORD_MIN_LENGTH\}[\s\S]*maxLength=\{AUTHOR_PASSWORD_MAX_LENGTH\}/);
    assert.match(passwordField, /Минимум \$\{AUTHOR_PASSWORD_MIN_LENGTH\} символов/);
    assert.match(passwordField, /Сложность пароля:/);
    assert.match(passwordField, /aria-describedby=\{describedBy\}/);
    assert.match(passwordField, /aria-live="polite"/);
    assert.match(passwordField, /aria-hidden="true"/);
    assert.match(passwordField, /weak: "bg-red-500"/);
    assert.match(passwordField, /strong: "bg-emerald-600"/);
    assert.match(passwordField, /Omit<[\s\S]*"type"/);
    assert.match(passwordField, /export function PasswordInput/);
    assert.match(passwordField, /isPasswordVisible \? "text" : "password"/);
    assert.match(passwordField, /Скрыть пароль/);
    assert.match(passwordField, /Показать пароль/);
    assert.match(passwordField, /aria-pressed=\{isPasswordVisible\}/);
    assert.match(registrationForm, /<PasswordInput[\s\S]*name="passwordConfirmation"/);

    assert.doesNotMatch(loginForm, /PasswordField|AUTHOR_PASSWORD_MIN_LENGTH|AUTHOR_PASSWORD_MAX_LENGTH/);
    assert.match(loginForm, /<PasswordInput[\s\S]*name="password"[\s\S]*autoComplete="current-password"/);
    assert.doesNotMatch(loginForm, /name="password"[\s\S]*minLength=/);

    assert.match(profilePage, /<Label htmlFor="newPassword">Новый пароль<\/Label><PasswordField id="newPassword" name="password"/);
    assert.match(profilePage, /name="currentPassword" type="password" autoComplete="current-password"/);
    assert.doesNotMatch(profilePage, /name="currentPassword"[^>]*(?:minLength|maxLength)=/);
    assert.equal(
      profilePage.match(/name="username" autoComplete="username"/g)?.length,
      2,
    );
  });

  it("removes the registration review route while retaining historic model values", () => {
    assert.doesNotMatch(operations, /reviewAuthorRegistration|template: "registration_(?:approved|rejected)"/);
    assert.doesNotMatch(queries, /getPendingAuthorRegistrations/);
    assert.doesNotMatch(adminNavigation, /\/admin\/registration-review/);
    assert.match(readFileSync("src/lib/auth/author-account-model.ts", "utf8"), /pending_approval[\s\S]*rejected[\s\S]*registration_approved[\s\S]*registration_rejected/);
  });

  it("keeps login failures generic and always performs password verification", () => {
    const passwordLogin = functionSource(loginActions, "loginAuthorWithPasswordInline", "loginAuthorInline");
    assert.match(passwordLogin, /verifyPasswordOrDummy\(password, account\?\.passwordHash\)/);
    assert.match(passwordLogin, /if \(!account \|\| !passwordMatches\)/);
    assert.match(passwordLogin, /return \{[\s\S]*error: "invalid"/);
    assert.doesNotMatch(passwordLogin, /not-found|wrong-password|pending_approval|rejected/);
  });

  it("applies the documented session revocation policy", () => {
    const reset = functionSource(operations, "resetAuthorPassword", "cleanupAuthorAuthData");
    assert.match(reset, /update\(authorSessions\)[\s\S]*eq\(authorSessions\.authorId, challenge\.authorId\)/);
    assert.match(profileActions, /revokeAllAuthorSessions\(current\.author\.id, current\.session\.sessionId\)/);
    assert.match(profileActions, /intent === "all"[\s\S]*revokeAllAuthorSessions\(current\.author\.id\)/);
    assert.match(profileActions, /revokeAuthorSessionById\(current\.author\.id, sessionId\)/);
  });

  it("switches email only after consuming its challenge and revokes sessions", () => {
    const verify = functionSource(operations, "verifyAuthorEmailChallenge", "requestAuthorEmailChange");
    assert.match(verify, /challenge\.purpose === "change_email"/);
    assert.match(verify, /set\(\{ isPrimary: false/);
    assert.match(verify, /set\(\{ isPrimary: true, verifiedAt: now/);
    assert.match(verify, /update\(authorSessions\)\.set\(\{ revokedAt: now \}\)/);
    assert.match(profileActions, /updated=email-pending/);
  });

  it("claims outbox rows atomically with bounded leases", () => {
    const claim = functionSource(outboxQueries, "claimPendingEmailOutboxMessages", "updateEmailOutboxStatus");
    assert.match(claim, /Math\.max\(1, Math\.min\(limit, 50\)\)/);
    assert.match(claim, /db\.transaction/);
    assert.match(claim, /for\("update", \{ skipLocked: true \}\)/);
    assert.match(claim, /status: "sending"/);
    assert.match(claim, /status, "sending"[\s\S]*staleLease/);
    assert.match(claim, /leaseToken: randomUUID\(\)/);
    assert.match(claim, /attempts: sql`\$\{emailOutbox.attempts\} \+ 1`/);
    assert.match(outboxQueries, /eq\(emailOutbox\.leaseToken, leaseToken\)/);
    assert.match(outboxQueries, /updatedAt\} > clock_timestamp\(\)/);
  });

  it("adds auth tables without rewriting legacy authors or access tokens", () => {
    for (const table of [
      "author_accounts",
      "author_emails",
      "author_auth_challenges",
      "author_sessions",
      "email_outbox",
    ]) {
      assert.match(migration, new RegExp(`CREATE TABLE "${table}"`));
    }
    assert.doesNotMatch(migration, /(?:DROP|TRUNCATE|UPDATE|DELETE FROM) "?authors"?/i);
    assert.doesNotMatch(migration, /(?:DROP|TRUNCATE|UPDATE|DELETE FROM) "?author_access_tokens"?/i);
    assert.doesNotMatch(migration, /ALTER TABLE "authors"/);
    assert.doesNotMatch(migration, /ALTER TABLE "author_access_tokens"/);
  });

  it("automatically verifies a fragment token through the rate-limited POST action", () => {
    assert.match(verifyPage, /new URLSearchParams\(url\.hash\.slice\(1\)\)/);
    assert.match(verifyPage, /url\.searchParams\.get\("token"\)/);
    assert.match(verifyPage, /url\.searchParams\.delete\("token"\)/);
    assert.match(verifyPage, /window\.history\.replaceState/);
    assert.match(verifyPage, /formRef\.current\.requestSubmit\(\)/);
    assert.match(verifyPage, /action=\{verifyAuthorEmailAction\}/);
    assert.doesNotMatch(verifyPage, /Подтвердить email<\/Button>|verifyAuthorEmailChallenge|hashAuthorAuthChallengeToken/);
    assert.match(verifyActions, /checkAuthorAuthMutationRateLimit\("author-verify", token\)/);
    assert.match(verifyActions, /verifyAuthorEmailChallenge\(hashAuthorAuthChallengeToken\(token\)\)/);
  });

  it("rate limits public auth mutations by their own scopes", () => {
    assert.match(registrationActions, /checkAuthorAuthMutationRateLimit\("author-register"/);
    assert.match(profileActions, /checkAuthorAuthMutationRateLimit\("author-onboarding"/);
    assert.match(profileActions, /checkAuthorAuthMutationRateLimit\("author-verify"/);
    assert.match(forgotActions, /checkAuthorAuthMutationRateLimit\("author-forgot"/);
  });

  it("sets the registration timing field on the client and validates the honeypot", () => {
    assert.match(registrationForm, /<RegistrationStartedAtInput \/>/);
    assert.match(registrationForm, /name="website"/);
    assert.match(registrationTimestamp, /"use client"/);
    assert.match(registrationTimestamp, /useEffect\(\(\) => \{/);
    assert.match(registrationTimestamp, /String\(Date\.now\(\)\)/);
    assert.match(registrationActions, /honeypot \|\| !Number\.isFinite\(formStartedAt\)/);
    assert.match(registrationActions, /fillTime < 1500 \|\| fillTime > 60 \* 60 \* 1000/);
  });

  it("invalidates previous verification challenges when resending", () => {
    const resend = functionSource(operations, "resendAuthorEmailVerification", "resetAuthorPassword");
    const invalidateIndex = resend.indexOf(".set({ consumedAt: now })");
    const insertIndex = resend.indexOf(".insert(authorAuthChallenges)");
    assert.ok(invalidateIndex >= 0 && insertIndex > invalidateIndex);
    assert.match(resend, /eq\(authorAuthChallenges\.purpose, "verify_email"\)/);
    assert.match(resend, /isNull\(authorAuthChallenges\.consumedAt\)/);
  });

  it("warns when no recoverable account is found", () => {
    assert.match(forgotActions, /const account = email \? await getActiveAuthorAccountByPrimaryEmail/);
    assert.match(forgotActions, /if \(account\) \{/);
    assert.match(forgotActions, /redirect\("\/author\/forgot-password\?sent=1"\)/);
    assert.match(forgotActions, /if \(!accountFound\) redirect\("\/author\/forgot-password\?notFound=1"\)/);
    const page = readFileSync("src/app/author/forgot-password/page.tsx", "utf8");
    assert.match(page, /Пользователь с таким email не найден/);
    assert.match(page, /role="alert"/);
  });

  it("logs security settings mutations and notifies the previous email", () => {
    for (const action of [
      "author.password.changed",
      "author.email.changed",
      "author.session.revoked",
    ]) {
      assert.match(profileActions, new RegExp(`action: "${action.replaceAll(".", "\\.")}"`));
    }
    const verify = functionSource(operations, "verifyAuthorEmailChallenge", "requestAuthorEmailChange");
    assert.match(verify, /template: "email_changed"/);
    assert.match(verify, /recipient: oldPrimary\.email/);
  });

  it("invalidates sibling reset and email-change challenges after success", () => {
    const reset = functionSource(operations, "resetAuthorPassword", "cleanupAuthorAuthData");
    assert.match(reset, /returning\(\{ authorId: authorAccounts\.authorId \}\)/);
    assert.match(reset, /if \(!updatedAccount\) return false/);
    assert.match(reset, /eq\(authorAuthChallenges\.purpose, "reset_password"\)[\s\S]*isNull\(authorAuthChallenges\.consumedAt\)/);
    const verify = functionSource(operations, "verifyAuthorEmailChallenge", "requestAuthorEmailChange");
    assert.match(verify, /eq\(authorAuthChallenges\.purpose, "change_email"\)[\s\S]*isNull\(authorAuthChallenges\.consumedAt\)/);
    assert.match(verify, /delete\(authorEmails\)[\s\S]*eq\(authorEmails\.isPrimary, false\)/);
  });

  it("fails closed without email delivery for registration and onboarding", () => {
    assert.match(operations, /onboardExistingAuthor[\s\S]*!bypassEmailVerification[\s\S]*isAuthorEmailDeliveryConfigured\(\)/);
    assert.match(operations, /registerAuthorAccount[\s\S]*!bypassEmailVerification[\s\S]*isAuthorEmailDeliveryConfigured\(\)/);
    assert.match(registrationActions, /!bypassEmailVerification[\s\S]*isAuthorEmailDeliveryConfigured\(\)/);
    assert.match(profileActions, /!bypassEmailVerification[\s\S]*isAuthorEmailDeliveryConfigured\(\)/);
  });

  it("allows explicit email verification bypass outside production only", () => {
    assert.match(authFeatures, /env\.NODE_ENV !== "production"/);
    assert.match(authFeatures, /env\.AUTHOR_REGISTRATION_SKIP_EMAIL_VERIFICATION === "true"/);
    assert.match(operations, /status: bypassEmailVerification \? "active" : "pending_email"/);
    assert.match(operations, /verifiedAt: bypassEmailVerification \? now : null/);
    assert.match(operations, /if \(!bypassEmailVerification\) \{[\s\S]*insertVerificationChallenge/);
    assert.match(profilePage, /bypassEmailVerification[\s\S]*Promise\.resolve\(true\)/);
    assert.match(profileActions, /bypassEmailVerification[\s\S]*updated=credentials/);
    assert.match(registrationPage, /query\.registered === "1"/);
    assert.match(registrationActions, /\/author\/register\?registered=1/);
  });

  it("shows the concrete onboarding credential conflict", () => {
    assert.match(profileActions, /getAuthorCredentialConflicts/);
    assert.match(profileActions, /credentials-taken/);
    assert.match(profileActions, /getUniqueViolationConstraint\(error\)/);
    assert.match(profileActions, /author_accounts_normalized_login_unique[\s\S]*error: "login-taken"/);
    assert.match(profileActions, /author_emails_normalized_email_unique[\s\S]*error: "email-taken"/);
    assert.match(onboardingForm, /Этот логин уже занят/);
    assert.match(onboardingForm, /Этот email уже используется другим аккаунтом/);
    assert.match(onboardingForm, /useActionState/);
    assert.match(onboardingForm, /value=\{login\}/);
    assert.match(onboardingForm, /value=\{email\}/);
    assert.match(onboardingForm, /value=\{password\}/);
    assert.match(onboardingForm, /value=\{passwordConfirmation\}/);
    assert.match(onboardingForm, /<AuthorToasts/);
    assert.doesNotMatch(onboardingForm, /<Alert/);
  });

  it("uses toasts for transient author cabinet feedback", () => {
    for (const source of [profilePage, onboardingForm, mediaTypeSettingsPage]) {
      assert.match(source, /<AuthorToasts/);
    }
    assert.match(reviewForm, /<ArchiveToasts/);
    assert.doesNotMatch(profilePage, /query\.verified \? <Alert|query\.updated \? <Alert/);
    assert.doesNotMatch(mediaTypeSettingsPage, /query\.(?:saved|reset|error) \? <Alert/);
    assert.doesNotMatch(reviewForm, /state\.error \? <Alert/);
  });

  it("uses one canonical protected profile and redirects legacy routes", () => {
    const avatarMenu = readFileSync("src/components/archive/author-avatar-menu.tsx", "utf8");
    assert.match(avatarMenu, /href: "\/author\/profile", label: "Настройки"/);
    assert.match(legacyOnboardingPage, /redirectToAuthorProfile\(searchParams\)/);
    assert.match(legacySecurityPage, /redirectToAuthorProfile\(searchParams\)/);
    assert.match(profilePage, /Логин[\s\S]*account\.login \?\? "—"/);
    assert.doesNotMatch(profilePage, /changeAuthorLoginAction|Сменить логин/);
    assert.doesNotMatch(profileActions, /changeAuthorLoginAction|Автор изменил логин/);
    assert.match(profileActions, /function readPassword[\s\S]*return typeof value === "string" \? value : ""/);
  });

  it("separates general profile settings from session management", () => {
    assert.match(profileLayout, /<ProfileNav/);
    assert.match(profileLayout, /author-dashboard min-w-0/);
    assert.match(profileLayout, /grid min-w-0 gap-6/);
    assert.match(profileLayout, /aside className="min-w-0/);
    assert.match(profileNavigation, /grid w-full min-w-0 max-w-full grid-cols-3 gap-1/);
    assert.doesNotMatch(profileNavigation, /overflow-x-auto/);
    assert.match(profileNavigation, /href: "\/author\/profile"[\s\S]*label: "Общие"/);
    assert.match(profileNavigation, /href: "\/author\/profile\/interests"[\s\S]*label: "Интересы"/);
    assert.match(profileNavigation, /href: "\/author\/profile\/sessions"[\s\S]*label: "Сессии"/);

    assert.doesNotMatch(profilePage, /getAuthorSessions|revokeAuthorSessionAction|Завершить .*сесси|Выйти везде/);
    assert.match(profileSessionsPage, /getAuthorSessions\(current\.author\.id\)/);
    assert.match(profileSessionsPage, /revokeAuthorSessionAction/);
    assert.match(profileSessionsPage, /Завершить остальные сессии/);
    assert.match(profileSessionsPage, /Выйти везде/);
  });

  it("loads profile email state without normalized credentials", () => {
    const source = functionSource(queries, "getAuthorProfileAccountState", "getAuthorSessions");
    assert.match(source, /login: authorAccounts\.login/);
    assert.match(source, /primaryEmail: authorEmails\.email/);
    assert.doesNotMatch(source, /normalizedLogin|normalizedEmail/);
  });

  it("returns verified same-browser authors to profile and clears changed-email sessions", () => {
    assert.match(verifyActions, /getCurrentAuthorSession\(\)/);
    assert.match(verifyActions, /current\?\.author\.id === result\.authorId[\s\S]*clearAuthorSessionCookie\(\)/);
    assert.match(verifyActions, /\/author\/profile\?verified=1/);
    assert.match(verifyActions, /author\.email\.changed[\s\S]*stage: "confirmed"/);
    assert.match(verifyActions, /\/author\/login\?emailChanged=1/);
  });
});
