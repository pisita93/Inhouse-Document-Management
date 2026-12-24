const ROWS = Array.from({ length: 8 }, (_, i) => i);

/** Holds the place of the list while its first page loads. */
export function TableSkeleton() {
  return (
    <>
      <p className="dms-visually-hidden" role="status">
        Loading documents…
      </p>
      <div className="browse-skeleton" aria-hidden="true">
        {ROWS.map((i) => (
          <div key={i} className="browse-skeleton__row">
            <span className="browse-skeleton__badge" />
            <span className="browse-skeleton__lines" />
          </div>
        ))}
      </div>
    </>
  );
}
