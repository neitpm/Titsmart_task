import { serve } from "https://deno.land/std@0.177.0/http/server.ts";

console.log("[main] Supabase Self-Hosted Edge Functions Router started");

serve(async (req: Request) => {
  const url = new URL(req.url);
  const { pathname } = url;

  if (pathname === "/_internal/health" || pathname === "/health") {
    return new Response(JSON.stringify({ ok: true, status: "healthy" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  // Kong strips /functions/v1, forwarding /<fn_name>/...; handle direct calls too
  const normalizedPath = pathname.replace(/^\/functions\/v1/, "");
  const pathParts = normalizedPath.split("/").filter(Boolean);
  const serviceName = pathParts[0];

  if (!serviceName) {
    return new Response(
      JSON.stringify({ error: "Missing function name in request path" }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const servicePath = `/home/deno/functions/${serviceName}`;

  try {
    const createWorker = async () => {
      const memoryLimitMb = 256;
      const workerTimeoutMs = 120 * 1000;
      const noModuleCache = false;
      const envVarsObj = Deno.env.toObject();
      const envVars = Object.keys(envVarsObj).map((k) => [k, envVarsObj[k]]);

      // @ts-ignore EdgeRuntime is injected by supabase/edge-runtime
      return await EdgeRuntime.userWorkers.create({
        servicePath,
        memoryLimitMb,
        workerTimeoutMs,
        noModuleCache,
        envVars,
        forceCreate: false,
      });
    };

    const callWorker = async (): Promise<Response> => {
      const worker = await createWorker();
      return await worker.fetch(req);
    };

    try {
      return await callWorker();
    } catch (err) {
      if (err instanceof Deno.errors.WorkerAlreadyRetired) {
        return await callWorker();
      }
      throw err;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[main] Error invoking function "${serviceName}":`, message);
    return new Response(
      JSON.stringify({ error: `Edge function error (${serviceName}): ${message}` }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
});
