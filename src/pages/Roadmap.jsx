import { useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import { Link } from "react-router-dom";
import { SiteNav } from "../components/SiteNav";
import { SiteFooter } from "../components/SiteFooter";
import { RoadmapItemForm } from "../components/RoadmapItemForm";
import { EditorAccess } from "../components/EditorAccess";
import { useRoadmap } from "../lib/useRoadmap";
import { STATUSES, BOARD_STATUSES, statusLabel, filterItems, sortNewestFirst, listBuilds, lastRelease, pickBuild } from "../lib/roadmap";
import "../css/noplan.css";
import "../css/roadmap.css";

const BADGE = {
  released: "np-badge--done",
  "in-dev": "np-badge--active",
  "in-test": "np-badge--active",
  ready: "np-badge--active",
  backlog: "np-badge--upcoming",
  planned: "np-badge--upcoming",
};

function ItemBody({ item }) {
  return (
    <>
      <span className="np-rm-item-head">
        <span className="np-rm-item-title">{item.title}</span>
        <span className={`np-badge ${BADGE[item.status] || ""}`}>{statusLabel(item.status)}</span>
      </span>
      {item.note && <span className="np-rm-item-note">{item.note}</span>}
      {item.status === "released" && item.build && (
        <span className="np-rm-item-build">Released in {item.build}</span>
      )}
    </>
  );
}

ItemBody.propTypes = {
  item: PropTypes.shape({
    title: PropTypes.string.isRequired,
    note: PropTypes.string,
    status: PropTypes.string.isRequired,
    build: PropTypes.string,
  }).isRequired,
};

// "2026-11-26" -> "26 Nov 2026", formatted by hand so server and browser match.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function formatDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

function NextBuildLink({ items }) {
  const last = lastRelease(items);
  const counts = BOARD_STATUSES.map((id) => ({
    id,
    label: statusLabel(id),
    count: items.filter((i) => i.status === id).length,
  }));
  return (
    <Link to="/next" className="np-rm-next">
      <span className="np-rm-next-head">
        <span>
          <span className="np-rm-next-title">Coming in the next build</span>
          {last && (
            <span className="np-rm-next-prev">
              Last release: {last.build}, {formatDate(last.date)}
            </span>
          )}
        </span>
        <span className="np-rm-next-cta">See the board →</span>
      </span>
      <span className="np-rm-next-stages">
        {counts.map((s) => (
          <span key={s.id} className="np-rm-next-stage">
            <span className="np-rm-next-count">{s.count}</span>
            <span className="np-rm-next-label">{s.label}</span>
          </span>
        ))}
      </span>
    </Link>
  );
}

NextBuildLink.propTypes = {
  items: PropTypes.arrayOf(
    PropTypes.shape({
      status: PropTypes.string.isRequired,
      build: PropTypes.string,
      updated: PropTypes.string,
    }),
  ).isRequired,
};

export function Roadmap() {
  const { items, editable, loggedOut, error, add, update, remove, login, logout } = useRoadmap();
  const [query, setQuery] = useState("");
  const [statuses, setStatuses] = useState([]);
  const [build, setBuild] = useState("");
  const [synced, setSynced] = useState(false);
  const [editing, setEditing] = useState(null); // null | "new" | item id

  useEffect(() => {
    document.title = "Roadmap — noplan";
  }, []);

  // Read the query string once after mount (never during render, so SSR matches).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const known = new Set(STATUSES.map((s) => s.id));
    setQuery(params.get("q") || "");
    setStatuses((params.get("status") || "").split(",").filter((s) => known.has(s)));
    // Kept as asked: the build may only be in the live list, which loads after this.
    setBuild(params.get("build") || "");
    setSynced(true);
  }, []);

  // Write filters back to the URL on change, once the initial read has landed.
  useEffect(() => {
    if (!synced) return;
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (statuses.length) params.set("status", statuses.join(","));
    if (build) params.set("build", build);
    const search = params.toString();
    window.history.replaceState(
      window.history.state,
      "",
      window.location.pathname + (search ? `?${search}` : "") + window.location.hash,
    );
  }, [synced, query, statuses, build]);

  const builds = useMemo(() => listBuilds(items), [items]);
  const activeBuild = pickBuild(build, builds);
  const visible = useMemo(
    () => sortNewestFirst(filterItems(items, { query, statuses, build: activeBuild })),
    [items, query, statuses, activeBuild],
  );
  const filtered = query !== "" || statuses.length > 0 || activeBuild !== "";

  const toggleStatus = (id) =>
    setStatuses((prev) => (prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]));
  const clearFilters = () => {
    setQuery("");
    setStatuses([]);
    setBuild("");
  };

  const handleSave = (id) => (fields) => {
    const message = id === "new" ? add(fields) : update(id, fields);
    if (!message) setEditing(null);
    return message;
  };
  const handleDelete = (id) => {
    remove(id);
    setEditing(null);
  };

  return (
    <div className="np-root">
      <SiteNav />

      <main className="np-section np-rm">
        <div className="np-rm-inner">
          <header className="np-rm-head">
            <p className="np-eyebrow">Roadmap</p>
            <h1 className="np-heading">Roadmap</h1>
            <p className="np-body">Everything planned, in progress and released.</p>
            <EditorAccess editable={editable} loggedOut={loggedOut} onLogin={login} onLogout={logout} />
          </header>

          <NextBuildLink items={items} />

          <div className="np-rm-controls">
            <label className="np-rm-search">
              <span className="np-rm-label">Search the roadmap</span>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search"
              />
            </label>
            <div className="np-rm-chips" role="group" aria-label="Filter by status">
              {STATUSES.map((s) => {
                const on = statuses.includes(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={on}
                    className={`np-rm-chip${on ? " np-rm-chip--on" : ""}`}
                    onClick={() => toggleStatus(s.id)}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
            <label className="np-rm-build">
              <span className="np-rm-label">Build</span>
              <select value={activeBuild} onChange={(e) => setBuild(e.target.value)}>
                <option value="">All builds</option>
                {builds.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="np-rm-meta">
            <p className="np-rm-count" aria-live="polite">
              {visible.length} of {items.length} items
            </p>
            {editable && (
              <button
                type="button"
                className="np-pill np-pill--solid"
                onClick={() => setEditing("new")}
              >
                + New item
              </button>
            )}
          </div>

          {error && (
            <p className="np-rm-form-error" role="alert">
              {error}
            </p>
          )}

          {editable && editing === "new" && (
            <RoadmapItemForm
              item={null}
              onSave={handleSave("new")}
              onCancel={() => setEditing(null)}
            />
          )}

          {visible.length === 0 ? (
            <div className="np-rm-empty">
              <p className="np-body">Nothing matches these filters.</p>
              <button type="button" className="np-pill np-pill--ghost" onClick={clearFilters}>
                Clear filters
              </button>
            </div>
          ) : (
            <ul className="np-rm-list">
              {visible.map((item) => (
                <li key={item.id} className="np-rm-item">
                  {editable && editing === item.id ? (
                    <RoadmapItemForm
                      item={item}
                      onSave={handleSave(item.id)}
                      onDelete={handleDelete}
                      onCancel={() => setEditing(null)}
                    />
                  ) : editable ? (
                    <button
                      type="button"
                      className="np-rm-item-btn"
                      onClick={() => setEditing(item.id)}
                    >
                      <ItemBody item={item} />
                    </button>
                  ) : (
                    <div className="np-rm-item-static">
                      <ItemBody item={item} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}

          {filtered && visible.length > 0 && (
            <button type="button" className="np-rm-clear" onClick={clearFilters}>
              Clear filters
            </button>
          )}
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
