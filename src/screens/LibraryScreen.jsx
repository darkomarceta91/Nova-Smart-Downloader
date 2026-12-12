import { useState } from 'react';
import { Edit3, ExternalLink, FileText, Film, Image as ImageIcon, Music, Share2, Trash2 } from 'lucide-react';
import { EmptyState } from '../components/EmptyState.jsx';

const CATEGORIES = [
  { id: 'Videos', label: 'Videos', Icon: Film },
  { id: 'Audio', label: 'Audio', Icon: Music },
  { id: 'Images', label: 'Images', Icon: ImageIcon },
  { id: 'Documents', label: 'Documents', Icon: FileText },
];

export function LibraryScreen({
  items,
  selectedCategory,
  onSelectCategory,
  onOpenItem,
  onShareItem,
  onRenameItem,
  onDeleteItem,
  onGoHome,
}) {
  const [renamingItem, setRenamingItem] = useState(null);
  const [renameValue, setRenameValue] = useState('');
  const [deletingItem, setDeletingItem] = useState(null);

  const filtered = items.filter((item) => item.category === selectedCategory);
  const currentCat = CATEGORIES.find((c) => c.id === selectedCategory) || CATEGORIES[0];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg sm:text-xl font-bold tracking-tight text-[var(--nova-text)]">Media Library</h2>
        <p className="mt-0.5 text-xs sm:text-sm text-[var(--nova-text-muted)]">
          Browse and manage locally saved media files
        </p>
      </div>

      {/* Category tabs */}
      <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[var(--nova-card)] border border-[var(--nova-border)] overflow-x-auto transition-colors duration-200">
        {CATEGORIES.map(({ id, label, Icon }) => {
          const isActive = id === selectedCategory;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectCategory(id)}
              className={`min-h-[42px] px-4 py-2 rounded-lg text-xs sm:text-sm font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-[var(--nova-accent-soft)] text-[var(--nova-text)] border border-violet-500/40'
                  : 'text-[var(--nova-text-muted)] hover:text-[var(--nova-text)] border border-transparent'
              }`}
            >
              <Icon className={`w-4 h-4 ${isActive ? 'text-[var(--nova-accent-text)]' : 'text-[var(--nova-text-dim)]'}`} />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={currentCat.Icon}
          title={`No ${currentCat.label.toLowerCase()} saved`}
          description={`Completed ${currentCat.label.toLowerCase()} stored in your NOVA download folder will appear here for offline browsing, sharing, renaming, and cleanup.`}
          actionLabel="Download media"
          onAction={onGoHome}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((item) => (
            <div
              key={item.id}
              className="rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-card)] p-5 flex items-center justify-between gap-4 transition-colors duration-200"
            >
              <div className="min-w-0">
                <p className="text-base font-semibold text-[var(--nova-text)] truncate">{item.fileName}</p>
                <div className="mt-1 flex items-center gap-2 text-xs text-[var(--nova-text-subtle)]">
                  <span>{item.format}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{item.sizeLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{item.folderPath}</span>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {onOpenItem && (
                  <button
                    type="button"
                    onClick={() => onOpenItem(item)}
                    aria-label={`Open ${item.fileName}`}
                    className="min-w-[44px] min-h-[44px] rounded-xl hover:bg-[var(--nova-hover-tint)] flex items-center justify-center text-[var(--nova-text-secondary)] hover:text-[var(--nova-text)] transition-colors"
                  >
                    <ExternalLink className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onShareItem(item)}
                  aria-label={`Share ${item.fileName}`}
                  className="min-w-[44px] min-h-[44px] rounded-xl hover:bg-[var(--nova-hover-tint)] flex items-center justify-center text-[var(--nova-accent-text)] transition-colors"
                >
                  <Share2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRenamingItem(item);
                    setRenameValue(item.fileName);
                  }}
                  aria-label={`Rename ${item.fileName}`}
                  className="min-w-[44px] min-h-[44px] rounded-xl hover:bg-[var(--nova-hover-tint)] flex items-center justify-center text-[var(--nova-text-secondary)] hover:text-[var(--nova-text)] transition-colors"
                >
                  <Edit3 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setDeletingItem(item)}
                  aria-label={`Delete ${item.fileName}`}
                  className="min-w-[44px] min-h-[44px] rounded-xl hover:bg-red-500/15 flex items-center justify-center text-red-500 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Rename Modal */}
      {renamingItem && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--nova-border-strong)] bg-[var(--nova-modal)] p-6 space-y-4">
            <h2 className="text-lg font-semibold text-[var(--nova-text)]">Rename File</h2>
            <input
              type="text"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--nova-input)] border border-[var(--nova-border-strong)] focus:border-violet-500 focus:outline-none text-sm text-[var(--nova-text)]"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRenamingItem(null)}
                className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium text-[var(--nova-text-secondary)] hover:text-[var(--nova-text)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onRenameItem(renamingItem.id, renameValue);
                  setRenamingItem(null);
                }}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-sm font-semibold text-white"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingItem && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--nova-border-strong)] bg-[var(--nova-modal)] p-6 space-y-4">
            <h2 className="text-lg font-semibold text-[var(--nova-text)]">Remove from Library</h2>
            <p className="text-sm text-[var(--nova-text-secondary)]">
              Are you sure you want to remove <span className="text-[var(--nova-text)] font-medium">{deletingItem.fileName}</span>?
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletingItem(null)}
                className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium text-[var(--nova-text-secondary)] hover:text-[var(--nova-text)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteItem(deletingItem.id);
                  setDeletingItem(null);
                }}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-sm font-semibold text-white"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
