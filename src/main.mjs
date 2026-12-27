import { pathToFileURL } from "node:url";
import { runSubstackPipeline } from "./engine.mjs";
import { createActorRuntime } from "./runtime.mjs";

export async function runActor(localOptions = {}) {
  const runtime = await createActorRuntime(localOptions);
  const { input, log } = runtime;

  try {
    log.info("Starting Substack Newsletter & Posts Scraper", {
      mode: runtime.mode,
      isPpeActive: runtime.isPpeActive,
      publicationsCount: Array.isArray(input.publications) ? input.publications.length : 2,
    });

    const { items, stats } = await runSubstackPipeline(input, {
      fetchImpl: localOptions.fetchImpl || globalThis.fetch,
      lookupImpl: localOptions.lookupImpl,
    });

    let pushedCount = 0;
    for (const item of items) {
      const ok = await runtime.pushAndCharge(item, "substack-post");
      if (!ok) {
        log.warning("Stopping early because user spending limit was reached.", {
          pushedCount,
          remainingItems: items.length - pushedCount,
        });
        break;
      }
      pushedCount += 1;
    }

    const summary = {
      mode: runtime.mode,
      isPpeActive: runtime.isPpeActive,
      pushedAndCharged: pushedCount,
      ...stats,
    };
    await runtime.setSummary(summary);
    log.info("Run complete", {
      pushedAndCharged: pushedCount,
      perPublication: stats.perPublication,
      errorsCount: stats.errors.length,
    });
    await runtime.exit();
    return { summary, runtime };
  } catch (err) {
    log.error("Run failed", { message: err instanceof Error ? err.message : String(err) });
    await runtime.exit(err);
    throw err;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runActor().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
