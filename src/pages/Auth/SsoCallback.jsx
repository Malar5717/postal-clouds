import { AuthenticateWithRedirectCallback } from "@clerk/clerk-react";

import AuthPaper from "./AuthPaper/AuthPaper";

/* Landing point for the Google OAuth round-trip. Clerk reads the callback
   parameters, starts the session and sends the visitor to /welcome where the
   profile gate takes over. Both sign-in and sign-up share this route. */
function SsoCallback() {
  return (
    <AuthPaper>
      <p className="auth-form__note">finishing sign-in…</p>

      <AuthenticateWithRedirectCallback
        signInForceRedirectUrl="/welcome"
        signUpForceRedirectUrl="/welcome"
      />
    </AuthPaper>
  );
}

export default SsoCallback;
