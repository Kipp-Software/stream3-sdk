// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import type { CommunityAppManifest } from "../generated/compiler.mjs";
/** Author-side helper for a host-rendered owner selection. Only the selected ID
 * reaches the action. Use a separate automation-state key for public summaries. */
export type PanelColumn = { readonly key: string; readonly label: string };
export function ownerTable<const Columns extends readonly PanelColumn[]>(options: {
  key: string;
  label: string;
  source: string;
  value: string;
  columns: Columns;
  description?: string;
  group?: string;
}) {
  if (
    options.columns.length < 1 ||
    options.columns.length > 5 ||
    new Set(options.columns.map((c) => c.key)).size !== options.columns.length
  )
    throw new Error("Choose one to five unique table columns");
  const { value, columns, ...input } = options;
  return {
    ...input,
    type: "dynamic" as const,
    table: { value, columns: columns.map(({ key, label }) => ({ key, label })) },
  };
}

type Setting = NonNullable<CommunityAppManifest["settings"]>[number];
type Editable = Extract<
  Setting,
  { type: "number" | "choice" | "text" | "boolean" | "asset" | "color" | "repeat" }
>;
type Placement<T> = T extends Editable
  ? Omit<T, "layout" | "group"> & { columns?: 1 | 2 | 3 }
  : never;
export type OperatorPage = {
  page: string;
  accent?: string;
  sections: readonly {
    group?: string;
    fields: readonly Placement<Editable>[];
  }[];
};

/** Compile a nested authoring model into ordinary manifest.settings.
 * Append connection, secret and other permission bindings separately. */
export function operatorPages(pages: readonly OperatorPage[]): Setting[] {
  const keys = new Set<string>();
  const names = new Set<string>();
  return pages.flatMap(({ page, accent, sections }) => {
    if (names.has(page) || !sections.length) throw Error("Choose distinct nonempty pages");
    names.add(page);
    return sections.flatMap(({ group, fields }) => {
      if (!fields.length) throw Error("Add fields to every section");
      return fields.map(({ columns, ...field }) => {
        if (keys.has(field.key)) throw Error("Duplicate setting key " + field.key);
        keys.add(field.key);
        return {
          ...field,
          ...(group !== undefined ? { group } : {}),
          layout: {
            page,
            ...(accent !== undefined ? { accent } : {}),
            ...(columns !== undefined ? { columns } : {}),
          },
        };
      });
    });
  });
}

export type ProfileValues = Readonly<Record<string, string | boolean | number>>;
export type ProfileSnapshot<T extends ProfileValues> = {
  readonly revision: number | string;
  readonly values: T;
};

/** Per-instance draft state for a companion form. Use a stable, approved identity
 * for each instance. Host revisions are opaque. Always check expectedRevision
 * at the write boundary, even when the form says it is ready to save. */
export function profileDraft<T extends ProfileValues>(initial: T) {
  let saved: ProfileSnapshot<T> | undefined;
  let draft = { ...initial };
  let connected = false;
  let conflict: ProfileSnapshot<T> | undefined;
  let request = 0;
  let editing = false;
  let pending = false;
  function state() {
    return {
      values: { ...draft },
      dirty: editing,
      connected,
      conflict: !!conflict,
      pending,
      canSave: connected && editing && !conflict && !pending,
    };
  }
  function adopt(snapshot: ProfileSnapshot<T>) {
    saved = { revision: snapshot.revision, values: { ...snapshot.values } };
    draft = { ...snapshot.values };
    editing = false;
    conflict = undefined;
  }
  return {
    state,
    edit(values: T) {
      draft = { ...values };
      const base = saved?.values ?? initial;
      editing =
        Object.keys(base).length !== Object.keys(draft).length ||
        Object.keys(base).some((key) => base[key] !== draft[key]);
      if (!editing && conflict) adopt(conflict);
      return state();
    },
    discard() {
      if (pending) throw Error("Wait for the current save");
      if (conflict) adopt(conflict);
      else {
        draft = { ...(saved?.values ?? initial) };
        editing = false;
      }
      return state();
    },
    disconnect() {
      connected = false;
      request++;
      return state();
    },
    async refresh(read: () => Promise<ProfileSnapshot<T>>) {
      if (pending) throw Error("Wait for the current save");
      const serial = ++request;
      try {
        const next = await read();
        if (serial === request) {
          connected = true;
          if (!editing) adopt(next);
          else if (!saved || next.revision !== saved.revision)
            conflict = { revision: next.revision, values: { ...next.values } };
          else conflict = undefined;
        }
      } catch (error) {
        if (serial === request) {
          connected = false;
          throw error;
        }
      }
      return state();
    },
    async save(
      write: (values: T, expectedRevision: string | number) => Promise<ProfileSnapshot<T>>,
    ) {
      if (!saved || !state().canSave) throw Error("Connect and resolve conflicts before saving");
      pending = true;
      const serial = ++request;
      const submitted = { ...draft };
      try {
        const next = await write(submitted, saved.revision);
        const current = draft;
        adopt(next);
        if (
          Object.keys(current).length !== Object.keys(submitted).length ||
          Object.keys(current).some((key) => submitted[key] !== current[key])
        ) {
          draft = current;
          editing = true;
        }
      } catch (error) {
        // Unknown outcomes require a fresh read before another write.
        if (serial === request) connected = false;
        throw error;
      } finally {
        pending = false;
      }
      return state();
    },
  };
}
