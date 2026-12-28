import { searchTrainsController } from "./controller.js";

export function trainRoutes(app) {
  app.get("/api/trains/search", searchTrainsController);
}
