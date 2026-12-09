import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { useAuth } from "@clerk/clerk-react";

import { useSupabase } from "../../lib/SupabaseProvider";
import "./ReadLetter.css";

const DATE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

function formatDate(value) {
  if (!value) return "";

  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? "" : DATE_FORMAT.format(date);
}

/* RLS decides what is readable: senders see their own letters, recipients see
   only DELIVERED ones. A null result is therefore "not available", not an
   error, for both undelivered capsules and foreign ids. */
function ReadLetter() {
  const { letterId } = useParams();
  const { userId } = useAuth();
  const supabase = useSupabase();
  const [letter, setLetter] = useState(null);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!letterId || !supabase) return undefined;

    let cancelled = false;

    async function loadLetter() {
      const { data, error: loadError } = await supabase
        .from("letters")
        .select(
          "id, sender_id, recipient_id, title, content, signature_path, font_size, delivery_type, status, sent_at, delivered_at",
        )
        .eq("id", letterId)
        .maybeSingle();

      if (cancelled) return;

      if (loadError) {
        setError(loadError.message);
        setStatus("error");
        return;
      }

      if (!data) {
        setLetter(null);
        setStatus("missing");
        return;
      }

      setLetter(data);
      setStatus("ready");
    }

    loadLetter();

    return () => {
      cancelled = true;
    };
  }, [letterId, supabase]);

  const isSender = Boolean(userId) && letter?.sender_id === userId;
  const dateLabel = formatDate(letter?.delivered_at || letter?.sent_at);

  return (
    <main className="read-letter">
      <div className="read-letter__shell">
        {status === "loading" && (
          <p className="read-letter__message">opening letter…</p>
        )}

        {status === "error" && (
          <p className="read-letter__message" role="alert">
            {error || "could not open this letter"}
          </p>
        )}

        {status === "missing" && (
          <p className="read-letter__message">this letter is not available.</p>
        )}

        {status === "ready" && letter && (
          <>
            <div className="read-letter__heading">
              <h1 className="read-letter__title">{letter.title}</h1>

              {dateLabel && (
                <p className="read-letter__meta">
                  {isSender ? "sent" : "received"} · {dateLabel}
                </p>
              )}
            </div>

            <article className="read-letter__paper">
              <p
                className="read-letter__body"
                style={
                  letter.font_size
                    ? { fontSize: `${letter.font_size}px` }
                    : undefined
                }
              >
                {letter.content}
              </p>

              {letter.signature_path && (
                <div className="read-letter__foot">
                  <img
                    className="read-letter__signature"
                    src={letter.signature_path}
                    alt="signature"
                  />
                </div>
              )}
            </article>
          </>
        )}
      </div>
    </main>
  );
}

export default ReadLetter;
