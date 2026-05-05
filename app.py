from flask import Flask, jsonify, render_template
import json
import math
import networkx as nx

app = Flask(__name__)

# ── Load dataset ──────────────────────────────────────────────────────────────
with open("data.json") as f:
    DATA = json.load(f)["places"]

PLACE_MAP = {p["id"]: p for p in DATA}

# ── Build graph ───────────────────────────────────────────────────────────────
PROXIMITY_KM = 30          # max distance (km) to add an edge
SAME_CATEGORY_BONUS = 0.7  # extra weight reduction for same-category nodes

def haversine(lat1, lon1, lat2, lon2):
    R = 6371
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi/2)**2 + math.cos(phi1)*math.cos(phi2)*math.sin(dlambda/2)**2
    return R * 2 * math.atan2(math.sqrt(a), math.sqrt(1-a))

G = nx.Graph()
for p in DATA:
    G.add_node(p["id"], **p)

for i, a in enumerate(DATA):
    for b in DATA[i+1:]:
        dist = haversine(a["lat"], a["lon"], b["lat"], b["lon"])
        if dist <= PROXIMITY_KM:
            weight = dist * (SAME_CATEGORY_BONUS if a["category"] == b["category"] else 1.0)
            G.add_edge(a["id"], b["id"], distance=round(dist, 2), weight=weight)

# Compute centrality
degree_cent      = nx.degree_centrality(G)
betweenness_cent = nx.betweenness_centrality(G, weight="weight")
closeness_cent   = nx.closeness_centrality(G, distance="weight")

# ── Routes ─────────────────────────────────────────────────────────────────────
@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/places")
def api_places():
    result = []
    for p in DATA:
        pid = p["id"]
        neighbors = []
        for nid in G.neighbors(pid):
            nb = PLACE_MAP[nid]
            edge = G[pid][nid]
            neighbors.append({
                "id": nid,
                "name": nb["name"],
                "distance_km": edge["distance"],
                "category": nb["category"]
            })
        neighbors.sort(key=lambda x: x["distance_km"])

        result.append({
            **p,
            "degree_centrality":      round(degree_cent[pid], 4),
            "betweenness_centrality": round(betweenness_cent[pid], 4),
            "closeness_centrality":   round(closeness_cent[pid], 4),
            "neighbors": neighbors
        })
    return jsonify(result)


@app.route("/api/edges")
def api_edges():
    edges = []
    for u, v, d in G.edges(data=True):
        pu, pv = PLACE_MAP[u], PLACE_MAP[v]
        edges.append({
            "source": u,
            "target": v,
            "distance": d["distance"],
            "source_lat": pu["lat"], "source_lon": pu["lon"],
            "target_lat": pv["lat"], "target_lon": pv["lon"]
        })
    return jsonify(edges)


@app.route("/api/shortest_path/<int:src>/<int:dst>")
def api_shortest_path(src, dst):
    try:
        path_ids = nx.dijkstra_path(G, src, dst, weight="weight")
        path_places = []
        total_dist = 0
        for i, pid in enumerate(path_ids):
            p = PLACE_MAP[pid]
            if i > 0:
                prev = path_ids[i-1]
                total_dist += G[prev][pid]["distance"]
            path_places.append({
                "id": pid,
                "name": p["name"],
                "lat": p["lat"],
                "lon": p["lon"]
            })
        return jsonify({
            "path": path_places,
            "total_distance_km": round(total_dist, 2),
            "hops": len(path_ids)
        })
    except (nx.NetworkXNoPath, nx.NodeNotFound):
        return jsonify({"error": "No path found"}), 404


@app.route("/api/analytics")
def api_analytics():
    labels, deg, bet, clo = [], [], [], []
    for p in DATA:
        pid = p["id"]
        labels.append(p["name"])
        deg.append(round(degree_cent[pid], 4))
        bet.append(round(betweenness_cent[pid], 4))
        clo.append(round(closeness_cent[pid], 4))

    # Top 3 by composite score
    composite = {p["id"]: (degree_cent[p["id"]] + betweenness_cent[p["id"]] + closeness_cent[p["id"]]) for p in DATA}
    top3_ids = sorted(composite, key=composite.get, reverse=True)[:3]
    top3 = [{"id": i, "name": PLACE_MAP[i]["name"], "score": round(composite[i], 4)} for i in top3_ids]

    # Hidden gems (lowest composite)
    gems_ids = sorted(composite, key=composite.get)[:3]
    gems = [{"id": i, "name": PLACE_MAP[i]["name"], "score": round(composite[i], 4)} for i in gems_ids]

    return jsonify({
        "labels": labels,
        "degree": deg,
        "betweenness": bet,
        "closeness": clo,
        "top3": top3,
        "hidden_gems": gems
    })


if __name__ == "__main__":
    app.run(debug=True, port=5000)
