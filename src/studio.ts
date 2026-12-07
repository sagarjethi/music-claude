import { startApp } from "./app";

const root = document.querySelector<HTMLDivElement>("#app");
if (root) {
  // `?replay=<fixture>` plays recorded body frames in place of the camera. Not in production builds.
  const replay = import.meta.env.DEV ? new URLSearchParams(location.search).get("replay") : null;
  startApp(root, replay ? { replay } : {});
}
