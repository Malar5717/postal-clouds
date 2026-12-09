import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@clerk/clerk-react";

import { useSupabase } from "../../lib/SupabaseProvider";
import LampTransition from "../../components/effects/LampTransition";
import "./PostOfficeDesk.css";

/* The sent shelf lists every posted letter the signed-in user wrote, including
   capsules still waiting in SCHEDULED and letters still IN_TRANSIT. */
function PostOfficeDesk() {
  const { userId } = useAuth();
  const supabase = useSupabase();
  const [letters, setLetters] = useState([]);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedId, setSelectedId] = useState(null);
  const [lampPlaying, setLampPlaying] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    if (!userId || !supabase) return undefined;

    let cancelled = false;

    async function loadLetters() {
      const { data, error: loadError } = await supabase
        .from("letters")
        .select("id, title, status, sent_at, scheduled_for")
        .eq("sender_id", userId)
        .in("status", ["SCHEDULED", "SENT", "IN_TRANSIT", "DELIVERED"])
        .order("sent_at", { ascending: false })
        .order("created_at", { ascending: false });

      if (cancelled) return;

      if (loadError) {
        setError(loadError.message);
        setStatus("error");
        return;
      }

      setLetters(data ?? []);
      setStatus("ready");
    }

    loadLetters();

    return () => {
      cancelled = true;
    };
  }, [userId, supabase, reloadKey]);

  function retry() {
    setStatus("loading");
    setError("");
    setReloadKey((key) => key + 1);
  }

  return (
    <main className="house-desk">
      <div className="post-office-desk__art">
        <h2 className="house-desk__heading">sent</h2>
        <section className="house-desk__inbox">
          {status === "loading" && (
            <p className="house-desk__message">loading letters…</p>
          )}

          {status === "error" && (
            <div className="house-desk__message">
              <p>{error || "could not load letters"}</p>
              <button
                type="button"
                className="house-desk__retry"
                onClick={retry}
              >
                try again
              </button>
            </div>
          )}

          {status === "ready" && letters.length === 0 && (
            <p className="house-desk__message">no letters sent yet.</p>
          )}

          {status === "ready" && letters.length > 0 && (
            <ul>
              {letters.map((letter) => (
                <li key={letter.id}>
                  <button
                    type="button"
                    className="house-desk__letter"
                    aria-pressed={letter.id === selectedId}
                    onClick={() => setSelectedId(letter.id)}
                  >
                    {letter.title}
                    {letter.status === "SCHEDULED" && (
                      <span className="post-office-desk__tag">sealed</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <button
          type="button"
          className="house-desk__read-button"
          disabled={selectedId === null || lampPlaying}
          onClick={() => navigate(`/letters/${selectedId}`)}
        >
          read
        </button>

        <div className="post-office-desk__actions">
          <button
            type="button"
            className="house-desk__write-button"
            disabled={lampPlaying}
            onClick={() => setLampPlaying(true)}
          >
            write
          </button>

          <button
            type="button"
            className="house-desk__write-button"
            disabled={lampPlaying}
            onClick={() => navigate("/post-office/drafts")}
          >
            drafts
          </button>
        </div>

        <LampTransition
          play={lampPlaying}
          group="write-post-office"
          onComplete={() => {
            setLampPlaying(false);
            navigate("/post-office/compose");
          }}
        />
      </div>
    </main>
  );
}

export default PostOfficeDesk;
