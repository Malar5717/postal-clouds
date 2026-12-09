/* Clerk returns an Error-like object with an `errors` array. Prefer the long
   message, which Clerk already writes for humans, then fall back. */
export default function clerkErrorMessage(
  error,
  fallback = "something went wrong. try again.",
) {
  const first = error?.errors?.[0];

  return (
    first?.longMessage ||
    first?.message ||
    error?.message ||
    fallback
  );
}
