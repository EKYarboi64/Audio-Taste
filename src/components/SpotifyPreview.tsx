"use client";
import { useEffect, useRef, useState } from "react";
import { preconnect } from "react-dom";

// Spotify's iFrame API: https://developer.spotify.com/documentation/embeds/references/iframe-api
type EmbedController = {
  loadUri(uri: string): void;
  play(): void;
  destroy(): void;
  addListener(event: "ready", cb: () => void): void;
};
type IFrameApi = {
  createController(
    el: HTMLElement,
    opts: { uri: string; width?: string | number; height?: string | number },
    cb: (controller: EmbedController) => void,
  ): void;
};

declare global {
  interface Window {
    onSpotifyIframeApiReady?: (api: IFrameApi) => void;
  }
}

const API_SCRIPT = "https://open.spotify.com/embed/iframe-api/v1";
let apiPromise: Promise<IFrameApi> | null = null;

/** Loads Spotify's (small) iFrame API script once per page. The callback must be set before the script runs. */
function loadApi(): Promise<IFrameApi> {
  apiPromise ??= new Promise<IFrameApi>((resolve, reject) => {
    window.onSpotifyIframeApiReady = resolve;
    const s = document.createElement("script");
    s.src = API_SCRIPT;
    s.async = true;
    s.onerror = () => {
      apiPromise = null;
      reject(new Error("Couldn't load the Spotify player"));
    };
    document.body.appendChild(s);
  });
  return apiPromise;
}

/** Warm the connection and the API script before the first click, so the player appears faster. */
export function warmSpotify() {
  preconnect("https://open.spotify.com");
  loadApi().catch(() => {}); // the player shows the error if it's still failing on click
}

/**
 * Spotify's album embed: 30-second previews of every track, no listener sign-in. One iframe for the
 * component's lifetime; switching albums swaps them inside it (loadUri) rather than loading a new player.
 */
export function SpotifyPreview({ albumId }: { albumId: string }) {
  const host = useRef<HTMLDivElement>(null);
  const controller = useRef<EmbedController | null>(null);
  const [failed, setFailed] = useState(false);
  const uri = `spotify:album:${albumId}`;
  const uriRef = useRef(uri);
  const loadedUri = useRef<string | null>(null);

  // Create the player once.
  useEffect(() => {
    let cancelled = false;
    loadApi()
      .then((api) => {
        if (cancelled || !host.current) return;
        // createController replaces the element it's given, so hand it a throwaway child, not React's node.
        const el = document.createElement("div");
        host.current.appendChild(el);
        const first = uriRef.current;
        api.createController(el, { uri: first, width: "100%", height: "100%" }, (c) => {
          if (cancelled) return c.destroy();
          controller.current = c;
          loadedUri.current = first;
          c.addListener("ready", () => {
            // Picked another album while the player was loading.
            if (uriRef.current !== loadedUri.current) {
              c.loadUri(uriRef.current);
              loadedUri.current = uriRef.current;
            }
            c.play(); // browsers may block this; the embed's own play button always works
          });
        });
      })
      .catch(() => !cancelled && setFailed(true));
    const hostEl = host.current;
    return () => {
      cancelled = true;
      controller.current?.destroy();
      controller.current = null;
      loadedUri.current = null;
      hostEl?.replaceChildren();
    };
  }, []);

  // Later albums: swap inside the same iframe.
  useEffect(() => {
    uriRef.current = uri;
    const c = controller.current;
    if (c && loadedUri.current !== uri) {
      c.loadUri(uri);
      loadedUri.current = uri;
      c.play();
    }
  }, [uri]);

  if (failed) return <p role="alert" className="text-red-600">Couldn&apos;t load the Spotify player.</p>;
  return (
    <div>
      <div ref={host} className="h-[152px] overflow-hidden rounded-xl bg-zinc-100 md:h-[352px] dark:bg-zinc-900" />
      <p className="mt-1 text-xs text-zinc-500">30-second previews from Spotify</p>
    </div>
  );
}
