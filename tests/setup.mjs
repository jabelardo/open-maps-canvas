import { beforeEach, vi } from "vitest";
import { installFoundry } from "./foundry.mjs";

beforeEach(() => {
  vi.restoreAllMocks();
  installFoundry();
});
