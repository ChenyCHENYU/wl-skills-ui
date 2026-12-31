import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { resolveProjectProfile } from "../../standards/profiles-loader.mjs";

export const consumer = process.env.WL_UI_VISUAL_CONSUMER ? realpathSync(process.env.WL_UI_VISUAL_CONSUMER) : null;
export const robot = consumer !== null && resolveProjectProfile({ projectRoot: consumer }).profile.id === "robot-admin";
export const mach = robot && existsSync(join(consumer!, "node_modules/@agile-team/mach-table-vue/package.json"));
