// Thin wrapper around the Flask REST API. The browser never calls NASA directly.
async function request(method, url, body) {
  const opts = { method, headers: { Accept: "application/json" } };
  if (body !== undefined) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(url, opts);
  } catch (err) {
    throw new Error("Cannot reach the game server. Is Flask running?");
  }
  let data = null;
  try { data = await res.json(); } catch { /* non-JSON */ }
  if (!res.ok) throw new Error((data && data.error) || `Server error ${res.status}`);
  return data;
}

export const api = {
  meta: () => request("GET", "/api/game/meta"),
  health: () => request("GET", "/api/health"),
  newGame: (mode, playerId) => request("POST", "/api/game/new", { mode, player_id: playerId || undefined }),
  getGame: (id) => request("GET", `/api/game/${id}`),
  decide: (id, choice) => request("POST", `/api/game/${id}/decide`, { choice }),
  rover: (id, destination) => request("POST", `/api/game/${id}/rover`, { destination }),
  endSol: (id) => request("POST", `/api/game/${id}/end-sol`),
  quiz: (id, lesson, correct) => request("POST", `/api/game/${id}/quiz`, { lesson, correct }),
  sendMessage: (id, text) => request("POST", `/api/game/${id}/messages`, { text }),
  report: (id) => request("GET", `/api/game/${id}/report`),
  twin: (id, strategy) => request("GET", `/api/game/${id}/twin?strategy=${encodeURIComponent(strategy)}`),
  replay: (id) => request("POST", `/api/game/${id}/replay`),

  images: (q, size = 12) => request("GET", `/api/nasa/images?q=${encodeURIComponent(q)}&size=${size}`),
};
