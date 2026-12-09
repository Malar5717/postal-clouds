import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useAuth, useSignIn } from "@clerk/clerk-react";

import AuthField from "../AuthField";
import AuthPaper from "../AuthPaper/AuthPaper";
import { AuthDivider, AuthGoogleButton } from "../AuthOAuth";
import clerkErrorMessage from "../clerkErrorMessage";

/* Same paper as sign-up, with only the fields needed to authenticate. Clerk
   accepts an email or username as the identifier; the label stays "email
   address" to match the design.

   Besides the password form this sheet can show an email-code second factor,
   the "forgot password?" request, and the reset-code + new-password state.
   Every state stays on the same paper. */
function SignIn() {
  const { isLoaded: authLoaded, isSignedIn } = useAuth();
  const { isLoaded, signIn, setActive } = useSignIn();
  const navigate = useNavigate();

  const [step, setStep] = useState("credentials");
  const [emailAddress, setEmailAddress] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  if (authLoaded && isSignedIn) return <Navigate to="/welcome" replace />;

  async function finish(attempt) {
    await setActive({ session: attempt.createdSessionId });
    navigate("/welcome", { replace: true });
  }

  function backToCredentials() {
    setError("");
    setCode("");
    setNewPassword("");
    setPassword("");
    setStep("credentials");
  }

  async function continueWithGoogle() {
    if (pending || !isLoaded) return;

    setPending(true);
    setError("");

    try {
      await signIn.authenticateWithRedirect({
        strategy: "oauth_google",
        redirectUrl: "/auth/sso-callback",
        redirectUrlComplete: "/welcome",
      });
    } catch (caught) {
      setError(clerkErrorMessage(caught));
      setPending(false);
    }
  }

  async function submitCredentials(event) {
    event.preventDefault();

    if (pending || !isLoaded) return;

    setPending(true);
    setError("");

    try {
      const attempt = await signIn.create({
        identifier: emailAddress.trim(),
        password,
      });

      if (attempt.status === "complete") {
        await finish(attempt);
        return;
      }

      if (attempt.status === "needs_second_factor") {
        const emailFactor = attempt.supportedSecondFactors?.find(
          (factor) => factor.strategy === "email_code",
        );

        if (emailFactor) {
          await signIn.prepareSecondFactor({
            strategy: "email_code",
            emailAddressId: emailFactor.emailAddressId,
          });
          setStep("second-factor");
          return;
        }

        setError("this account needs a second verification step.");
        return;
      }

      setError("this sign-in needs another step. check your clerk settings.");
    } catch (caught) {
      setError(clerkErrorMessage(caught));
    } finally {
      setPending(false);
    }
  }

  async function submitSecondFactor(event) {
    event.preventDefault();

    if (pending || !isLoaded) return;

    setPending(true);
    setError("");

    try {
      const attempt = await signIn.attemptSecondFactor({
        strategy: "email_code",
        code: code.trim(),
      });

      if (attempt.status === "complete") {
        await finish(attempt);
        return;
      }

      setError("that code did not finish sign-in. check it and try again.");
    } catch (caught) {
      setError(clerkErrorMessage(caught));
    } finally {
      setPending(false);
    }
  }

  async function submitResetRequest(event) {
    event.preventDefault();

    if (pending || !isLoaded) return;

    setPending(true);
    setError("");

    try {
      const attempt = await signIn.create({
        strategy: "reset_password_email_code",
        identifier: emailAddress.trim(),
      });

      if (attempt.status === "needs_first_factor") {
        setStep("reset-verify");
        return;
      }

      setError("could not start a password reset. check the email address.");
    } catch (caught) {
      setError(clerkErrorMessage(caught));
    } finally {
      setPending(false);
    }
  }

  async function submitReset(event) {
    event.preventDefault();

    if (pending || !isLoaded) return;

    setPending(true);
    setError("");

    try {
      const attempt = await signIn.attemptFirstFactor({
        strategy: "reset_password_email_code",
        code: code.trim(),
        password: newPassword,
      });

      if (attempt.status === "complete") {
        await finish(attempt);
        return;
      }

      setError("that code did not reset the password. check it and try again.");
    } catch (caught) {
      setError(clerkErrorMessage(caught));
    } finally {
      setPending(false);
    }
  }

  let form;

  if (step === "credentials") {
    form = (
      <form className="auth-form" onSubmit={submitCredentials} noValidate>
        <AuthGoogleButton
          label="sign in using google"
          onClick={continueWithGoogle}
          disabled={pending || !isLoaded}
        />

        <AuthDivider />

        <AuthField
          id="signin-email"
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
          id="signin-password"
          label="PASSWORD"
          type="password"
          name="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="current-password"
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

          <button
            type="button"
            className="auth-form__link"
            onClick={() => {
              setError("");
              setStep("reset-request");
            }}
          >
            forgot password?
          </button>
        </div>
      </form>
    );
  } else if (step === "second-factor") {
    form = (
      <form className="auth-form" onSubmit={submitSecondFactor} noValidate>
        <p className="auth-form__note">
          we emailed a verification code to finish signing in.
        </p>

        <AuthField
          id="signin-code"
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
            onClick={backToCredentials}
          >
            back
          </button>
        </div>
      </form>
    );
  } else if (step === "reset-request") {
    form = (
      <form className="auth-form" onSubmit={submitResetRequest} noValidate>
        <p className="auth-form__note">
          enter your email address and we will send a reset code.
        </p>

        <AuthField
          id="signin-reset-email"
          label="EMAIL ADDRESS"
          type="email"
          name="email"
          value={emailAddress}
          onChange={(event) => setEmailAddress(event.target.value)}
          autoComplete="email"
          inputMode="email"
          required
        />

        <div className="auth-form__actions">
          <button
            type="submit"
            className="auth-form__confirm"
            disabled={pending || !isLoaded}
          >
            {pending ? "sending…" : "send code"}
          </button>

          <button
            type="button"
            className="auth-form__back"
            onClick={backToCredentials}
          >
            back
          </button>
        </div>
      </form>
    );
  } else {
    form = (
      <form className="auth-form" onSubmit={submitReset} noValidate>
        <p className="auth-form__note">
          we emailed a reset code to {emailAddress.trim()}.
        </p>

        <AuthField
          id="signin-reset-code"
          label="CODE"
          type="text"
          name="code"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          autoComplete="one-time-code"
          inputMode="numeric"
          required
        />

        <AuthField
          id="signin-reset-password"
          label="NEW PASSWORD"
          type="password"
          name="newPassword"
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
          autoComplete="new-password"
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
            onClick={backToCredentials}
          >
            back
          </button>
        </div>
      </form>
    );
  }

  return (
    <AuthPaper
      switchLabel="sign up"
      switchTo="/auth/sign-up"
      footerLabel="signup"
      footerTo="/auth/sign-up"
    >
      {form}

      {error && (
        <p className="auth-form__error" role="alert">
          {error}
        </p>
      )}
    </AuthPaper>
  );
}

export default SignIn;
