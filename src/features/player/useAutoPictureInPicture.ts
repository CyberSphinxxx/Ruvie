import { useEffect, type RefObject } from "react";
/** Browsers may require the manual PiP button once before allowing automatic entry. */
export function useAutoPictureInPicture(
  videoRef: RefObject<HTMLVideoElement | null>,
  enabled = true,
) {
  useEffect(() => {
    let enteredAutomatically = false;
    let automaticVideo: HTMLVideoElement | null = null;
    const change = async () => {
      const video = videoRef.current;
      if (!enabled || !video || !document.pictureInPictureEnabled) return;
      if (
        document.visibilityState === "hidden" &&
        !video.paused &&
        video.readyState >= 2 &&
        !document.pictureInPictureElement
      ) {
        try {
          await video.requestPictureInPicture();
          enteredAutomatically = true;
          automaticVideo = video;
        } catch {
          /* Manual control remains available if the WebView needs a gesture. */
        }
      } else if (
        document.visibilityState === "visible" &&
        enteredAutomatically &&
        document.pictureInPictureElement === video
      ) {
        enteredAutomatically = false;
        await document.exitPictureInPicture().catch(() => {});
      }
    };
    document.addEventListener("visibilitychange", change);
    return () => {
      document.removeEventListener("visibilitychange", change);
      if (
        enteredAutomatically &&
        document.pictureInPictureElement === automaticVideo
      )
        void document.exitPictureInPicture().catch(() => {});
    };
  }, [enabled, videoRef]);
}
