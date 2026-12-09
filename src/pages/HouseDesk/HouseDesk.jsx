import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@clerk/clerk-react";

import { useSupabase } from "../../lib/SupabaseProvider";
import LampTransition from "../../components/effects/LampTransition";
import StampsOverlay from "./StampsOverlay";
import "./HouseDesk.css";

/* The received shelf shows only letters pg_cron has marked DELIVERED. RLS
   applies the same rule, so an undelivered capsule never reaches the client. */
function HouseDesk() {
  const { userId } = useAuth();
  const supabase = useSupabase();
  const [letters, setLetters] = useState([]);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedId, setSelectedId] = useState(null);
  const [stampsOpen, setStampsOpen] = useState(false);
  const [lampPlaying, setLampPlaying] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    if (!userId || !supabase) return undefined;

    let cancelled = false;

    async function loadLetters() {
      const { data, error: loadError } = await supabase
        .from("letters")
        .select("id, title, delivered_at")
        .eq("recipient_id", userId)
        .eq("status", "DELIVERED")
        .order("delivered_at", { ascending: false });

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
      <div className="house-desk__art">

        <button
          type="button"
          className="house-desk__stamps-button"
          onClick={() => setStampsOpen(true)}
          aria-label="Open stamp collection"
        />

        <h2 className="house-desk__heading">received</h2>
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
            <p className="house-desk__message">no letters yet.</p>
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
          onClick={() => setLampPlaying(true)}
        >
          read
        </button>

        {stampsOpen && (
          <StampsOverlay onClose={() => setStampsOpen(false)} />
        )}

        <LampTransition
          play={lampPlaying}
          group="read-house"
          onComplete={() => {
            setLampPlaying(false);
            navigate(`/letters/${selectedId}`);
          }}
        />
      </div>
    </main>
  );
}

export default HouseDesk;
