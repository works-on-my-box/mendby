// The party sites of a run, built into its own folder, as some cases change them. built: the main site built before the run
// (--built): the party sites then take the runtime of that build by a link, and not two megabytes of files each.
import { cp, mkdir, symlink } from "node:fs/promises";
import path from "node:path";
import { buildParties } from "../parties/build.mjs";

export async function buildSides({ root, out, built, ids, callers, keysDir = null }) {
  // An empty folder in place of the runtime: whatever else the build does for a site with one is done.
  const runtime = built ? path.join(out, "../no-runtime") : path.join(root, "runtime");
  if (built) await mkdir(runtime, { recursive: true });
  await buildParties({ out, callers, runtime, keysDir });
  const link = built && path.join(built, "site/public/runtime");
  const share = async (dir) => {
    if (link) await symlink(link, path.join(dir, "public/runtime")).catch((error) => { if (error.code !== "EEXIST") throw error; });
  };
  for (const id of ids) await share(path.join(out, id));
  // A copy of one of the sites, for a case to change.
  return { copySide: async (id, dir) => {
    await cp(path.join(out, id), dir, { recursive: true, filter: (from) => !(link && from.endsWith("/public/runtime")) });
    await share(dir);
  } };
}
