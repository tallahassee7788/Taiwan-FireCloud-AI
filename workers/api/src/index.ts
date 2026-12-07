export interface Env {
  DB: D1Database;
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/api/health") {
      return json({ ok: true, service: "Taiwan FireCloud AI API", version: "v1.0-skeleton" });
    }

    if (request.method === "GET" && url.pathname === "/api/forecast") {
      const period = url.searchParams.get("period");
      if (period && !["sunrise", "sunset"].includes(period)) {
        return json({ error: "period must be sunrise or sunset" }, 400);
      }
      const validAt = url.searchParams.get("valid_at");
      if (!validAt) return json({ error: "valid_at query parameter is required" }, 400);
      let query = `SELECT f.grid_id, g.latitude, g.longitude, f.valid_at, f.period,
                          f.probability, f.model_version
                   FROM forecast_runs f JOIN grid_cells g ON g.grid_id = f.grid_id
                   WHERE f.valid_at = ?`;
      const params: string[] = [validAt];
      if (period) { query += " AND f.period = ?"; params.push(period); }
      query += " ORDER BY f.grid_id LIMIT 10000";
      const result = await env.DB.prepare(query).bind(...params).all();
      return json({ data: result.results ?? [], count: result.results?.length ?? 0 });
    }

    if (request.method === "POST" && url.pathname === "/api/reports") {
      let body: any;
      try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
      const allowed = ["obvious", "slight", "none", "obscured", "uncertain"];
      if (!Number.isFinite(body.latitude) || !Number.isFinite(body.longitude) ||
          !allowed.includes(body.outcome) || !["sunrise", "sunset"].includes(body.period) ||
          typeof body.observed_at !== "string") {
        return json({ error: "Invalid report fields" }, 400);
      }
      const result = await env.DB.prepare(
        `INSERT INTO field_reports
         (submitted_at, observed_at, latitude, longitude, period, outcome, observer_rating, photo_object_key)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(new Date().toISOString(), body.observed_at, body.latitude, body.longitude,
        body.period, body.outcome, body.observer_rating ?? null, body.photo_object_key ?? null).run();
      return json({ ok: true, id: result.meta.last_row_id }, 201);
    }

    return json({ error: "Not found" }, 404);
  },
};
