import { Link } from "react-router-dom";

import AuthCloseButton from "../../../components/AuthCloseButton/AuthCloseButton";
import "./AuthPaper.css";

/* Shared paper frame for the sign-up and sign-in forms.

   The design is one sheet of paper: a red band across the top, a close control
   at the corner, a pill that switches to the other form, a torn zigzag bottom
   edge, and the Clerk attribution below the fields. The page owns the fields
   and the submit logic; this component only supplies the frame so both routes
   stay visually identical. */
function AuthPaper({
  switchLabel = null,
  switchTo = null,
  footerLabel = null,
  footerTo = null,
  children,
}) {
  return (
    <main className="auth-page">
      <div className="auth-page__wrap">
        <section className="auth-paper" aria-label="Account form">
          <span className="auth-paper__band" aria-hidden="true" />

          <AuthCloseButton className="auth-paper__close" />

          {switchTo && (
            <Link className="auth-paper__switch" to={switchTo}>
              <span className="auth-paper__switch-text">{switchLabel}</span>
            </Link>
          )}

          <div className="auth-paper__body">{children}</div>

          <a
            className="auth-paper__brand"
            href="https://clerk.com"
            target="_blank"
            rel="noreferrer"
          >
            powered by <span className="auth-paper__brand-name">clerk</span>
          </a>

          <span className="auth-paper__tear" aria-hidden="true" />
        </section>

        {footerTo && (
          <Link className="auth-page__footer" to={footerTo}>
            <span className="auth-page__footer-text">{footerLabel}</span>{" "}
            <span aria-hidden="true">→</span>
          </Link>
        )}
      </div>
    </main>
  );
}

export default AuthPaper;
