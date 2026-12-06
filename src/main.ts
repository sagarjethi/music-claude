const app = document.querySelector<HTMLDivElement>("#app");
if (app) {
  if (import.meta.env.DEV && new URLSearchParams(location.search).has("soundcheck")) {
    void import("./dev/soundcheck").then(({ mountSoundcheck }) => mountSoundcheck(app));
  } else if (import.meta.env.DEV && new URLSearchParams(location.search).has("recordFrames")) {
    void import("./dev/recordFrames").then(({ mountRecordFrames }) => mountRecordFrames(app));
  } else if (import.meta.env.DEV && new URLSearchParams(location.search).has("stage")) {
    void import("./dev/stagePreview").then(({ mountStagePreview }) => mountStagePreview(app));
  } else {
    void import("./landing/landing").then(({ mountLanding }) => mountLanding(app));
  }
}
