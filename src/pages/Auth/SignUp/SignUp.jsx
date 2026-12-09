import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useAuth, useSignUp } from "@clerk/clerk-react";

import AuthField from "../AuthField";
import AuthPaper from "../AuthPaper/AuthPaper";
import { AuthDivider, AuthGoogleButton } from "../AuthOAuth";
import clerkErrorMessage from "../clerkErrorMessage";

/* Sign-up uses the same paper as sign-in, with the fields the profile flow
   needs: name, username (ProfileSetup stores it), email and password.
   Clerk may require an email code; that becomes a second state on the same
   sheet instead of sending the user back to Clerk's prebuilt card. */
function SignUp() {
  const { isLoaded: authLoaded, isSignedIn } = useAuth();
  const { isLoaded, signUp, setActive } = useSignUp();
  const navigate = useNavigate();

  const [step, setStep] = useState("details");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [username, setUsername] = useState("");
  const [emailAddress, setEmailAddress] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  if (authLoaded && isSignedIn) return <Navigate to="/welcome" replace />;

  async function finish(attempt) {
    await setActive({ session: attempt.createdSessionId });
    navigate("/welcome", { replace: true });
  }

  async function continueWithGoogle() {
    if (pending || !isLoaded) return;

    setPending(true);
    setError("");

    try {
      await signUp.authenticateWithRedirect({
        strategy: "oauth_google",
        redirectUrl: "/auth/sso-callback",
        redirectUrlComplete: "/welcome",
      });
    } catch (caught) {
      setError(clerkErrorMessage(caught));
      setPending(false);
    }
  }

  async function submitDetails(event) {
    event.preventDefault();

    if (pending || !isLoaded) return;

    setPending(true);
    setError("");

    try {
      const attempt = await signUp.create({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        username: username.trim(),
        emailAddress: emailAddress.trim(),
        password,
      });

      if (attempt.status === "complete") {
        await finish(attempt);
        return;
      }

      if (attempt.unverifiedFields?.includes("email_address")) {
        await signUp.prepareEmailAddressVerification({
          strategy: "email_code",
        });
        setStep("verify");
        return;
      }

      setError(
        attempt.missingFields?.length
          ? `sign-up needs: ${attempt.missingFields.join(", ")}`
          : "sign-up could not be completed. check your clerk settings.",
      );
    } catch (caught) {
      setError(clerkErrorMessage(caught));
    } finally {
      setPending(false);
    }
  }

  async function submitCode(event) {
    event.preventDefault();

    if (pending || !isLoaded) return;

    setPending(true);
    setError("");

    try {
      const attempt = await signUp.attemptEmailAddressVerification({
        code: code.trim(),
      });

      if (attempt.status === "complete") {
        await finish(attempt);
        return;
      }

      setError("that code did not finish sign-up. check it and try again.");
    } catch (caught) {
      setError(clerkErrorMessage(caught));
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthPaper
      switchLabel="sign in"
      switchTo="/auth/sign-in"
      footerLabel="signin"
      footerTo="/auth/sign-in"
    >
      {step === "details" ? (
        <form className="auth-form" onSubmit={submitDetails} noValidate>
          <AuthGoogleButton
            label="sign up using google"
            onClick={continueWithGoogle}
            disabled={pending || !isLoaded}
          />

          <AuthDivider />

          <AuthField
            id="signup-first-name"
            label="FIRST NAME"
            type="text"
            name="firstName"
            value={firstName}
            onChange={(event) => setFirstName(event.target.value)}
            autoComplete="given-name"
            required
          />

          <AuthField
            id="signup-last-name"
            label="LAST NAME"
            type="text"
            name="lastName"
            value={lastName}
            onChange={(event) => setLastName(event.target.value)}
            autoComplete="family-name"
            required
          />

          <AuthField
            id="signup-username"
            label="USERNAME"
            type="text"
            name="username"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="username"
            required
          />

          <AuthField
            id="signup-email"
            label="EMAIL ADDRESS"
            type="email"
            name="email"
            value={emailAddress}
            onChange={(event) => setEmailAddress(event.target.value)}
            autoComplete="email"
            inputMode="email"
            required
          />

          <AuthField
            id="signup-password"
            label="PASSWORD"
            type="password"
            name="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="new-password"
            required
          />

          <div id="clerk-captcha" />

          <div className="auth-form__actions">
            <button
              type="submit"
              className="auth-form__confirm"
              disabled={pending || !isLoaded}
            >
              {pending ? "confirming…" : "confirm"}
            </button>
          </div>

          {error && (
            <p className="auth-form__error" role="alert">
              {error}
            </p>
          )}
        </form>
      ) : (
        <form className="auth-form" onSubmit={submitCode} noValidate>
          <p className="auth-form__note">
            we emailed a code to {emailAddress.trim()}.
          </p>

          <AuthField
            id="signup-code"
            label="CODE"
            type="text"
            name="code"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            autoComplete="one-time-code"
            inputMode="numeric"
            required
          />

          <div className="auth-form__actions">
            <button
              type="submit"
              className="auth-form__confirm"
              disabled={pending || !isLoaded}
            >
              {pending ? "confirming…" : "confirm"}
            </button>

            <button
              type="button"
              className="auth-form__back"
              onClick={() => {
                setError("");
                setStep("details");
              }}
            >
              back
            </button>
          </div>

          {error && (
            <p className="auth-form__error" role="alert">
              {error}
            </p>
          )}
        </form>
      )}
    </AuthPaper>
  );
}

export default SignUp;
