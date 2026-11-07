/** Full-page navigations: the OAuth challenge is a server redirect, not an SPA route. */
export function SignInLinks({ newTab = false, className }: { newTab?: boolean; className?: string }) {
  const extra = newTab ? { target: '_blank', rel: 'noopener' } : {};
  return (
    <>
      <a href="/api/auth/login/google" className={className} {...extra}>
        Sign in with Google
      </a>
      <a href="/api/auth/login/discord" className={className} {...extra}>
        Sign in with Discord
      </a>
    </>
  );
}
