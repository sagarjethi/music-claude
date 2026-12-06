const app = document.querySelector<HTMLDivElement>("#app");
if (app) {
  if (import.meta.env.DEV && new URLSearchParams(location.search).has("soundcheck")) {
    void import("./dev/soundcheck").then(({ mountSoundcheck }) => mountSoundcheck(app));
  } else {
    app.textContent = "AirTaal";
  }
}
