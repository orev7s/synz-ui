/**
 * Local editor tabs. The caller owns ID generation, input validation at import,
 * persistence, focus, and DOM effects. State and action objects are never mutated.
 */
export function emptyWorkspace() {
  return { documents: [], activeId: null };
}

function requireString(value, field, allowBlank = false) {
  if (typeof value !== 'string' || (!allowBlank && !value.trim())) {
    throw new TypeError(`Invalid document ${field}`);
  }
}

/**
 * open(document), select(id), rename(id,name), edit(id,text), close(id).
 * State must be a workspace previously returned here or validated at import.
 * Missing targets are harmless: delayed UI changes can arrive after tab closure.
 */
export function updateWorkspace(state, action) {
  const { documents, activeId } = state;
  const { type } = action;
  if (type === 'open') {
    const { id, name, text } = action.document;
    requireString(id, 'id');
    requireString(name, 'name');
    requireString(text, 'text', true);
    if (documents.some(doc => doc.id === id)) {
      return activeId === id ? state : { documents, activeId: id };
    }
    return { documents: [...documents, { id, name, text }], activeId: id };
  }

  const { id } = action;
  requireString(id, 'id');
  const index = documents.findIndex(doc => doc.id === id);
  switch (type) {
    case 'select':
      return index < 0 || activeId === id ? state : { documents, activeId: id };
    case 'close': {
      if (index < 0) return state;
      const remaining = documents.filter((_, i) => i !== index);
      const fallback = remaining[index] ?? remaining[index - 1];
      return { documents: remaining, activeId: activeId === id ? fallback?.id ?? null : activeId };
    }
    case 'rename':
    case 'edit': {
      const field = type === 'rename' ? 'name' : 'text';
      const value = action[field];
      requireString(value, field, type === 'edit');
      if (index < 0 || documents[index][field] === value) return state;
      const next = documents.slice();
      next[index] = { ...next[index], [field]: value };
      return { documents: next, activeId };
    }
    default:
      throw new TypeError(`Unknown workspace action: ${type}`);
  }
}
