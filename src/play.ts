const app = document.querySelector<HTMLDivElement>("#app");
if (app) {
  void import("./demo/demo").then(({ mountDemo }) => mountDemo(app));
}
