import type { Look } from "../../../app/look";
import { consoleLook } from "..";
import { CityShell } from "./CityShell";
import { cityNav } from "./nav";

/**
 * City (ADR 0053): Console's variant that draws the estate as a city. It shares Console's screens and top-bar
 * controls, and has its own frame, menu, skyline band, and colours. Its home stays Console's Overview until the city is
 * drawn (VEY-151, City 3).
 */
export const cityLook: Look = {
  id: "city",
  name: "City",
  Shell: CityShell,
  nav: cityNav,
  screens: consoleLook.screens,
};
