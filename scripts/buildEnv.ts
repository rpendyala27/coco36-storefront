/**
 * Settings the shop cannot work without. Vite compiles them into the bundle,
 * so a missing one is only seen after the deploy: checkout calls the shop's
 * own address, or every page says the shop is unavailable.
 */
const REQUIRED = ['VITE_API_URL', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'VITE_RAZORPAY_KEY_ID'] as const;

/** Names only, never a value: the result is printed in the build log. */
export function missingBuildEnv(env: NodeJS.ProcessEnv): string[] {
  return REQUIRED.filter((name) => !env[name]?.trim());
}
