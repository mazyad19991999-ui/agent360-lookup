/* API layer. The screen only calls fetchRows(idNo). Everything about the connection lives here and in js/config.js. */
(function () {
  const C = () => window.AGENT360;

  /* Turn any Denodo style response into an array of flat rows. */
  function extractRows(json) {
    if (Array.isArray(json)) return json;
    for (const k of C().responseRowPaths) if (json && Array.isArray(json[k])) return json[k];
    return [];
  }

  /* Make sure every row has all the expected columns. Missing or "<null>" values become real nulls, so the screen can show Null. */
  function fillNulls(row) {
    const out = {};
    window.ALL_COLUMNS.forEach(c => { const v = row[c]; out[c] = (v === undefined || v === "<null>" || v === "") ? null : v; });
    Object.keys(row).forEach(k => { if (k === "links" || k.indexOf("view_name_") === 0) return;   /* Denodo bookkeeping, not data */
      if (!(k in out)) out[k] = (row[k] === "<null>" || row[k] === "") ? null : row[k]; });   /* keeps proposed columns */
    return out;
  }

  async function callOne(ep, idNo) {
    const a = C().api, url = new URL(ep.path, a.baseUrl || window.location.origin);
    Object.entries(a.extraParams || {}).forEach(([k, v]) => url.searchParams.set(k, v));
    url.searchParams.set(a.searchParam, idNo);
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), a.timeoutMs);
    try {
      const res = await fetch(url, { method: a.method, headers: a.headers, signal: ctl.signal });
      if (!res.ok) throw new Error("The " + ep.name + " dataset returned " + res.status + ".");
      if (res.status === 204) return [];                          /* Denodo answers 204 with an empty body when nothing matches */
      const text = await res.text();
      if (!text.trim()) return [];
      return extractRows(JSON.parse(text)).map(fillNulls);
    } catch (e) {
      throw new Error(e.name === "AbortError" ? "The " + ep.name + " dataset did not answer in time." : (e.message || "The " + ep.name + " dataset could not be reached."));
    } finally { clearTimeout(timer); }
  }

  /* Returns { rows, source, reason, failed }.
     source: "mock", "api" or "backup". failed: names of datasets that did not answer, when the others did.
     Both datasets are called in parallel and their rows are merged. If both fail, the backup sample record is used. */
  async function fetchRows(idNo) {
    if (C().useMock) {
      await new Promise(r => setTimeout(r, 400));                 /* feels like a network call */
      const rows = window.MOCK_ROWS[idNo] || window.BACKUP_ROWS_BY_ID[idNo] || [];
      return { rows: rows.map(fillNulls), source: "mock", failed: [] };
    }
    const eps = C().api.endpoints, res = await Promise.allSettled(eps.map(ep => callOne(ep, idNo)));
    const ok = res.filter(r => r.status === "fulfilled"), bad = res.map((r, i) => r.status === "rejected" ? { name: eps[i].name, reason: r.reason.message } : null).filter(Boolean);
    if (ok.length) return { rows: ok.flatMap(r => r.value), source: "api", failed: bad.map(b => b.name), reason: [...new Set(bad.map(b => b.reason))].join(" ") };
    const reason = [...new Set(bad.map(b => b.reason))].join(" ") || "The API could not be reached.", b = C().backup, all = window.BACKUP_ROWS_BY_ID || {};
    const pick = all[idNo] || (!b.matchIdOnly ? all[b.defaultId] : null);
    if (b && b.enabled && pick) return { rows: pick.map(fillNulls), source: "backup", reason, failed: [] };
    throw new Error(reason);
  }

  window.Agent360Api = { fetchRows, extractRows, fillNulls };
})();
