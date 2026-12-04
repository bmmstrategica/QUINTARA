'use client';

import { useResource } from '@quintara/app-core';
import { SECTION_DEFAULTS, sectionText } from '@quintara/domain';
import type { SectionCopy, SectionKey } from '@quintara/domain';

/** The wording staff have written for a section, or Quintara's default while it loads or if it cannot be read. */
export function useSection(key: SectionKey): SectionCopy {
  const copy = useResource((api) => api.listSectionCopy());
  return sectionText(copy.data, key);
}

/** Whether staff have written their own wording for a section in the console (otherwise pages use the house wording). */
export function isEdited(copy: SectionCopy, key: SectionKey): boolean {
  const base = SECTION_DEFAULTS[key];
  return Boolean(copy.updatedAt) && (copy.title !== base.title || copy.summary !== base.summary || copy.description !== base.description);
}
