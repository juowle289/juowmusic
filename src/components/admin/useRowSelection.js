import { useEffect, useState } from 'react';

/**
 * Row selection shared by the admin tables (same behaviour as Artists / Songs):
 * header box ticks this page, the bulk bar can extend to every filtered row,
 * and the selection is dropped whenever `resetKey` (search + filters) changes.
 * Spread `tableProps` on <DataTable> and `barProps` on <BulkBar>.
 */
export default function useRowSelection({ rows, pageRows, getId, isSelectable = () => true, resetKey }) {
  const [selected, setSelected] = useState([]);
  useEffect(() => setSelected([]), [resetKey]);

  const pageIds = pageRows.filter(isSelectable).map(getId);
  const matchingIds = rows.filter(isSelectable).map(getId);
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => selected.includes(id));

  return {
    selected,
    setSelected,
    tableProps: {
      selectable: true,
      isSelectable,
      selectedIds: selected,
      onToggleRow: (id) => setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id])),
      allSelected: allOnPage,
      someSelected: pageIds.some((id) => selected.includes(id)),
      onToggleAll: () => setSelected((prev) => (allOnPage ? prev.filter((id) => !pageIds.includes(id)) : [...new Set([...prev, ...pageIds])])),
    },
    barProps: {
      selectedCount: selected.length,
      matchingCount: matchingIds.length,
      onSelectAllMatching: () => setSelected(matchingIds),
      onClear: () => setSelected([]),
    },
  };
}
