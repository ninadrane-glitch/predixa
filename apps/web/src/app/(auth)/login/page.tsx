import { LoginForm } from "./login-form";

/**
 * Resolves the ?expired=1 deep link on the server so the client form can take
 * the banner state as a plain prop. Reading it here instead of from `window`
 * in an effect keeps the client component free of a mount-time state write,
 * which React Compiler cannot optimise around.
 */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const requested = params.expired;
  const expired = Array.isArray(requested) ? requested[0] : requested;

  return <LoginForm sessionExpired={expired === "1"} />;
}
