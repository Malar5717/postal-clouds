import { SignIn as ClerkSignIn } from "@clerk/clerk-react";

import AuthCloseButton from "../../../components/AuthCloseButton/AuthCloseButton";

function SignIn() {
  return (
    <>
      <AuthCloseButton />
      <ClerkSignIn
        routing="path"
        path="/auth/sign-in"
        signUpUrl="/auth/sign-up"
        fallbackRedirectUrl="/welcome"
      />
    </>
  );
}

export default SignIn;

// Clerk's prebuilt authentication component
