import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { SignedIn } from "@clerk/clerk-react";

import SignedInTools from "../../components/SignedInTools/SignedInTools";
import "./Home.css";

/* Public page: the world is open to everyone. The two destinations are guarded
   by RequireAuth, which is why nothing here checks the session. */
function Home() {
  const worldRef = useRef(null);

  /* The world only scrolls sideways, so a plain mouse wheel (vertical deltaY)
     would otherwise do nothing. Translate vertical scrolling into horizontal
     movement. A native non-passive listener is required because React's
     synthetic wheel listener is passive and cannot prevent default. Trackpad
     horizontal swipes, Shift+wheel, and modifier gestures are left alone. */
  useEffect(() => {
    const world = worldRef.current;
    if (!world) return undefined;

    const onWheel = (event) => {
      if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      if (world.scrollWidth <= world.clientWidth) return;
      if (Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;

      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? world.clientWidth : 1;
      world.scrollLeft += event.deltaY * scale;
      event.preventDefault();
    };

    world.addEventListener("wheel", onWheel, { passive: false });
    return () => world.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <main className="home-world" ref={worldRef}>
      {/* Only signed-in visitors see these; <SignedIn> handles the condition. */}
      <SignedIn>
        <SignedInTools />
      </SignedIn>

      <div className="home-track">
        <Link className="home-location" to="/letters" aria-label="House">
          <img
            className="home-art"
            src="/assets/home/house.svg"
            alt=""
            width="1440"
            height="1024"
          />
        </Link>

        <Link
          className="home-location"
          to="/post-office"
          aria-label="Post Office"
        >
          <img
            className="home-art"
            src="/assets/home/post-office.svg"
            alt=""
            width="1440"
            height="1024"
          />
        </Link>
      </div>
    </main>
  );
}

export default Home;
